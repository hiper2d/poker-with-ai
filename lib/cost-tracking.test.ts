import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

vi.mock('@/lib/firebase/server', async () => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  return {
    db: new MemoryDb(),
    FREE_POOL_DOC: 'freePlay',
    COLLECTIONS: { games: 'poker_games', users: 'poker_users', requestStats: 'poker_requestStats', ledgers: 'poker_ledgers', config: 'config' },
  };
});
vi.mock('@/lib/logging/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { chargeUsageOutsideGame, recordBotUsage, recordImageUsage, recordScreenUsage } from '@/lib/cost-tracking';
import { db as realDb } from '@/lib/firebase/server';
import { gameWith } from '@/lib/game/test-fixtures';
import { assertCanSpend, assertTableCanPay } from '@/lib/spend-guard';

const db = realDb as unknown as MemoryDb;
const usage = (costUSD: number) => ({ inputTokens: 10, outputTokens: 5, totalTokens: 15, costUSD });
const at = async (path: string, id: string) => (await db.collection(path).doc(id).get()).data() as never as Record<string, never>;

/** Each test plays as its own player, but the pool is shared, so it is emptied. */
let n = 0;
let email = '';
let game = gameWith({});
beforeEach(async () => {
  email = `p${++n}@x.test`;
  game = gameWith({ id: `g${n}`, createdBy: email, createdWithTier: 'free' });
  await db.collection('poker_games').doc(game.id).set(game as never);
  await db.collection('poker_ledgers').doc('freePlay').delete();
});

describe('free play, from the charge to the guard', () => {
  it('counts a bot\'s call on the player, the game and the pool, then stops the next one', async () => {
    await assertCanSpend(email);
    await recordBotUsage(game, 'Vex', 'gpt-mini', usage(2.5));
    await assertCanSpend(email);
    await recordBotUsage(game, 'Vex', 'gpt-mini', usage(0.5));
    expect((await at('poker_games', game.id)).totalGameCost).toBe(3);
    expect((await at('poker_ledgers', 'freePlay')).dailySpend).toMatchObject({ totalUSD: 3 });
    await expect(assertCanSpend(email)).rejects.toMatchObject({ scope: 'day' });
  });

  it('counts the story, which is written before there is a game', async () => {
    await chargeUsageOutsideGame(email, 'free', 3);
    await expect(assertCanSpend(email)).rejects.toMatchObject({ scope: 'day' });
  });

  it('closes the pool for a newcomer once others have used it up', async () => {
    await chargeUsageOutsideGame('a@x.test', 'free', 2.5);
    await chargeUsageOutsideGame('b@x.test', 'free', 2.5);
    await expect(assertCanSpend(email)).rejects.toMatchObject({ scope: 'pool' });
  });

  it('still counts a call whose table was deleted meanwhile', async () => {
    await db.collection('poker_games').doc(game.id).delete();
    await recordBotUsage(game, 'Vex', 'gpt-mini', usage(3));
    await expect(assertCanSpend(email)).rejects.toMatchObject({ scope: 'day' });
  });

  it('refuses a call that nobody pays for', async () => {
    await expect(assertCanSpend(undefined)).rejects.toThrow(/without a player/);
  });
});

describe('paid play', () => {
  it('comes off the balance with the markup and leaves the free pool alone', async () => {
    await db.collection('poker_users').doc(email).set({ tier: 'paid', balance: 10 });
    await recordBotUsage(game, 'Vex', 'gpt-mini', usage(1));
    expect((await at('poker_users', email)).balance).toBe(8.7);
    expect(await at('poker_ledgers', 'freePlay')).toBeUndefined();
    await assertCanSpend(email);
  });
});

describe('a table with a guest', () => {
  const seat = (name: string, player: string, over = {}) => ({ seatIndex: 0, name, isHuman: true, player, stack: 1, status: 'active' as const, ...over });
  const user = (who: string) => at('poker_users', who);
  const stored = () => at('poker_games', game.id);
  let rita = '';
  const sit = async (over = {}) => {
    rita = `rita${n}@x.test`;
    game = { ...game, seats: [seat('Paul', email), seat('Rita', rita, over)], totalGameCost: 1 };
    await db.collection('poker_games').doc(game.id).set(game as never);
  };

  it('splits a bot\'s call, each on their own terms, and the pool counts the free part once', async () => {
    await sit();
    await db.collection('poker_users').doc(rita).set({ tier: 'paid', balance: 10 });
    await recordBotUsage(game, 'Vex', 'gpt-mini', usage(2));
    expect((await user(rita)).balance).toBe(8.7);
    expect((await user(email)).dailySpend).toMatchObject({ totalUSD: 1 });
    expect((await at('poker_ledgers', 'freePlay')).dailySpend).toMatchObject({ totalUSD: 1 });
    // The host had paid a dollar before anybody joined.
    expect(await stored()).toMatchObject({ totalGameCost: 3, paidBy: { [email]: 2, [rita]: 1.3 } });
  });

  it('counts both free parts in the pool', async () => {
    await sit();
    await recordBotUsage(game, 'Vex', 'gpt-mini', usage(2));
    expect((await at('poker_ledgers', 'freePlay')).dailySpend).toMatchObject({ totalUSD: 2 });
  });

  it('goes on when one has nothing left: the other pays all of it, until there is money again', async () => {
    await sit();
    await chargeUsageOutsideGame(rita, 'free', 3);
    await assertTableCanPay(game.id, email);
    expect((await stored()).noMoney).toEqual([rita]);
    await recordBotUsage(game, 'Vex', 'gpt-mini', usage(1));
    expect((await user(email)).dailySpend).toMatchObject({ totalUSD: 1 });
    expect((await user(rita)).dailySpend).toMatchObject({ totalUSD: 3 });
    await db.collection('poker_users').doc(rita).set({ tier: 'paid', balance: 5 });
    await assertTableCanPay(game.id, email);
    expect((await stored()).noMoney).toEqual([]);
  });

  it('stops when nobody can pay', async () => {
    await sit();
    await db.collection('poker_users').doc(email).set({ tier: 'paid', balance: 0 });
    await chargeUsageOutsideGame(rita, 'free', 3);
    await expect(assertTableCanPay(game.id, email)).rejects.toMatchObject({ scope: 'day', message: expect.stringContaining('Nobody who shares') });
  });

  it('leaves out a guest who is out, but not what they typed or the host\'s pictures', async () => {
    await sit({ status: 'eliminated' });
    await recordBotUsage(game, 'Vex', 'gpt-mini', usage(1));
    expect(await user(rita)).toBeUndefined();
    await recordScreenUsage(game, 'jev', 'K', usage(0.5), 'screen', rita);
    await recordImageUsage(game, 0.25);
    expect((await user(rita)).dailySpend).toMatchObject({ totalUSD: 0.5 });
    expect((await user(email)).dailySpend).toMatchObject({ totalUSD: 1.25 });
  });

  it('charges no balance for a table that was deleted meanwhile', async () => {
    await sit();
    await db.collection('poker_users').doc(rita).set({ tier: 'paid', balance: 10 });
    await db.collection('poker_games').doc(game.id).delete();
    await recordBotUsage(game, 'Vex', 'gpt-mini', usage(2));
    expect((await user(rita)).balance).toBe(10);
    expect((await user(email)).dailySpend).toMatchObject({ totalUSD: 1 });
  });
});
