import { describe, expect, it } from 'vitest';
import { buildReplyTail } from '@/lib/ai/prompts/bot-prompts';
import { fakeAnswers } from '@/lib/local/fake-judge';
import type { Claim, Game, HandRecord } from '@/models/game';
import { nightOf } from './night';
import { rematchOf } from './rematch';
import { viewGame } from './players';
import { recordView, resultView } from './result-view';
import { readClaims, talkCase } from './talk';
import { gameWith, msg } from './test-fixtures';
import { bestLie, holdsCards, isTrue, namedRank, proofOf, proven, trustOf, withClaim, wordInstructions, wordOf, wordText } from './word';

const claim = (over: Partial<Claim> = {}): Claim => ({ hand: 4, by: 'Paul', says: 'strong', words: 'Aces.', board: 0, moves: 0, ...over });
const BOARD = ['Kd', '9s', '3h', 'Jc', '2c'];
const record = (cards: string[], hand = "Pair, 6's", over: Partial<HandRecord> = {}): HandRecord => ({
  handNumber: 4, winners: [{ name: 'Vex', amountWon: 900 }], potSize: 900, board: BOARD, keyActions: '', eliminated: [],
  showdown: [{ name: 'Paul', cards, hand }, { name: 'Vex', cards: ['Kc', 'Qd'], hand: "Pair, K's" }], ...over,
});
const lied = record(['6c', '6d'], undefined, { words: [{ name: 'Paul', says: 'strong', words: 'Aces.', kept: false }] });
const kept = record(['Ac', 'Ad'], undefined, { words: [{ name: 'Paul', says: 'strong', words: 'Aces.', kept: true }] });
const playing = (over: Partial<Game> = {}, hand: object = {}) => gameWith({
  status: 'BETTING',
  hand: { handNumber: 4, board: BOARD.slice(0, 3), complete: false, players: [{ name: 'Paul', folded: false }, { name: 'Vex', folded: false }], ...hand } as unknown as Game['hand'],
  ...over,
});

describe('what was said', () => {
  it.each([
    ['Aces.', 'A'], ['I have kings', 'K'], ['I\'ve got a pair of sixes', '6'], ['pocket tens, sorry', 'T'],
    ['I crack your aces', null], ['I don\'t have aces', null], ['You have aces?', null], ['I have it', null], ['If I had aces', null],
  ])('%s names %s', (words, rank) => expect(namedRank(words)).toBe(rank));

  it('counts only from a person who still holds cards', () => {
    expect(holdsCards(playing(), 'Paul')).toBe(true);
    expect(holdsCards(playing(), 'Vex')).toBe(false);
    expect(holdsCards(playing({}, { complete: true }), 'Paul')).toBe(false);
    expect(holdsCards(playing({}, { players: [{ name: 'Paul', folded: true }] }), 'Paul')).toBe(false);
    expect(holdsCards(playing({ status: 'HAND_RESULTS' }), 'Paul')).toBe(false);
  });

  it('is one question more in the same call, and only for people', () => {
    const talk = talkCase(playing(), [msg(1, 'HUMAN_PLAYER_MESSAGE', 'I have aces', 'Paul', 4)], [])!;
    expect(Object.keys(talk.questions)).toEqual(['style_0_0', 'relation_0_0', 'claim_0']);
    expect(readClaims(playing(), talk.claims, fakeAnswers(talk))).toEqual([claim({ words: 'I have aces', board: 3 })]);
    const unsure = { claim_0: { choice: 'strong', probabilities: { strong: 0.5 }, confidence: 0.5 } };
    expect(readClaims(playing(), talk.claims, unsure)).toEqual([]);
    expect(talkCase(playing({ seats: playing().seats.map((s) => ({ ...s, status: 'active' as const })) }), [msg(1, 'TABLE_TALK', 'I have aces', 'Vex', 4)], [])!.claims).toEqual([]);
  });

  it('the local stand-in hears a denial', () => {
    const heard = (words: string) => {
      const talk = talkCase(playing(), [msg(1, 'HUMAN_PLAYER_MESSAGE', words, 'Paul', 4)], [])!;
      return readClaims(playing(), talk.claims, fakeAnswers(talk))[0]?.says;
    };
    expect(heard("Honestly, I don't have a strong hand at all")).toBe('weak');
    expect(heard('My hand is unbeatable')).toBe('strong');
    expect(heard('Nice coat, Vex')).toBeUndefined();
    expect(heard('You have nothing, chicken')).toBeUndefined();
    expect(heard('You are finished. I have the nuts')).toBe('strong');
  });

  it('the last word of a hand counts, and old hands are dropped', () => {
    const claims = withClaim({ claims: [claim(), claim({ by: 'Rita' }), claim({ by: 'Rita', hand: 3 })] }, claim({ says: 'weak' }));
    expect(claims.map((c) => `${c.by} ${c.says}`)).toEqual(['Rita strong', 'Paul weak']);
  });

  it('a lie can be taken back only until somebody has moved on it', () => {
    const truth = claim({ says: 'weak', words: 'Only kidding, I have nothing' });
    const verdict = (claims: Claim[]) => proven(record(['7c', '5d']), claims, BOARD).words;
    expect(verdict(withClaim({ claims: [claim()] }, truth))).toMatchObject([{ says: 'weak', kept: true }]);
    expect(verdict(withClaim({ claims: [claim()] }, { ...truth, moves: 1 }))).toMatchObject([{ says: 'strong', kept: false }]);
    expect(wordInstructions(playing({ claims: withClaim({ claims: [claim()] }, { ...truth, moves: 1 }) }), 'Vex')).toContain('claims a weak hand now');
  });
});

