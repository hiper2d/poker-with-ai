import { expect, it, vi } from 'vitest';

vi.mock('@/lib/logging/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('@/lib/firebase/server', async (original) => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('POKER_LOCAL', '1');
  const real = await original<typeof import('@/lib/firebase/server')>();
  vi.unstubAllEnvs();
  return { ...real, db: new MemoryDb() };
});

import { db } from '@/lib/firebase/server';
import { gameWith } from '@/lib/game/test-fixtures';
import { readRecord, recordNights } from './player-record';

it('counts a night once, for whoever is done with it, and leaves the rest of the account alone', async () => {
  const users = db.collection('poker_users');
  await users.doc('u').set({ tier: 'paid', balance: 3 });
  await users.doc('r').set({ tier: 'free' });
  const game = gameWith({
    handNumber: 4,
    seats: [
      { seatIndex: 0, name: 'Paul', isHuman: true, player: 'u', stack: 10, status: 'active' },
      { seatIndex: 1, name: 'Rita', isHuman: true, player: 'r', stack: 0, status: 'eliminated', eliminatedInHand: 4 },
      { seatIndex: 2, name: 'Mara', isHuman: false, stack: 10, status: 'active' },
    ],
  });
  await recordNights(game, []);
  await recordNights(game, []);
  expect(await readRecord('u')).toBeUndefined();
  expect(await readRecord('r')).toMatchObject({ nights: 1, won: 0, recent: [{ place: 3, seats: 3 }] });

  // The next hands are not hers any more. The last one is his.
  const end = { ...game, handNumber: 9, seats: game.seats.map((s) => (s.name === 'Mara' ? { ...s, stack: 0, status: 'eliminated' as const, eliminatedInHand: 9 } : s)) };
  await recordNights(end, []);
  expect(await readRecord('u')).toMatchObject({ nights: 1, won: 1 });
  expect((await readRecord('r'))!.nights).toBe(1);
  expect((await users.doc('u').get()).data()).toMatchObject({ tier: 'paid', balance: 3 });
});
