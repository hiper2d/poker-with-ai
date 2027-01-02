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
import { hearWords } from '@/lib/ai/judge';
import { msg } from '@/lib/game/test-fixtures';
import { advanceGame, humanAction, sendChatMessage, showCards } from './play-actions';

const db = realDb as unknown as MemoryDb;
const ref = db.collection('poker_games').doc('g');
const stored = async () => (await ref.get()).data() as unknown as Game;
const player = (name: string, holeCards: string[], streetCommitted: number) =>
  ({ name, holeCards, folded: false, startingStack: 10_000, streetCommitted, totalCommitted: 100 + streetCommitted, allIn: false });

/** The judge, the Pit Boss and the characters are the local stand-ins. */
beforeEach(async () => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('POKER_LOCAL', '1');
  vi.stubEnv('POKER_LOCAL_DELAY', '0');
  who.email = 'host@x.test';
  await db.recursiveDelete(ref);
  await db.collection('poker_users').doc(who.email).set({ tier: 'paid', balance: 5 });
  const game = gameWith({
    createdBy: who.email,
    status: 'BETTING',
    hand: {
      handNumber: 4, street: 'river', deck: [], board: ['9s', '3h', 'Kd', 'Jc', '2c'], players: [player('Paul', ['6h', '6s'], 0), player('Vex', ['Kc', '7d'], 400)],
      actionLog: [{ player: 'Vex', type: 'bet', amount: 400, street: 'river' }],
      pots: [], toAct: 'Paul', currentBet: 400, minRaise: 400, lastAggressor: 'Vex', acted: ['Vex'], complete: false, smallBlind: 50, bigBlind: 100,
    } as unknown as Game['hand'],
  });
  await ref.set(JSON.parse(JSON.stringify(game)));
});

it('a lie is heard, kept, and found out at the showdown', async () => {
  const said = await sendChatMessage('g', 'I have aces');
  expect(said).toMatchObject({ heard: { claim: { says: 'strong' } } });
  expect((await stored()).claims).toEqual([{ hand: 4, by: 'Paul', says: 'strong', words: 'I have aces', board: 5, moves: 1 }]);

  await humanAction('g', 'call');
  let result = await advanceGame('g');
  for (let i = 0; i < 3 && result.game.status !== 'HAND_RESULTS'; i++) result = await advanceGame('g');
  expect(result.game.handHistory.at(-1)?.words).toEqual([{ name: 'Paul', says: 'strong', words: 'I have aces', kept: false }]);
  expect((await stored()).handHistory.at(-1)?.words).toHaveLength(1);
  expect(result.messages.filter((m) => m.messageType === 'WORD').map((m) => m.msg)).toEqual(['Paul said "I have aces" and had a pair of 6\'s. A lie, and they all saw it.']);
});

it('words that come after the hand claim nothing', async () => {
  await ref.update({ status: 'HAND_RESULTS' });
  const said = await sendChatMessage('g', 'I had aces');
  expect(said.heard?.claim).toBeUndefined();
  expect((await stored()).claims).toBeUndefined();
});

it('a judge who is slower than the cards still proves it, once', async () => {
  const before = await stored();
  await humanAction('g', 'call');
  for (let i = 0; i < 4 && (await stored()).status !== 'HAND_RESULTS'; i++) await advanceGame('g');
  expect((await stored()).handHistory.at(-1)?.words).toBeUndefined();
  const said = [msg(1, 'HUMAN_PLAYER_MESSAGE', 'I have aces', 'Paul', 4)];
  await hearWords(before, said, [], {});
  await hearWords(before, said, [], {});
  expect((await stored()).handHistory.at(-1)?.words).toMatchObject([{ kept: false }]);
  expect((await sendChatMessage('g', 'Well played')).messages.filter((m) => m.messageType === 'WORD')).toHaveLength(1);
});

it('showing a bluff shows the lie, too', async () => {
  const game = await stored();
  await ref.update({
    status: 'HAND_RESULTS',
    claims: [{ hand: 4, by: 'Paul', says: 'strong', words: 'Aces', board: 5, moves: 0 }],
    hand: {
      ...game.hand!, complete: true, toAct: null,
      players: [player('Paul', ['7h', '5s'], 400), { ...player('Vex', ['Kc', '7d'], 0), folded: true }],
      actionLog: [{ player: 'Paul', type: 'bet', amount: 400, street: 'river' }, { player: 'Vex', type: 'fold', street: 'river' }],
    },
    handHistory: [{ handNumber: 4, winners: [{ name: 'Paul', amountWon: 700 }], potSize: 700, board: game.hand!.board, keyActions: '', eliminated: [] }],
  } as never);
  const { game: after, messages } = await showCards('g');
  expect(after.handHistory.at(-1)).toMatchObject({ shown: { bluff: true }, words: [{ kept: false }] });
  expect(messages.filter((m) => m.messageType === 'WORD').map((m) => m.msg)).toEqual(['Paul said "Aces" and had nothing. A lie, and they all saw it.']);
});
