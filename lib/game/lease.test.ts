import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

vi.mock('@/lib/firebase/server', async () => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  return { db: new MemoryDb(), COLLECTIONS: { games: 'poker_games' } };
});

import { db as realDb } from '@/lib/firebase/server';
import type { Game } from '@/models/game';
import { LEASE_MS, WAITING, withLease } from './lease';
import { gameWith } from './test-fixtures';

const db = realDb as unknown as MemoryDb;
const due = () => true;
let game: Game;

beforeEach(async () => {
  game = gameWith({ id: 'g' });
  await db.collection('poker_games').doc('g').set(game as never);
});

/** A model call that ends when the test says so. */
function slowCall() {
  let finish = () => {};
  const done = new Promise<void>((resolve) => { finish = resolve; });
  return { done, finish };
}

describe('withLease', () => {
  it('lets one caller in and sends the other away, until the first is done', async () => {
    const call = slowCall();
    const first = withLease(game, game.bots[0], due, async () => { await call.done; return 'answer'; });
    await new Promise((r) => setTimeout(r, 0));
    expect(await withLease(game, game.bots[0], due, async () => 'twice')).toBe(WAITING);
    expect(await withLease(game, game.bots[1], due, async () => 'another bot')).toBe('another bot');
    call.finish();
    expect(await first).toBe('answer');
    expect(await withLease(game, game.bots[0], due, async () => 'next')).toBe('next');
  });

  it('gives the lease back when the call fails', async () => {
    await expect(withLease(game, game.bots[0], due, async () => { throw new Error('model down'); })).rejects.toThrow('model down');
    expect(await withLease(game, game.bots[0], due, async () => 'retry')).toBe('retry');
  });

  it('does not repeat a step somebody else has done', async () => {
    const work = vi.fn();
    expect(await withLease(game, game.bots[0], (fresh) => fresh.handNumber === 99, work)).toBe(WAITING);
    expect(work).not.toHaveBeenCalled();
  });

  it('takes over a dead lease, and the late answer is thrown away', async () => {
    let time = 1_000;
    const now = () => time;
    const call = slowCall();
    const saved: string[] = [];
    const late = withLease(game, game.bots[0], due, async (check) => { await call.done; await check(); saved.push('late'); }, now);
    await new Promise((r) => setTimeout(r, 0));
    time += LEASE_MS + 1;
    await withLease(game, game.bots[0], due, async (check) => { await check(); saved.push('new'); }, now);
    call.finish();
    expect(await late).toBe(WAITING);
    expect(saved).toEqual(['new']);
  });

  it('works with the bot as it is now, not as it was read', async () => {
    const stored = gameWith({ id: 'g' });
    stored.bots[0].summaries = ['written by the other lane'];
    await db.collection('poker_games').doc('g').set(stored as never);
    await withLease(game, game.bots[0], due, async () => {});
    expect(game.bots[0].summaries).toEqual(['written by the other lane']);
  });
});
