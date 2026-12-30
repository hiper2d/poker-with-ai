import { describe, expect, it } from 'vitest';
import type { HandRecord } from '@/models/game';
import { finalPlace, ordinal, resultView, sentHomeBy } from './result-view';
import { gameWith } from './test-fixtures';

const record = (over: Partial<HandRecord>): HandRecord => ({
  handNumber: 4, winners: [], potSize: 0, board: [], keyActions: '', eliminated: [], ...over,
});
const shown = [{ name: 'Vex', cards: ['As', 'Ad'], hand: "Pair, A's" }, { name: 'Paul', cards: ['Ks', 'Kd'], hand: "Pair, K's" }];

describe('resultView', () => {
  const view = (over: Partial<HandRecord>) => resultView(gameWith({ handHistory: [record(over)] }));

  it('says who won with what', () => {
    expect(view({ winners: [{ name: 'Vex', amountWon: 3400, hand: "Pair, A's" }], showdown: shown, eliminated: ['Paul'] })).toEqual({
      title: 'Vex wins 3,400', line: "Pair, A's", out: ['You'],
    });
    expect(view({ winners: [{ name: 'Paul', amountWon: 150 }] })).toMatchObject({ title: 'You win 150', line: 'Nobody called' });
  });

  it('names everybody who got a share, the largest first', () => {
    const winners = [{ name: 'Paul', amountWon: 100 }, { name: 'Vex', amountWon: 900 }];
    expect(view({ winners, showdown: shown })).toMatchObject({ title: 'Vex 900 · You 100', line: 'The pot is shared' });
  });

  it('stays when the hand decided the game', () => {
    const handHistory = [record({ winners: [{ name: 'Vex', amountWon: 1 }] })];
    expect(resultView(gameWith({ status: 'GAME_OVER', handHistory }))?.title).toBe('Vex wins 1');
  });

  it('is gone when the next hand is dealt', () => {
    const winners = [{ name: 'Vex', amountWon: 1 }];
    expect(resultView(gameWith({ status: 'BETTING', handHistory: [record({ winners })] }))).toBeNull();
    expect(resultView(gameWith({ handNumber: 5, handHistory: [record({ winners })] }))).toBeNull();
  });
});

describe('the end of a game', () => {
  const game = gameWith({ handHistory: [record({ handNumber: 3, winners: [{ name: 'Vex', amountWon: 9 }, { name: 'Mara', amountWon: 20 }] })] });
  game.seats = [
    { seatIndex: 0, name: 'Paul', isHuman: true, stack: 0, status: 'eliminated', eliminatedInHand: 3 },
    { seatIndex: 1, name: 'Vex', isHuman: false, stack: 0, status: 'eliminated', eliminatedInHand: 7 },
    { seatIndex: 2, name: 'Mara', isHuman: false, stack: 9, status: 'active' },
    { seatIndex: 3, name: 'Zed', isHuman: false, stack: 0, status: 'eliminated', eliminatedInHand: 3 },
  ];

  it('counts places from the last one standing', () => {
    expect(['Mara', 'Vex', 'Paul', 'Zed'].map((n) => finalPlace(game, n))).toEqual([1, 2, 3, 3]);
    expect(finalPlace(gameWith({}), 'Paul')).toBeNull();
    expect([1, 2, 3, 4, 11, 21].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '21st']);
  });

  it('knows who did it', () => {
    expect(sentHomeBy(game, 'Paul')).toBe('Mara');
    expect(sentHomeBy(game, 'Mara')).toBeNull();
  });
});
