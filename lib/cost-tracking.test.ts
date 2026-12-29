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

import { chargeUsageOutsideGame, recordBotUsage } from '@/lib/cost-tracking';
import { db as realDb } from '@/lib/firebase/server';
import { gameWith } from '@/lib/game/test-fixtures';
import { assertCanSpend } from '@/lib/spend-guard';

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
