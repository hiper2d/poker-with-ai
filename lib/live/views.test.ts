import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

vi.mock('@/lib/firebase/server', async () => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  return { db: new MemoryDb(), COLLECTIONS: { games: 'poker_games', views: 'poker_views' } };
});
vi.mock('@/lib/logging/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { db as realDb } from '@/lib/firebase/server';
import { TAIL, viewId, type StoredView } from '@/lib/game/live-view';
import { gameWith, msg } from '@/lib/game/test-fixtures';
import type { Game, GameMessage } from '@/models/game';
import { deleteViews, uidOf, writeViews } from './views';

const db = realDb as unknown as MemoryDb;
const HOST = 'host@x.test';
const GUEST = 'guest@x.test';
const expireAt = new Date(5_000_000);
const game = db.collection('poker_games').doc('g');
const viewOf = async (email: string) => (await db.collection('poker_views').doc(viewId('g', uidOf(email))).get()).data() as unknown as StoredView & { expireAt: Date };

async function table(guest: boolean, messages = 3) {
  const base = gameWith({ createdBy: HOST, status: 'BETTING', messageCounter: messages, noMoney: [GUEST], paidBy: { [GUEST]: 1 }, invite: 'secret-key' });
  base.seats[0].player = HOST;
  if (guest) Object.assign(base.seats[1], { isHuman: true, player: GUEST, name: 'Rita' });
  base.hand = {
    complete: false, board: [], deck: ['2c'],
    players: [{ name: 'Paul', holeCards: ['As', 'Ad'], folded: false }, { name: 'Rita', holeCards: ['7h', '2d'], folded: false }],
  } as unknown as Game['hand'];
  await game.set({ ...(base as unknown as Record<string, unknown>), expireAt });
  for (let i = 1; i <= messages; i++) await game.collection('messages').doc(msg(i, 'GAME_ACTION', '').id!).set({ ...msg(i, 'GAME_ACTION', `m${i}`), expireAt });
}

beforeEach(async () => {
  await db.recursiveDelete(game);
  await deleteViews('g');
});

describe('the views browsers listen to', () => {
  it('hold only what their own player may see', async () => {
    await table(true);
    await writeViews('g');
    const [host, guest] = [await viewOf(HOST), await viewOf(GUEST)];
    expect(host.game).toContain('"As"');
    expect(host.game).not.toContain('"7h"');
    expect(guest.game).toContain('"7h"');
    expect(guest.game).not.toContain('"As"');
    for (const v of [host, guest]) expect(v.game).not.toContain('"2c"');
    expect(JSON.stringify(host)).not.toContain(GUEST);
    expect(JSON.stringify(guest)).not.toContain(HOST);
    expect(guest.game).not.toContain('secret-key');
  });
  it('belong to one account each and expire with the table', async () => {
    await table(true);
    await writeViews('g');
    expect(await viewOf(GUEST)).toMatchObject({ uid: uidOf(GUEST), gameId: 'g', expireAt });
    expect(uidOf(' Guest@X.test')).toBe(uidOf(GUEST));
    expect(viewId('g', uidOf(GUEST)).split('__')).toHaveLength(2);
  });
  it('carry the newest messages only', async () => {
    await table(true, TAIL + 12);
    await writeViews('g');
    const messages = JSON.parse((await viewOf(HOST)).messages) as GameMessage[];
    expect([messages.length, messages[0].msg, messages[TAIL - 1].msg]).toEqual([TAIL, 'm13', `m${TAIL + 12}`]);
    expect(messages[0]).not.toHaveProperty('expireAt');
  });
  it('change their mark only when something changed for that player', async () => {
    await table(true);
    await writeViews('g');
    const before = [await viewOf(HOST), await viewOf(GUEST)];
    await writeViews('g');
    expect([await viewOf(HOST), await viewOf(GUEST)]).toEqual(before);
    await game.update({ invite: 'new-key' }); // only the host sees it
    await writeViews('g');
    expect((await viewOf(HOST)).mark).not.toBe(before[0].mark);
    expect((await viewOf(GUEST)).mark).toBe(before[1].mark);
  });
  it('are not written for a table with one person', async () => {
    await table(false);
    await writeViews('g');
    expect((await db.collection('poker_views').get()).empty).toBe(true);
  });
  it('go with the table', async () => {
    await table(true);
    await writeViews('g');
    await deleteViews('g');
    expect((await db.collection('poker_views').get()).empty).toBe(true);
  });
});
