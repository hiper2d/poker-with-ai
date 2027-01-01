import { beforeEach, expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

const who = vi.hoisted(() => ({ email: 'host@x.test' }));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { email: who.email } }) }));
vi.mock('@/lib/logging/logger', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), with: () => logger };
  return { logger, Logger: class {} };
});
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
import type { Game } from '@/models/game';
import { humanAction, watchBettor } from './play-actions';

const db = realDb as unknown as MemoryDb;
const ref = db.collection('poker_games').doc('g');
const stored = async () => (await ref.get()).data() as unknown as Game;
const player = (name: string, holeCards: string[], streetCommitted: number) =>
  ({ name, holeCards, folded: false, startingStack: 10_000, streetCommitted, totalCommitted: 100 + streetCommitted, allIn: false });

beforeEach(async () => {
  who.email = 'host@x.test';
  await db.recursiveDelete(ref);
  for (const email of ['host@x.test', 'rita@x.test']) await db.collection('poker_users').doc(email).set({ tier: 'paid' });
  const game = gameWith({
    createdBy: 'host@x.test',
    status: 'BETTING',
    hand: {
      handNumber: 4, street: 'flop', deck: ['2c', '4c', '5c'], board: ['9s', '3h', 'Kd'], players: [player('Paul', ['Ah', 'Qs'], 0), player('Vex', ['7c', '2d'], 400)],
      actionLog: [{ player: 'Vex', type: 'bet', amount: 400, street: 'flop' }],
      pots: [], toAct: 'Paul', currentBet: 400, minRaise: 400, lastAggressor: 'Vex', acted: ['Vex'], complete: false, smallBlind: 50, bigBlind: 100,
    } as unknown as Game['hand'],
  });
  await ref.set(JSON.parse(JSON.stringify(game)));
});

it('shows one sign, hides what is behind it, and the next move keeps it', async () => {
  const view = await watchBettor('g');
  expect(view.looks).toHaveLength(1);
  const text = JSON.stringify(view);
  for (const secret of ['"had"', '"weak"', '7c', '2d', '"signs"']) expect(text).not.toContain(secret);
  expect((await stored()).looks![0].had).toBe('weak');
  await expect(watchBettor('g')).rejects.toThrow('nobody to watch');
  const after = await humanAction('g', 'call');
  expect(after.game.looks).toEqual(view.looks);
  expect((await stored()).signs!.Vex).toBeDefined();
});

it('is not for somebody who has no seat here', async () => {
  who.email = 'rita@x.test';
  await expect(watchBettor('g')).rejects.toThrow('Not your table');
});
