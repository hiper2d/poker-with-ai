import { describe, expect, it } from 'vitest';
import { viewGame } from '@/lib/game/players';
import { rematchOf } from '@/lib/game/rematch';
import { beforePayout } from '@/lib/game/result-view';
import { gameWith } from '@/lib/game/test-fixtures';
import type { PlayStyle } from '@/lib/game/play-style';
import type { Game, HandRecord, Look } from '@/models/game';
import { bestRead, bothAlike, canWatch, countText, firstTip, isGood, learnedLooks, lookLine, pastLooks, seenLooks, signCounts, SIGNS, TRUE_SIGN, watch } from './signs';

const NOTHING = ['7c', '2d'];
const HAND = ['Kc', 'Ks'];

/** Vex has bet on the flop, and Paul has to answer. */
function facing(cards: string[] = NOTHING, over: Partial<Game> = {}, hand: object = {}): Game {
  const player = (name: string, holeCards: string[]) => ({ name, holeCards, folded: false, startingStack: 10_000, streetCommitted: 0, totalCommitted: 100, allIn: false });
  return gameWith({
    status: 'BETTING',
    hand: {
      handNumber: 4, street: 'flop', deck: ['2c'], board: ['9s', '3h', 'Kd'], players: [player('Paul', ['Ah', 'Qs']), player('Vex', cards)],
      actionLog: [{ player: 'Vex', type: 'bet', amount: 400, street: 'flop' }],
      pots: [], toAct: 'Paul', currentBet: 400, minRaise: 400, lastAggressor: 'Vex', acted: ['Vex'], complete: false, smallBlind: 50, bigBlind: 100,
      ...hand,
    } as unknown as Game['hand'],
    ...over,
  });
}
const signs: Game['signs'] = { Vex: { weak: 'taps', good: 'leans' }, Mara: { weak: 'hums', good: 'eyes' } };
const record = (over: Partial<HandRecord> = {}): HandRecord =>
  ({ handNumber: 4, winners: [{ name: 'Vex', amountWon: 900 }], potSize: 900, board: [], keyActions: '', eliminated: [], ...over });
const look = (over: Partial<Look> = {}): Look => ({ hand: 4, by: 'Paul', bot: 'Vex', sign: 'taps', had: 'weak', street: 'flop', ...over });

describe('canWatch', () => {
  it('names the character whose bet on this street you face', () => {
    expect(canWatch(facing(), 'Paul')).toBe('Vex');
  });
  it('is not for anybody else, without a bet, or twice in a hand', () => {
    expect(canWatch(facing(), 'Vex')).toBeNull();
    expect(canWatch(facing(NOTHING, {}, { street: 'turn' }), 'Paul')).toBeNull();
    expect(canWatch(facing(NOTHING, {}, { complete: true }), 'Paul')).toBeNull();
    expect(canWatch(facing(NOTHING, { looks: [look()] }), 'Paul')).toBeNull();
    expect(canWatch(facing(NOTHING, { looks: [look({ hand: 3 }), look({ before: true }), look({ by: 'Rita' })] }), 'Paul')).toBe('Vex');
  });
  it('may be somebody else after the first look, and the same one on the next street', () => {
    expect(canWatch(facing(NOTHING, { looks: [look({ street: 'preflop' })] }), 'Paul')).toBe('Vex');
    expect(canWatch(facing(NOTHING, { looks: [look({ bot: 'Mara' })] }), 'Paul')).toBe('Vex');
  });
  it('is not for the bet of another person', () => {
    expect(canWatch(facing(NOTHING, { bots: [] }), 'Paul')).toBeNull();
  });
});

describe('isGood', () => {
  it.each([
    [['Ah', 'Kd'], [], true], [['2h', '2d'], [], true], [['Ah', '3d'], [], true], [['Kh', '3d'], [], false], [['9h', '8h'], [], false],
    [['Kh', '2d'], ['Kd', '9s', '3h'], true], [['9h', '2d'], ['Kd', '9s', '3h'], false], [['Ah', 'Ad'], ['Kd', '9s', '3h'], true],
    [['9h', '3d'], ['Kd', '9s', '3h'], true], [['3c', '3d'], ['Kd', '9s', '3h'], true], [['Ah', 'Qd'], ['Kd', '9s', '3h'], false],
    // The pair on the board is everybody's.
    [['Ah', 'Qd'], ['Kd', 'Ks', '3h'], false], [['3c', 'Qd'], ['Kd', 'Ks', '3h'], false], [['Kc', 'Qd'], ['Kd', 'Ks', '3h'], true],
  ])('%j on %j: %s', (cards, board, good) => expect(isGood(cards, board)).toBe(good));
});