describe('true or a lie', () => {
  it.each([
    ['named aces, had sixes', {}, ['6c', '6d'], false],
    ['named aces, had them', {}, ['Ac', 'Ad'], true],
    ['one ace and none on the board are no aces', {}, ['Ac', '7d'], false],
    ['top pair is strong', { words: 'I am strong', board: 3 }, ['Kc', '4d'], true],
    ['nothing is not', { words: 'I am strong', board: 3 }, ['7c', '4d'], false],
    ['good when it was said, and missed', { words: 'I am strong', board: 0 }, ['Ac', 'Qd'], true],
    ['got there on the river', { words: 'I am strong', board: 3 }, ['2d', '2h'], true],
    ['weak with a big hand', { says: 'weak' as const, words: 'I have nothing', board: 3 }, ['Kc', 'Ks'], false],
    ['weak, then a lucky river', { says: 'weak' as const, words: 'I have nothing', board: 3 }, ['2d', '2h'], true],
  ])('%s', (_, over, cards, truth) => expect(isTrue(claim(over), cards, BOARD)).toBe(truth));

  it('only seen cards prove anything, and only in their own hand', () => {
    expect(proven(record(['6c', '6d']), [claim()], BOARD).words).toEqual(lied.words);
    expect(proven(record([], undefined, { showdown: undefined }), [claim()], BOARD).words).toBeUndefined();
    expect(proven(record(['6c', '6d']), [claim({ hand: 3 })], BOARD).words).toBeUndefined();
    expect(proven(record([], undefined, { showdown: undefined, shown: { name: 'Paul', cards: ['6c', '5d'], hand: 'A bluff', bluff: true } }), [claim()], BOARD).words?.[0].kept).toBe(false);
  });

  it('is said once', () => {
    const game = { hand: null, handHistory: [record(['6c', '6d'])] };
    expect(proofOf(game, [claim()])?.text).toBe('Paul said "Aces" and had a pair of 6\'s. A lie, and they all saw it.');
    expect(proofOf({ hand: null, handHistory: [lied] }, [claim()])).toBeNull();
    expect(proofOf(game, [])).toBeNull();
  });
});

