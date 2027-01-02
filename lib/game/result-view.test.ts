import { describe, expect, it } from 'vitest';
import type { HandRecord } from '@/models/game';
import { chipsOf, finalPlace, lastStand, ordinal, resultView, runOut, sentHomeBy, winningHand } from './result-view';
import { gameWith } from './test-fixtures';

const record = (over: Partial<HandRecord>): HandRecord => ({
  handNumber: 4, winners: [], potSize: 0, board: [], keyActions: '', eliminated: [], ...over,
});
const shown = [{ name: 'Vex', cards: ['As', 'Ad'], hand: "Pair, A's" }, { name: 'Paul', cards: ['Ks', 'Kd'], hand: "Pair, K's" }];

describe('resultView', () => {
  const view = (over: Partial<HandRecord>) => resultView(gameWith({ handHistory: [record(over)] }));

  it('says who won with what', () => {
    expect(view({ winners: [{ name: 'Vex', amountWon: 3400, hand: "Pair, A's" }], showdown: shown, eliminated: ['Paul'] })).toEqual({
      title: 'Vex wins 3,400', line: "Pair, A's", out: ['You'], notes: [],
    });
    expect(view({ winners: [{ name: 'Paul', amountWon: 150 }] })).toMatchObject({ title: 'You win 150', line: 'Everybody else folded' });
  });

  it('names everybody who got a share, the largest first', () => {
    const winners = [{ name: 'Paul', amountWon: 100 }, { name: 'Vex', amountWon: 900 }];
    expect(view({ winners, showdown: shown })).toMatchObject({ title: 'Vex 900 · You 100', line: 'The pot is shared' });
  });

  it('knows a side pot from a shared one', () => {
    const won = (a: string, b: string) => [{ name: 'Paul', amountWon: 100, hand: a }, { name: 'Vex', amountWon: 900, hand: b }];
    expect(view({ winners: won('A High', 'A High'), showdown: shown })!.line).toBe('The pot is shared');
    expect(view({ winners: won("Three of a Kind, 7's", "Full House, 9's over Q's"), showdown: shown })!.line).toBe('Main pot and side pot');
  });

  it('tells what a mood threw in', () => {
    const tell = { name: 'Vex', style: 'bold' as const, put: 900, by: 'Paul' };
    expect(view({ winners: [{ name: 'Paul', amountWon: 1_800 }], showdown: [{ name: 'Vex', cards: ['Qs', '7d'], hand: 'Q High' }], tell })?.tell).toBe('Vex was bold: 900 on Q High. Your doing.');
  });

  it('says whom the hand made scared or reckless, when nothing else is to be told', () => {
    const winners = [{ name: 'Paul', amountWon: 3_000 }];
    const news = (style: 'scared' | 'reckless' | 'bold', over: object = {}, hand: Partial<HandRecord> = {}) =>
      resultView(gameWith({ handHistory: [record({ winners, ...hand })], playStyles: { Vex: { style, since: 4, ...over } } }))?.tell;
    expect(news('reckless')).toBe('Vex is reckless now. Wait for a good hand.');
    expect(news('scared')).toBe('Vex is scared now. A good time to bluff.');
    expect([news('bold'), news('scared', { since: 3 }), news('reckless', { talk: 4 })]).toEqual([undefined, undefined, undefined]);
    expect(news('reckless', {}, { tell: { name: 'Vex', style: 'bold', put: 900, by: 'Paul' }, showdown: [{ name: 'Vex', cards: ['Qs', '7d'], hand: 'Q High' }] })).toContain('Your doing');
    const out = gameWith({ handHistory: [record({ winners })], playStyles: { Mara: { style: 'scared', since: 4 } } });
    expect(resultView(out)?.tell).toBeUndefined(); // Mara is out
  });

  it('stays when the hand decided the game', () => {
    const handHistory = [record({ winners: [{ name: 'Vex', amountWon: 1 }] })];
    expect(resultView(gameWith({ status: 'GAME_OVER', handHistory }))?.title).toBe('Vex wins 1');
  });

  it('says what would surprise: chips that went back, blinds that go up', () => {
    const over = { winners: [{ name: 'Vex', amountWon: 1 }], returned: { name: 'Paul', amount: 9_000 } };
    // Everybody folded: a small bet that comes back is no news, but a pot that looked big and paid 1 is.
    expect(view({ ...over, winners: [{ name: 'Vex', amountWon: 10_000 }] })?.notes).toEqual([]);
    expect(view(over)?.notes).toEqual(['Your last 9,000 came back, uncalled']);
    expect(view({ ...over, showdown: shown })?.notes).toEqual(['Your last 9,000 came back, uncalled']);
    const eighth = gameWith({ handNumber: 8, handHistory: [record({ handNumber: 8, winners: over.winners })] });
    expect(resultView(eighth)?.notes).toEqual(['Blinds go up to 100 / 200']);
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

  it('names the hand that won the night, when it was shown', () => {
    expect(winningHand({ handHistory: [record({ showdown: shown })] }, 'Paul')).toBe("Your last hand: Pair, K's (K♠ K♦).");
    expect(winningHand({ handHistory: [record({})] }, 'Paul')).toBeNull();
  });

  it('counts places from the last one standing', () => {
    expect(['Mara', 'Vex', 'Paul', 'Zed'].map((n) => finalPlace(game, n))).toEqual([1, 2, 3, 3]);
    expect(finalPlace(gameWith({}), 'Paul')).toBeNull();
    expect([1, 2, 3, 4, 11, 21].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '21st']);
  });

  it('knows who did it', () => {
    expect(sentHomeBy(game, 'Paul')).toBe('Mara');
    expect(sentHomeBy(game, 'Mara')).toBeNull();
  });

  it('puts both hands into the goodbye', () => {
    const out = (over: Partial<HandRecord>) => {
      const g = gameWith({ handHistory: [record({ winners: [{ name: 'Vex', amountWon: 9_000 }], ...over })] });
      return lastStand({ ...g, seats: g.seats.map((s) => (s.name === 'Paul' ? { ...s, eliminatedInHand: 4 } : s)) }, 'Paul');
    };
    expect(out({ showdown: shown })).toBe("Vex sent you home: Pair, A's against your Pair, K's (K\u2660 K\u2666).");
    expect(out({})).toBe('Vex sent you home.');
  });
});

describe('runOut', () => {
  const hand = (board: number, complete = true, folded = 0) => ({
    board: Array(board).fill('2c'), complete,
    players: [0, 1, 2].map((i) => ({ name: `P${i}`, holeCards: null, startingStack: 1, streetCommitted: 0, totalCommitted: 0, allIn: false, folded: i < folded })),
  });

  it('shows the cards still to come street by street, after a look at the hands', () => {
    expect(runOut(0, hand(5))).toEqual([0, 3, 4, 5]);
    expect(runOut(3, hand(5))).toEqual([3, 4, 5]);
    expect(runOut(4, hand(5))).toEqual([4, 5]);
  });

  it('does nothing when no card comes or nobody has to show', () => {
    expect(runOut(5, hand(5))).toEqual([]);
    expect(runOut(3, hand(4, false))).toEqual([]);
    expect(runOut(3, hand(3, true, 2))).toEqual([]);
  });
});

describe('the chips in front of a player', () => {
  it('go down with every bet, and the seat has the truth again when the hand is paid out', () => {
    const hand = { players: [{ name: 'Paul', startingStack: 10000, totalCommitted: 1800 }] } as never;
    expect(chipsOf(gameWith({ status: 'BETTING', hand }), 'Paul')).toBe(8200);
    expect(chipsOf(gameWith({ status: 'HAND_RESULTS', hand }), 'Paul')).toBe(10000);
  });
});
