import { beforeEach, expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

const who = vi.hoisted(() => ({ email: 'host@x.test' }));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { email: who.email } }) }));
vi.mock('@/lib/logging/logger', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), with: () => logger };
  return { logger, Logger: class {} };
});
// Neither a key nor a limit is asked for: there is no model call in it.
const never = vi.hoisted(() => () => { throw new Error('asked for money or keys'); });
vi.mock('@/lib/api-keys', () => ({ getApiKeysForUser: never, getTierAndKeys: never }));
vi.mock('@/lib/spend-guard', () => ({ assertTableCanPay: never, assertCanSpend: never }));
vi.mock('@/lib/firebase/server', async (original) => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('POKER_LOCAL', '1');
  const real = await original<typeof import('@/lib/firebase/server')>();
  vi.unstubAllEnvs();
  return { ...real, db: new MemoryDb() };
});

import { db as realDb } from '@/lib/firebase/server';
import { gameWith } from '@/lib/game/test-fixtures';
import type { Game, Seat } from '@/models/game';
import { skipToEnd } from './play-actions';

const db = realDb as unknown as MemoryDb;
const ref = db.collection('poker_games').doc('g');
const stored = async () => (await ref.get()).data() as unknown as Game;
const seat = (seatIndex: number, name: string, over: Partial<Seat> = {}): Seat => ({ seatIndex, name, isHuman: false, stack: 10_000, status: 'active', ...over });
const out: Partial<Seat> = { stack: 0, status: 'eliminated', eliminatedInHand: 4 };
const stale = { actor: 'Vex', kind: 'CHAT_REPLY' as const, trigger: 'result' as const, cause: { author: 'GM', text: 'an old hand' } };

async function open(over: Partial<Game> = {}) {
  await db.recursiveDelete(ref);
  const game = gameWith({
    createdBy: 'host@x.test',
    seats: [seat(0, 'Paul', { isHuman: true, ...out }), seat(1, 'Vex', { stack: 20_000 }), seat(2, 'Mara')],
    chatQueue: [stale],
    gameError: { message: 'Out of play for today', details: '', failedAction: 'advanceGame', retryable: true, limit: {}, timestamp: 0 },
    ...over,
  });
  await ref.set(JSON.parse(JSON.stringify(game)));
}

beforeEach(async () => {
  who.email = 'host@x.test';
  await db.collection('poker_users').doc('host@x.test').set({ tier: 'paid' });
  await open();
});

it('ends the night without a model call, also at a table that a limit has stopped', async () => {
  const { game, messages, chatQueued } = await skipToEnd('g');
  const now = await stored();
  expect([game.status, now.status, now.gameError]).toEqual(['GAME_OVER', 'GAME_OVER', null]);
  const winner = now.seats.find((s) => s.status === 'active')!;
  expect(winner.stack).toBe(30_000);
  expect(messages.at(-1)!.messageType).not.toBe('SYSTEM_ERROR');
  // The one who went out speaks first, the winner has the last word. The old reaction is dropped.
  const loser = now.seats.find((s) => !s.isHuman && s.status === 'eliminated')!;
  expect(now.chatQueue.map((e) => e.actor)).toEqual([loser.name, winner.name]);
  expect(chatQueued).toBe(2);
  // The cards of the last hand are only sent when they were shown.
  if (!now.handHistory.at(-1)!.showdown) expect(game.hand!.players.every((p) => !p.holeCards)).toBe(true);
});

it('leaves somebody who is speaking their place in the queue', async () => {
  await open({ leases: { Vex: { token: 't', until: Date.now() + 60_000 } } });
  await skipToEnd('g');
  const { chatQueue } = await stored();
  expect(chatQueue).toHaveLength(3);
  expect(chatQueue[0]).toEqual(stale);
});

it('refuses while a person still plays, and for somebody who does not run the table', async () => {
  const seats = [seat(0, 'Paul', { isHuman: true, ...out }), seat(1, 'Rita', { isHuman: true, player: 'rita@x.test' }), seat(2, 'Mara')];
  await open({ seats, guests: ['rita@x.test'] });
  await expect(skipToEnd('g')).rejects.toThrow('still playing');
  who.email = 'rita@x.test';
  await expect(skipToEnd('g')).rejects.toThrow('Not your table');
  expect((await stored()).handNumber).toBe(4);
});
