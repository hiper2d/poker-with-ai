import { describe, expect, it } from 'vitest';
import type { Card, HandState } from '@/lib/engine/types';
import type { HandRecord } from '@/models/game';
import { talkChanges } from './talk';
import { tellOf, tellsThatPaid, tellText } from './tell';
import { gameWith } from './test-fixtures';

const board: Card[] = ['2h', '5d', '9c', 'Kd', '3s'];
const game = (style: 'scared' | 'steady' | 'bold' | 'reckless', reason = '') =>
  gameWith({ playStyles: { Vex: { style, since: 2, reason } } });
const table = (cards: [Card, Card], over: { put?: number; street?: 'preflop' | 'flop' | 'turn' | 'river'; board?: Card[] } = {}) => {
  const player = (name: string, holeCards: [Card, Card]) => ({
    name, holeCards, startingStack: 10_000, streetCommitted: 0, totalCommitted: over.put ?? 2_400, folded: false, allIn: false,
  });
  const hand = {
    board: over.board ?? board, bigBlind: 100,
    players: [player('Paul', ['Kh', 'Ks']), player('Vex', cards)],
    actionLog: [{ player: 'Vex', type: 'call', street: over.street ?? 'river' }],
  } as Pick<HandState, 'players' | 'board' | 'bigBlind' | 'actionLog'>;
  return { hand, result: { showdown: [{ name: 'Paul', cards: ['Kh', 'Ks'] as Card[], hand: "Three of a Kind, K's" }, { name: 'Vex', cards: cards as Card[], hand: 'Q High' }] } };
};
const tell = (g: ReturnType<typeof game>, cards: [Card, Card], over = {}) => {
  const { hand, result } = table(cards, over);
  return tellOf(g, hand, result);
};

describe('tellOf', () => {
  it('names a wild character who paid with nothing, and who made them so', () => {
    expect(tell(game('reckless', "Paul got under Vex's skin in hand #2."), ['Qh', '7s'])).toEqual({ name: 'Vex', style: 'reckless', put: 2_400, by: 'Paul' });
    expect(tell(game('bold', "Vex folded to Paul's bluff in hand #2."), ['Qh', '7s'])?.by).toBe('Paul');
    expect(tell(game('bold', 'Vex came out 900 ahead in hand #2.'), ['Qh', '7s'])).toEqual({ name: 'Vex', style: 'bold', put: 2_400 });
  });

  it('knows the sentences that words leave behind', () => {
    for (const push of ['provokes', 'encourages'] as const) {
      const [change] = talkChanges(game('steady'), [{ listener: 'Vex', speaker: 'Paul', style: { push, probability: 1 } }]).styles;
      expect(tell(gameWith({ playStyles: { Vex: change } }), ['Qh', '7s'])).toMatchObject({ style: 'bold', by: 'Paul' });
    }
  });

  it('blames nobody who tried to calm them down', () => {
    expect(tell(game('bold', 'Paul made Vex nervous in hand #2.'), ['Qh', '7s'])).not.toHaveProperty('by');
  });

  it('says nothing about other moods, a real hand or small change', () => {
    expect(tell(game('steady'), ['Qh', '7s'])).toBeUndefined();
    expect(tell(game('scared'), ['Qh', '7s'])).toBeUndefined();
    expect(tell(game('reckless'), ['Qh', '9s'])).toBeUndefined();
    expect(tell(game('reckless'), ['Qh', '7s'], { put: 400 })).toBeUndefined();
  });

  it('counts a small pair that two cards on the board beat, not a good one', () => {
    expect(tell(game('bold'), ['Qh', '3c'])).toBeDefined();
    expect(tell(game('bold'), ['4h', '4c'])).toBeDefined();
    expect(tell(game('bold'), ['4h', '4c'], { street: 'preflop' })).toBeUndefined();
    expect(tell(game('bold'), ['Kh', '3c'])).toBeUndefined();
    // Three of a kind and a pair on the board are something else.
    expect(tell(game('bold'), ['5h', '5c'])).toBeUndefined();
  });

  it('calls good cards that were all in early bad luck, and poor ones not', () => {
    expect(tell(game('reckless'), ['Ah', 'Qs'], { street: 'preflop' })).toBeUndefined();
    expect(tell(game('reckless'), ['Ah', 'Qs'], { street: 'turn' })).toBeDefined();
    expect(tell(game('reckless'), ['Jh', '7s'], { street: 'preflop' })).toBeDefined();
  });

  it('leaves out what came back uncalled', () => {
    const { hand, result } = table(['Qh', '7s']);
    expect(tellOf(game('reckless'), hand, { ...result, returned: { name: 'Vex', amount: 400 } })?.put).toBe(2_000);
  });
});

describe('what is said about it', () => {
  const record = (over: Partial<HandRecord> = {}): HandRecord => ({
    handNumber: 4, winners: [{ name: 'Paul', amountWon: 4_800 }], potSize: 4_800, board, keyActions: '', eliminated: [],
    showdown: [{ name: 'Vex', cards: ['Qh', '7s'], hand: 'Q High' }], tell: { name: 'Vex', style: 'reckless', put: 2_400, by: 'Paul' }, ...over,
  });

  it('reads like one line, for everybody at the table', () => {
    expect(tellText(record(), 'Paul')).toBe('Vex was reckless: 2,400 on Q High. Your doing.');
    expect(tellText(record(), 'Rita')).toBe("Vex was reckless: 2,400 on Q High. Paul's doing.");
    expect(tellText(record({ winners: [{ name: 'Vex', amountWon: 1 }], tell: { name: 'Vex', style: 'bold', put: 2_400 } }), 'Paul')).toBe('Vex was bold: 2,400 on Q High, and it worked.');
    expect(tellText(record({ showdown: [{ name: 'Vex', cards: ['Qh', '7s'], hand: "Pair, 5's (K kicker)" }] }), 'Paul')).toMatch(/on nothing but the board\./);
    expect(tellText(record({ showdown: [{ name: 'Vex', cards: ['Qh', 'Tc'], hand: "Pair, 10's" }] }), 'Paul')).toBe("Vex was reckless: 2,400 on a pair of 10's. Your doing.");
    expect(tellText(record({ tell: undefined }), 'Paul')).toBeNull();
  });

  it('adds up what the player won with it', () => {
    expect(tellsThatPaid([record(), record(), record({ winners: [{ name: 'Mara', amountWon: 1 }] })], 'Paul')).toEqual({ names: ['Vex'], chips: 4_800 });
    expect(tellsThatPaid([record()], 'Rita')).toBeNull();
  });
});