describe('watch', () => {
  it('gives every character two signs of their own, once', () => {
    const first = watch(facing(), 'Paul', () => 0)!;
    const all = Object.values(first.signs).flatMap((s) => [s.weak, s.good]);
    expect(Object.keys(first.signs)).toEqual(['Vex', 'Mara']);
    expect(new Set(all).size).toBe(4);
    expect(watch(facing(HAND, { signs: first.signs }), 'Paul', () => 0)!.signs).toEqual(first.signs);
  });
  it('has enough signs for the biggest table', () => {
    const bots = ['Vex', 'B', 'C', 'D', 'E'].map((name) => ({ ...facing().bots[0], name }));
    const dealt = Object.values(watch(facing(NOTHING, { bots }), 'Paul', () => 0.999)!.signs).flatMap((s) => [s.weak, s.good]);
    expect(dealt.every((id) => id in SIGNS)).toBe(true);
    expect(new Set(dealt).size).toBe(10);
  });
  it('shows the true sign as often as the mood lets it', () => {
    const seen = (style: PlayStyle, cards: string[], roll: number) =>
      watch(facing(cards, { signs, playStyles: { Vex: { style, since: 1 } } }), 'Paul', () => roll)!.looks[0];
    expect(seen('steady', NOTHING, 0.74)).toEqual(look({ sign: 'taps' }));
    expect(seen('steady', HAND, 0.74)).toEqual(look({ sign: 'leans', had: 'good' }));
    expect(seen('steady', NOTHING, 0.76)).toEqual(look({ sign: 'leans' }));
    expect(seen('reckless', NOTHING, 0.76)).toEqual(look({ sign: 'taps' }));
    expect(Object.values(TRUE_SIGN).every((p) => p > 0.5 && p < 1)).toBe(true);
  });
});

describe('what a view holds', () => {
  const asPaul = (game: Game) => viewGame(game, 'u');
  it('never which sign is which, nor what is behind one before the cards were shown', () => {
    const view = asPaul(facing(NOTHING, { signs, looks: [look()] }));
    expect(view.signs).toBeUndefined();
    expect(view.looks).toEqual([look({ had: undefined })]);
    expect('had' in view.looks![0]).toBe(false);
    expect(asPaul(facing(NOTHING, { status: 'HAND_RESULTS', looks: [look()], handHistory: [record()] })).looks![0].had).toBeUndefined();
  });
  it('tells it after a showdown or when the character shows', () => {
    for (const shown of [{ showdown: [{ name: 'Vex', cards: NOTHING }] }, { shown: { name: 'Vex', cards: NOTHING } }]) {
      expect(asPaul(facing(NOTHING, { looks: [look()], handHistory: [record(shown)] })).looks![0].had).toBe('weak');
    }
    // Somebody else's cards say nothing about it.
    expect(asPaul(facing(NOTHING, { looks: [look()], handHistory: [record({ showdown: [{ name: 'Paul', cards: HAND }] })] })).looks![0].had).toBeUndefined();
  });
  it('holds nobody else\'s looks', () => {
    expect(seenLooks({ looks: [look({ by: 'Rita' }), look()], handHistory: [] }, 'Paul')).toHaveLength(1);
  });
  it('keeps the secret while the board still runs out on the page', () => {
    const settled = facing(NOTHING, { status: 'HAND_RESULTS', looks: [look()], handHistory: [record()] }, { complete: true });
    expect(beforePayout(settled).looks![0].had).toBeUndefined();
  });
});

