import { describe, expect, it } from 'vitest';
import type { HandState, PlayerHandState } from '@/lib/engine/types';
import type { Game } from '@/models/game';
import { belongsTo, seatOf, viewGame } from './players';
import { gameWith } from './test-fixtures';

const HOST = 'host@x.test';
const GUEST = 'guest@x.test';
const NAMES = ['Paul', 'Vex', 'Rita', 'Mara'];

/** Paul is the host's, Rita a guest's, the others are bots. */
const table = (complete = false, ...folded: string[]): Game =>
  gameWith({
    createdBy: HOST,
    status: 'BETTING',
    seats: NAMES.map((name, seatIndex) => ({
      seatIndex, name, stack: 1, status: 'active', isHuman: ['Paul', 'Rita'].includes(name), ...(name === 'Paul' ? { player: HOST } : name === 'Rita' ? { player: GUEST } : {}),
    })),
    bots: ['Vex', 'Mara'].map((name) => ({
      name, gender: 'f', story: '', personaId: 'p', aiType: 'claude', summaries: ['Rita bluffs'], chatWatermark: 0, tokenUsage: { inputTokens: 1, outputTokens: 1, costUsd: 7 },
    })),
    hand: {
      players: NAMES.map((name): PlayerHandState => ({
        name, holeCards: ['As', 'Kd'], startingStack: 1, streetCommitted: 0, totalCommitted: 0, folded: folded.includes(name), allIn: true,
      })),
      complete, deck: ['2c'], board: [],
    } as unknown as HandState,
    totalGameCost: 7,
    noMoney: [GUEST],
    paidBy: { [HOST]: 6, [GUEST]: 1 },
    gameError: { message: 'Vex is stuck', details: 'key abc', failedAction: 'x', model: 'claude', retryable: true, timestamp: 0 },
  });
const shown = (game: Game, email: string) => viewGame(game, email).hand!.players.filter((p) => p.holeCards).map((p) => p.name);

describe('whose cards reach the browser', () => {
  it('only your own while there is betting', () => {
    expect(shown(table(), HOST)).toEqual(['Paul']);
    expect(shown(table(), GUEST)).toEqual(['Rita']);
    expect(shown(table(false, 'Rita'), GUEST)).toEqual(['Rita']);
  });

  it('those at a showdown, never those who folded', () => {
    expect(shown(table(true), GUEST)).toEqual(NAMES);
    expect(shown(table(true, 'Paul', 'Mara'), GUEST)).toEqual(['Vex', 'Rita']);
    expect(shown(table(true, 'Paul', 'Mara'), HOST)).toEqual(['Paul', 'Vex', 'Rita']);
  });

  it('nobody else shows when everybody folded to the winner', () => {
    expect(shown(table(true, 'Paul', 'Vex', 'Mara'), HOST)).toEqual(['Paul']);
  });
});

describe('one view per player', () => {
  it('is written from the viewer\'s seat', () => {
    const view = viewGame(table(), GUEST);
    expect(view.humanPlayerName).toBe('Rita');
    expect(view.seats.map((s) => [s.isHuman, !!s.isGuest])).toEqual([[false, true], [false, false], [true, false], [false, false]]);
  });

  it('has no emails, no deck and no notes, for nobody', () => {
    for (const [me, other] of [[HOST, GUEST], [GUEST, HOST]]) {
      const text = JSON.stringify(viewGame(table(), me));
      expect(text).not.toContain(other);
      expect(text).not.toContain('Rita bluffs');
      expect(viewGame(table(), me).hand!.deck).toEqual([]);
    }
  });

  it('keeps costs and technical trouble with the host', () => {
    const guest = viewGame(table(), GUEST);
    expect(guest.gameError).toMatchObject({ message: 'Vex is stuck', details: '' });
    expect(JSON.stringify(guest)).not.toMatch(/abc|"costUsd"|"totalGameCost"/);
    expect(viewGame(table(), HOST)).toMatchObject({ totalGameCost: 7, gameError: { details: 'key abc' } });
  });

  it('is refused to strangers', () => {
    expect(belongsTo(table(), 'other@x.test')).toBe(false);
    expect(() => viewGame(table(), 'other@x.test')).toThrow('Not your table');
  });

  it('gives a table from before several could play to its host', () => {
    const old = gameWith({ createdBy: HOST });
    expect(seatOf(old, HOST)?.name).toBe('Paul');
    expect(viewGame(old, HOST).humanPlayerName).toBe('Paul');
  });
});
