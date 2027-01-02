import { describe, expect, it } from 'vitest';
import type { Game } from '@/models/game';
import { bondOf, bondsOf, bondText } from './bond';
import type { Relation } from './relations';
import { gameWith } from './test-fixtures';

const BOARD = ['Kd', '9s', '3h', 'Jc', '2c'];
const table = (relation: Relation) => gameWith({ relations: { Vex: { Paul: { relation, since: 1 } } } } as Partial<Game>);
const move = (player: string, type: string, street: string) => ({ player, type, street, ...(type === 'bet' ? { amount: 400 } : {}) });
const QUIET = [move('Vex', 'check', 'flop'), move('Paul', 'bet', 'turn'), move('Vex', 'call', 'turn')];
const find = (relation: Relation, cards: string[], log = QUIET, put = 900, board = BOARD) =>
  bondOf(table(relation), { players: [{ name: 'Paul', totalCommitted: put }, { name: 'Vex', totalCommitted: put }], board, bigBlind: 100, actionLog: log } as never,
    { showdown: [{ name: 'Paul', cards: ['Kc', '4d'], hand: "Pair, K's" }, { name: 'Vex', cards, hand: 'x' }] } as never);

describe('bondOf', () => {
  it('sees a friend who never bet two pair, and an enemy who paid with nothing', () => {
    expect(find('likes', ['9c', '3c'])).toEqual({ name: 'Vex', toward: 'Paul', relation: 'likes', did: 'called', put: 900 });
    expect(find('close friend', ['9c', '3c'], [move('Vex', 'check', 'flop')])?.did).toBe('checked');
    expect(find('hates', ['7c', '4s'])?.did).toBe('paid');
  });
  it('says nothing about the usual things', () => {
    expect(find('neutral', ['9c', '3c'])).toBeUndefined();
    expect(find('likes', ['9h', '4s'])).toBeUndefined(); // a middle pair is a good reason to be quiet
    expect(find('likes', ['9c', '3c'], [...QUIET, move('Vex', 'bet', 'river')])).toBeUndefined();
    expect(find('likes', ['7c', '4s'], QUIET, 900, ['Kd', 'Ks', '9h', '9c', '2c'])).toBeUndefined(); // the board's two pair
    expect(find('likes', ['9c', '3c'], [])).toBeUndefined(); // all in before the flop: there was nothing to bet
    expect(find('hates', ['Kh', '4s'])).toBeUndefined();
    expect(find('hates', ['7c', '4s'], QUIET, 100)).toBeUndefined();
    expect(find('hates', ['7c', '4s'], [move('Vex', 'bet', 'turn'), move('Paul', 'call', 'turn')])).toBeUndefined();
  });
});

it('bondText', () => {
  const showdown = [{ name: 'Vex', cards: ['9c', '3c'], hand: "Two Pair, 9's & 3's" }];
  const bond = find('likes', ['9c', '3c'])!;
  expect(bondText({ bond, showdown }, 'Paul')).toBe("Vex likes you and only called with Two Pair, 9's & 3's.");
  expect(bondText({ bond: { ...bond, relation: 'hates', did: 'paid' }, showdown: [{ ...showdown[0], hand: 'K High' }] }, 'Rita')).toBe('Vex hates Paul and paid 900 to see it, with K High.');
  expect(bondText({ showdown }, 'Paul')).toBeNull();
});

it('bondsOf', () => {
  const friend = find('likes', ['9c', '3c'])!;
  const hands = [friend, friend, find('hates', ['7c', '4s'])!].map((bond) => ({ bond })) as never;
  expect(bondsOf(hands, 'Paul')).toBe('Vex held a good hand and never bet it against you, twice. Vex paid 900 to see your cards, with next to nothing.');
  // Once: the hand is named, or it seems to contradict "Vex sent you home".
  expect(bondsOf([{ handNumber: 11, bond: friend }] as never, 'Paul')).toBe('In hand #11 Vex held a good hand and never bet it against you.');
  expect(bondsOf(hands, 'Rita')).toBeNull();
});