describe('what the player reads', () => {
  const line = (looks: Look[], status: Game['status'] = 'BETTING') => lookLine({ looks, handNumber: 4, status, hand: facing().hand }, 'Paul');
  const now = look({ had: undefined });
  it('says what the sign meant before', () => {
    expect(line([now])).toEqual({ what: 'Vex taps the table twice', means: 'See the cards to learn what it means' });
    expect(line([look({ hand: 1 }), look({ hand: 2 }), look({ hand: 3, had: 'good' }), now])!.means).toBe('So far less than top pair, 2 of 3 times');
    expect(line([look({ hand: 1 }), now])!.means).toBe('So far less than top pair, seen once');
    expect(line([look({ hand: 1 }), look({ hand: 2, had: 'good' }), now])!.means).toBe('So far weak and good hands equally often');
    expect(line([look({ hand: 1, sign: 'leans', had: 'good' }), now])!.means).toBe('New to you. The other sign seems to mean a good hand');
    expect(line([look({ hand: 1, sign: 'leans', had: 'good' }), look({ hand: 2, had: undefined }), now])!.means).toBe('Seen in 2 hands, but never the cards. The other sign seems to mean a good hand');
    expect(line([look({ hand: 1, sign: 'leans', had: 'good' }), look({ hand: 2, sign: 'leans' }), now])!.means).toBe('New to you, and the other sign has meant both');
  });
  it('says at the end what it meant now', () => {
    expect(line([look()], 'HAND_RESULTS')).toEqual({ what: 'Vex tapped the table twice on the flop', means: 'and had less than top pair then' });
    expect(line([look({ street: 'preflop', had: 'good' })], 'HAND_RESULTS')!.means).toBe('and had a pair, an ace or two high cards then');
    expect(line([now], 'HAND_RESULTS')!.means).toBe('You never saw the cards');
    expect(line([look({ hand: 3 })])).toBeNull();
  });
  it('forgets the sign of somebody who has folded, and does not count the hand being played', () => {
    const game = facing(NOTHING, { looks: [now] });
    expect(pastLooks(game)).toEqual([]);
    expect(pastLooks({ ...game, status: 'HAND_RESULTS' })).toHaveLength(1);
    game.hand!.players[1].folded = true;
    expect(lookLine(game, 'Paul')).toBeNull();
  });
  it('tells an old sign as one', () => {
    expect(lookLine(facing(NOTHING, { looks: [look({ street: 'preflop', had: undefined })] }), 'Paul')).toEqual({
      what: 'Vex tapped the table twice before the flop', means: 'A new card has come since', old: true,
    });
    expect(lookLine(facing(NOTHING, { looks: [look({ hand: 1 }), look({ street: 'preflop', had: undefined })] }), 'Paul')!.means).toBe('Mostly weak, but a new card has come');
  });
  it('starts a new table with one thing heard, which is true and is no look', () => {
    const tip = firstTip([{ name: 'Vex' }, { name: 'Mara' }], 'Paul', () => 0);
    expect(tip.looks).toEqual([{ hand: 0, by: 'Paul', bot: 'Vex', sign: tip.signs.Vex.weak, had: 'weak', before: true, tip: true }]);
    const first = { looks: tip.looks, handNumber: 1, status: 'BETTING' as const, hand: null };
    expect(lookLine(first, 'Paul')).toEqual({ what: 'You have heard: when Vex taps the table twice,', means: 'it is mostly a weak hand' });
    expect(lookLine({ ...first, handNumber: 2 }, 'Paul')).toBeNull();
    expect(lookLine({ ...first, looks: [...tip.looks, look({ hand: 1, had: undefined })] }, 'Paul')!.means).toBe('You heard it means less than top pair');
    expect(signCounts(tip.looks, 'Vex')).toEqual([{ sign: 'taps', weak: 0, good: 0, unknown: 0, tip: true }]);
  });
  it('counts by sign and character', () => {
    expect(signCounts([look(), look({ had: undefined }), look({ sign: 'leans', had: 'good' }), look({ bot: 'Mara', sign: 'hums' })], 'Vex')).toEqual([
      { sign: 'taps', weak: 1, good: 0, unknown: 1 }, { sign: 'leans', weak: 0, good: 1, unknown: 0 },
    ]);
  });
});

it('names the sign a player knows best, and none that is a guess', () => {
  const leans = look({ sign: 'leans', had: 'good' });
  expect(bestRead([look()], ['Vex'])).toBeNull();
  expect(bestRead([look(), look(), leans, leans, leans], ['Vex'])).toEqual({ bot: 'Vex', sign: 'taps', meant: 'weak', times: 2 });
  expect(bestRead([look(), look(), look({ had: 'good' })], ['Vex'])).toBeNull();
  expect(bestRead([look({ had: undefined }), look({ had: undefined })], ['Vex'])).toBeNull();
});

it('stays true in a rematch, with what was found out and nothing that was not', () => {
  const over = facing(NOTHING, {
    status: 'GAME_OVER', signs, looks: [look(), look({ hand: 3 })], handHistory: [record({ showdown: [{ name: 'Vex', cards: NOTHING }] })],
  });
  const next = rematchOf(over, 'u');
  expect(next.signs).toEqual(signs);
  expect(next.looks).toEqual([look({ before: true })]);
  // And into a third night.
  expect(learnedLooks({ looks: next.looks, handHistory: [] }, 'Paul')).toEqual(next.looks);
});

describe('what was counted', () => {
  const count = (over: object) => ({ sign: 'taps' as const, weak: 0, good: 0, unknown: 0, ...over });
  it('tells what was heard from what was seen', () => {
    expect(countText(count({ tip: true }))).toBe('you heard it means a weak hand');
    expect(countText(count({ tip: true, weak: 1, good: 2 }))).toBe('you heard it means a weak hand, and saw a weak hand once, a good one twice');
  });
  it('notices when both signs seem to mean the same', () => {
    expect(bothAlike([count({ good: 2 }), count({ good: 2 })])).toBe(true);
    expect(bothAlike([count({ tip: true }), count({ good: 1 })])).toBe(false);
    expect(bothAlike([count({ weak: 1, good: 1 }), count({ good: 1 })])).toBe(false);
    expect(bothAlike([count({ good: 1 })])).toBe(false);
  });
});
