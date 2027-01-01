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
import { advanceGame, nextHand, showCards } from './play-actions';

const db = realDb as unknown as MemoryDb;
const ref = db.collection('poker_games').doc('g');
const stored = async () => (await ref.get()).data() as unknown as Game;
const player = (name: string, holeCards: string[], folded: boolean) =>
  ({ name, holeCards, folded, startingStack: 10_000, streetCommitted: 0, totalCommitted: 0, allIn: false });

beforeEach(async () => {
  who.email = 'host@x.test';
  await db.recursiveDelete(ref);
  for (const email of ['host@x.test', 'rita@x.test']) await db.collection('poker_users').doc(email).set({ tier: 'paid' });
  const game = gameWith({
    createdBy: 'host@x.test',
    hand: {
      handNumber: 4, street: 'flop', deck: [], board: ['9s', '3h', 'Kd'], players: [player('Paul', ['7c', '2d'], false), player('Vex', ['Ah', 'Qs'], true)],
      actionLog: [{ player: 'Paul', type: 'bet', amount: 400, street: 'flop' }, { player: 'Vex', type: 'fold', street: 'flop' }],
      pots: [], toAct: null, currentBet: 0, minRaise: 100, lastAggressor: null, acted: [], complete: true, smallBlind: 50, bigBlind: 100,
    } as unknown as Game['hand'],
    handHistory: [{ handNumber: 4, winners: [{ name: 'Paul', amountWon: 600 }], potSize: 600, board: ['9s', '3h', 'Kd'], keyActions: '', eliminated: [] }],
  });
  await ref.set(JSON.parse(JSON.stringify(game)));
});

it('turns the cards over, moves whoever folded, and lets them answer', async () => {
  const { game, messages, chatQueued } = await showCards('g');
  const now = await stored();
  expect(now.handHistory.at(-1)!.shown).toMatchObject({ name: 'Paul', cards: ['7c', '2d'], bluff: true });
  expect(now.playStyles!.Vex.style).toBe('bold');
  expect(messages.map((m) => m.messageType)).toEqual(['SHOWN', 'PLAY_STYLE']);
  expect(now.chatQueue.map((e) => e.actor)).toEqual(['Vex']);
  expect(chatQueued).toBe(1);
  // What the other one folded stays their secret.
  expect(game.hand!.players[1].holeCards).toBeNull();
});

it('works once, and not after the next deal', async () => {
  await showCards('g');
  await expect(showCards('g')).rejects.toThrow('too late');
  expect((await stored()).chatQueue).toHaveLength(1);
  await nextHand('g');
  expect((await stored()).handHistory.at(-1)!.shown?.name).toBe('Paul');
  await expect(showCards('g')).rejects.toThrow();
});

it('is not for somebody who has no seat here', async () => {
  who.email = 'rita@x.test';
  await expect(showCards('g')).rejects.toThrow('Not your table');
  expect((await stored()).handHistory.at(-1)!.shown).toBeUndefined();
});

it('lets a bold character show a person the bluff they folded to, and tells the log after the result', async () => {
  const game = await stored();
  const hand = game.hand!;
  const bet = [{ player: 'Vex', type: 'bet', amount: 400, street: 'flop' }, { player: 'Paul', type: 'fold', street: 'flop' }];
  const [paul, vex] = [player('Paul', ['Ah', 'Qs'], true), player('Vex', ['7c', '2d'], false)].map((p) => ({ ...p, totalCommitted: p.name === 'Vex' ? 700 : 300 }));
  await ref.update(JSON.parse(JSON.stringify({ status: 'BETTING', handHistory: [], hand: { ...hand, players: [paul, vex], actionLog: bet }, playStyles: { Vex: { style: 'bold', since: 1 } } })));
  const random = vi.spyOn(Math, 'random').mockReturnValue(0);
  for (let i = 0; i < 4 && (await stored()).status !== 'HAND_RESULTS'; i++) await advanceGame('g');
  random.mockRestore();
  const now = await stored();
  expect(now.handHistory.at(-1)!.shown).toMatchObject({ name: 'Vex', cards: ['7c', '2d'], bluff: true });
  const log = (await ref.collection('messages').orderBy('__name__').get()).docs.map((d) => d.data() as { messageType: string; msg: string });
  expect(log.filter((m) => ['HAND_RESULT', 'SHOWN'].includes(m.messageType)).map((m) => m.msg)).toEqual(['Vex wins 600.', 'Vex shows nothing (7c 2d). It was a bluff.']);
  expect(now.chatQueue[0]).toMatchObject({ actor: 'Vex', cause: { text: 'Vex wins 600. Vex shows nothing (7c 2d). It was a bluff.' } });
});

it('lets a friend at the table show, and only their own hand', async () => {
  const game = await stored();
  const [paul, vex, mara] = game.seats;
  const rita = { ...vex, name: 'Rita', isHuman: true, player: 'rita@x.test' };
  const players = [player('Paul', ['Ah', 'Qs'], true), player('Rita', ['7c', '2d'], false)];
  await ref.update(JSON.parse(JSON.stringify({
    seats: [paul, rita, { ...mara, stack: 5000, status: 'active' }], guests: ['rita@x.test'],
    hand: { ...game.hand!, players, actionLog: [{ player: 'Rita', type: 'bet', amount: 400, street: 'flop' }, { player: 'Paul', type: 'fold', street: 'flop' }] },
    handHistory: [{ ...game.handHistory[0], winners: [{ name: 'Rita', amountWon: 600 }] }],
  })));
  await expect(showCards('g')).rejects.toThrow('too late'); // the host folded
  who.email = 'rita@x.test';
  const { game: view } = await showCards('g');
  expect(view.handHistory.at(-1)!.shown).toMatchObject({ name: 'Rita', bluff: true });
  expect(JSON.stringify(view)).not.toContain('"Ah"');
});
