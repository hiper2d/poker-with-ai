import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

const who = vi.hoisted(() => ({ email: 'host@x.test', balance: 5, drawn: [] as (() => unknown)[], stop: null as Error | null }));
vi.mock('next/server', () => ({ after: (run: () => unknown) => { who.drawn.push(run); } }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { email: who.email } }) }));
vi.mock('@/lib/logging/logger', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), with: () => logger };
  return { logger, Logger: class {} };
});
vi.mock('@/lib/api-keys', () => ({ getApiKeysForUser: async () => ({}), getTierAndKeys: async () => ({ tier: 'paid', apiKeys: {} }) }));
vi.mock('@/lib/spend-guard', () => ({ assertCanSpend: async () => { if (who.stop) throw who.stop; } }));
vi.mock('@/lib/user-balance', () => ({ getUserBalance: async () => who.balance }));
vi.mock('@/lib/firebase/server', async (original) => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('POKER_LOCAL', '1');
  const real = await original<typeof import('@/lib/firebase/server')>();
  vi.unstubAllEnvs();
  return { ...real, db: new MemoryDb() };
});

import { SUPPORTED_MODELS } from '@/config/models';
import { db as realDb } from '@/lib/firebase/server';
import { gameWith } from '@/lib/game/test-fixtures';
import { SpendLimitError } from '@/lib/spend-limits';
import type { Game } from '@/models/game';
import { playAgain } from './game-actions';

const db = realDb as unknown as MemoryDb;
const games = db.collection('poker_games');
const aiType = SUPPORTED_MODELS[0].id;
const portrait = (x: number) => ({ framing: { card: { left: x, top: 0, width: 1, height: 1 }, circle: { x, y: 0, d: 1 } }, bg: { size: '1', position: String(x) } });

beforeEach(async () => {
  Object.assign(who, { email: 'host@x.test', balance: 5, drawn: [], stop: null });
  const { bots } = gameWith({});
  const game = gameWith({
    id: 'dune-1',
    status: 'GAME_OVER',
    createdBy: 'host@x.test',
    gameMasterAiType: aiType,
    bots: [{ ...bots[1], aiType }],
    seats: [
      { seatIndex: 0, name: 'Paul', isHuman: true, stack: 30_000, status: 'active' },
      { seatIndex: 1, name: 'Rita', isHuman: true, player: 'rita@x.test', stack: 0, status: 'eliminated', eliminatedInHand: 2 },
      { seatIndex: 2, name: 'Mara', isHuman: false, stack: 0, status: 'eliminated', eliminatedInHand: 3 },
    ],
    guests: ['rita@x.test'],
    images: { status: 'ready', scene: true, portraits: { p0: portrait(0), p1: portrait(1), p2: portrait(2), dealer: portrait(9) } },
  });
  await games.doc('dune-1').set(JSON.parse(JSON.stringify(game)));
  for (const key of ['p0', 'p1', 'p2', 'dealer', 'scene-welcome']) {
    await games.doc('dune-1').collection('poker_images').doc(key).set({ mime: 'image/jpeg', data: `picture of ${key}`, expireAt: new Date(0) });
  }
});

async function second(): Promise<Game> {
  const answer = await playAgain('dune-1');
  if (!answer.ok) throw new Error(answer.message);
  return (await games.doc(answer.value).get()).data() as unknown as Game;
}

describe('playAgain', () => {
  it('opens a new table and moves the pictures with their people, without drawing again', async () => {
    const game = await second();
    expect(game).toMatchObject({ status: 'WELCOME', night: 2, handNumber: 0, createdBy: 'host@x.test' });
    expect(game.guests).toBeUndefined();
    expect(game.seats.map((s) => s.name)).toEqual(['Paul', 'Mara']);
    expect(game.images).toMatchObject({ status: 'ready', scene: true, portraits: { p0: portrait(0), p1: portrait(2), dealer: portrait(9) } });
    expect(Object.keys(game.images!.portraits!)).toHaveLength(3);
    const picture = (await games.doc(game.id).collection('poker_images').doc('p1').get()).data()!;
    expect(picture.data).toBe('picture of p2');
    expect((picture.expireAt as Date).getTime()).toBeGreaterThan(Date.now());
    expect(who.drawn).toHaveLength(0);
  });

  it('draws when the first night had no pictures', async () => {
    await games.doc('dune-1').update({ images: { status: 'failed' } });
    expect((await second()).images).toEqual({ status: 'pending' });
    expect(who.drawn).toHaveLength(1);
  });

  it('keeps pictures waiting when the day is used up, and gives up on a real failure', async () => {
    await games.doc('dune-1').update({ images: { status: 'failed' } });
    const { id } = await second();
    const status = async () => ((await games.doc(id).get()).data() as unknown as Game).images?.status;
    who.stop = new SpendLimitError('day', 'Used up.');
    await who.drawn[0]();
    expect(await status()).toBe('pending');
    who.stop = new Error('broken');
    await who.drawn[0]();
    expect(await status()).toBe('failed');
  });

  it('is for the host, after the end, and with money left', async () => {
    who.balance = 0;
    expect(await playAgain('dune-1')).toMatchObject({ ok: false, message: expect.stringMatching(/balance/i) });
    who.balance = 5;
    who.email = 'rita@x.test';
    expect(await playAgain('dune-1')).toMatchObject({ ok: false, message: expect.stringMatching(/Only the host/) });
    who.email = 'host@x.test';
    await games.doc('dune-1').update({ status: 'HAND_RESULTS' });
    expect(await playAgain('dune-1')).toMatchObject({ ok: false, message: expect.stringMatching(/not over/) });
  });
});
