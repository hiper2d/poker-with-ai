import { beforeEach, expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

const table = vi.hoisted(() => ({ whileJudged: async () => {} }));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { email: 'host@x.test' } }) }));
vi.mock('@/lib/logging/logger', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), with: () => logger };
  return { logger, Logger: class {} };
});
vi.mock('@/lib/api-keys', () => ({ getApiKeysForUser: async () => { await table.whileJudged(); return {}; }, getTierAndKeys: vi.fn() }));
vi.mock('@/lib/firebase/server', async (original) => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('POKER_LOCAL', '1');
  const real = await original<typeof import('@/lib/firebase/server')>();
  vi.unstubAllEnvs();
  return { ...real, db: new MemoryDb() };
});

import { db as realDb } from '@/lib/firebase/server';
import { sitDown } from '@/lib/game/join';
import { gameWith, msg } from '@/lib/game/test-fixtures';
import type { Game } from '@/models/game';
import { nextHand } from './play-actions';

const db = realDb as unknown as MemoryDb;
const ref = db.collection('poker_games').doc('g');
const stored = async () => (await ref.get()).data() as unknown as Game;
const put = (game: Partial<Game>) => ref.update(JSON.parse(JSON.stringify(game)));

beforeEach(async () => {
  await db.recursiveDelete(ref);
  await db.collection('poker_users').doc('host@x.test').set({ tier: 'paid' });
  const game = gameWith({ createdBy: 'host@x.test', invite: 'old', messageCounter: 1 });
  await ref.set(JSON.parse(JSON.stringify(game)));
  // Something was said in this hand, so it is judged before the next deal.
  await ref.collection('messages').doc('000001-Vex-to-ALL').set({ ...msg(1, 'TABLE_TALK', 'Hm.', 'Vex', 4) });
  table.whileJudged = async () => {};
});

it('deals in a friend who sits down while the talk is judged, and keeps a new invite', async () => {
  table.whileJudged = async () => {
    table.whileJudged = async () => {};
    await put({ ...sitDown(await stored(), { email: 'rita@x.test', name: 'Rita', place: 'Vex' }), invite: 'new' });
  };
  const { game } = await nextHand('g');
  const now = await stored();
  expect(now.seats.map((s) => s.name)).toEqual(['Paul', 'Rita', 'Mara']);
  expect(now.seats[1].player).toBe('rita@x.test');
  expect([now.guests, now.invite, now.handNumber]).toEqual([['rita@x.test'], 'new', 5]);
  expect(game.hand!.players.map((p) => p.name)).toEqual(['Paul', 'Rita']);
  expect(game.hand!.players[1].holeCards).toBeNull();
});

it('leaves a hand alone that another page has dealt meanwhile', async () => {
  table.whileJudged = async () => {
    table.whileJudged = async () => {};
    await nextHand('g');
  };
  const { game } = await nextHand('g');
  expect(game.handNumber).toBe(5);
  expect((await stored()).handNumber).toBe(5);
});