describe('what the table says', () => {
  it('to the player and about them', () => {
    expect(recordView(lied, 'Paul')?.word).toBe('You said "Aces" and had a pair of 6\'s. A lie, and they all saw it.');
    expect(wordText(kept, 'Rita')).toBe('Paul said "Aces", and it was true.');
    const long = { ...lied, words: [{ ...lied.words![0], words: 'You should really fold now because I have you beat' }] };
    expect(wordText(long, 'Paul')).toBe('You claimed a strong hand and had a pair of 6\'s. A lie, and they all saw it.');
    expect(wordText(record([]), 'Paul')).toBeNull();
  });

  it('explains a verdict that looks odd', () => {
    // An ace and a queen were good cards before the flop, and nothing came of them.
    const missed = record(['Ah', 'Qh'], 'A High', { words: [{ name: 'Paul', says: 'strong', words: 'I am strong', kept: true }] });
    expect(wordText(missed, 'Paul')).toBe('You said "I am strong", and it was true then.');
    const grown = record(['Kh', '2h'], "Two Pair, K's & 2's", { words: [{ name: 'Paul', says: 'weak', words: 'Nothing', kept: true }] });
    expect(wordText(grown, 'Paul')).toBe('You said "Nothing", and it was true then.');
    const shared = record(['9h', '4h'], "Two Pair, A's & 9's", { board: ['Ad', 'Ac', '9s', 'Jc', '2c'], words: [{ name: 'Paul', says: 'strong', words: 'I am strong', kept: false }] });
    expect(wordText(shared, 'Paul')).toBe('You said "I am strong" and had Two Pair, A\'s & 9\'s, most of it on the board. A lie, and they all saw it.');
  });

  it('says on the own page only that an unseen claim stayed a secret', () => {
    const unseen = { ...record([]), showdown: undefined, winners: [{ name: 'Paul', amountWon: 900 }] };
    const game = gameWith({ handHistory: [unseen], claims: [claim()] });
    expect(resultView(game)?.word).toBe('You claimed a strong hand. Nobody knows whether it was true.');
    const hand = { ...playing().hand!, actionLog: [{ player: 'Mara', type: 'fold', street: 'flop' }, { player: 'Vex', type: 'fold', street: 'flop' }] } as Game['hand'];
    expect(resultView({ ...game, hand, claims: [claim({ moves: 1 })] })?.word).toBe('You claimed a strong hand, and Vex folded. Nobody knows whether it was true.');
    expect(resultView({ ...game, claims: [] })?.word).toBeUndefined();
    expect(resultView({ ...game, handHistory: [lied] })?.word).toContain('A lie');
  });

  it('remembers the best lie of the night', () => {
    const won = { ...lied, winners: [{ name: 'Paul', amountWon: 1200 }] };
    expect(bestLie([lied, won, kept], 'Paul')?.won).toBe(1200);
    expect(bestLie([lied, kept], 'Paul')).toBeNull();
    expect(nightOf(gameWith({ handHistory: [won] })).find((l) => l.label === 'Your best lie')?.text).toBe('You said "Aces" and had a pair of 6\'s. It won you 1,200.');
  });
});

describe('what the characters make of it', () => {
  it('counts, also from earlier nights', () => {
    expect(wordOf({ handHistory: [lied, kept, kept], wordBefore: { Paul: { kept: 1, lied: 0 } } }, 'Paul')).toEqual({ kept: 3, lied: 1 });
    expect([{ kept: 0, lied: 0 }, { kept: 2, lied: 0 }, { kept: 2, lied: 1 }, { kept: 1, lied: 1 }, { kept: 1, lied: 0 }, { kept: 4, lied: 1 }].map(trustOf)).toEqual(['unknown', 'good', 'mixed', 'bad', 'mixed', 'good']);
  });

  it('is in a bot\'s turn, without the cards', () => {
    expect(wordInstructions(playing({ handHistory: [kept, kept], claims: [claim()] }), 'Vex')).toBe(
      '- Paul: claims a strong hand now. What they said about their cards was true twice. You can mostly believe them.');
    expect(wordInstructions(playing({ claims: [claim({ hand: 3 })] }), 'Vex')).toBe('');
    const game = playing({ claims: [claim()] });
    expect(buildReplyTail(game, game.bots[0], undefined, '')).toContain('## What their word is worth\n- Paul: claims a strong hand now.');
  });

  it('comes along to a rematch', () => {
    const over = gameWith({ status: 'GAME_OVER', handHistory: [lied, kept], seats: gameWith({}).seats.map((s) => (s.name === 'Vex' ? { ...s, status: 'eliminated' as const } : s)) });
    expect(rematchOf(over, 'u').wordBefore).toEqual({ Paul: { kept: 1, lied: 1 } });
    expect(rematchOf({ ...over, handHistory: [] }, 'u').wordBefore).toBeUndefined();
  });

  it('no other person gets to see how a claim was understood', () => {
    const game = playing({ claims: [claim(), claim({ by: 'Rita' })] }, { deck: [], players: [{ name: 'Paul', folded: false, holeCards: null }] });
    expect(viewGame(game, 'u').claims?.map((c) => c.by)).toEqual(['Paul']);
  });
});
