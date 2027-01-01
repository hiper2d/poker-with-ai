import { describe, expect, it } from 'vitest';
import { buildBotSystemPrompt } from '@/lib/ai/prompts/bot-prompts';
import { viewGame } from '@/lib/game/players';
import { heardOf, nameFor, newName, nextName, nightEntry, recordLine, reputationOf, withNight, type NightEntry, type PlayerRecord } from '@/lib/game/record';
import { gameWith } from '@/lib/game/test-fixtures';
import type { HandRecord, Seat } from '@/models/game';

const seat = (seatIndex: number, name: string, over: Partial<Seat> = {}): Seat => ({ seatIndex, name, isHuman: false, stack: 10_000, status: 'active', ...over });
const out = (hand: number): Partial<Seat> => ({ stack: 0, status: 'eliminated', eliminatedInHand: hand });
const won = (handNumber: number, name: string): HandRecord => ({ handNumber, winners: [{ name, amountWon: 900 }], potSize: 900, board: [], keyActions: '', eliminated: [] });
const entry = (over: Partial<NightEntry> = {}): NightEntry => ({ id: 'a', theme: 't', place: 2, seats: 4, sentHome: [], dares: 0, at: 1, ...over });
const record = (over: Partial<PlayerRecord> = {}): PlayerRecord => ({ nights: 3, won: 1, sentHome: 4, dares: 5, recent: [entry()], ...over });

describe('nightEntry', () => {
  const host = seat(0, 'Paul', { isHuman: true, player: 'u' });
  const guest = seat(1, 'Rita', { isHuman: true, player: 'r' });

  it('is null while the player still plays, and there as soon as they are out', () => {
    const seats = [host, { ...guest, ...out(4) }, seat(2, 'Mara'), seat(3, 'Vex', out(2))];
    const game = gameWith({ seats, handHistory: [won(2, 'Rita'), won(4, 'Paul')] });
    expect(nightEntry(game, [], 'u', 5)).toBeNull();
    expect(nightEntry(game, [], 'r', 5)).toMatchObject({ id: 'g', place: 3, seats: 4, sentHome: ['Vex'], at: 5 });
  });

  it('counts the winner as first', () => {
    const game = gameWith({ seats: [host, seat(2, 'Mara', out(4))], handHistory: [won(4, 'Paul')] });
    expect(nightEntry(game, [], 'u', 5)).toMatchObject({ place: 1, sentHome: ['Mara'] });
  });
});

describe('withNight', () => {
  it('adds up, and the same night counts once', () => {
    const one = withNight(undefined, entry({ place: 1, sentHome: ['Mara', 'Vex'], dares: 2 }));
    expect(one).toMatchObject({ nights: 1, won: 1, sentHome: 2, dares: 2 });
    expect(withNight(one, entry({ place: 1, dares: 3 }))).toBe(one);
    expect(recordLine(one)).toBe('1 night, 1 won, 2 rivals sent home, 2 dares');
    expect(recordLine(withNight(undefined, entry()))).toBe('1 night');
  });

  it('keeps the last ten nights and all the sums', () => {
    let all: PlayerRecord | undefined;
    for (let i = 0; i < 12; i++) all = withNight(all, entry({ id: `n${i}` }));
    expect(all!.nights).toBe(12);
    expect(all!.recent.map((n) => n.id).slice(0, 2)).toEqual(['n11', 'n10']);
    expect(all!.recent).toHaveLength(10);
  });
});

describe('shown bluffs', () => {
  it('are counted, and the next table has heard of them', () => {
    const shown = { ...won(2, 'Paul'), shown: { name: 'Paul', cards: ['7c', '2d'], bluff: true } };
    const theirs = { ...won(3, 'Mara'), shown: { name: 'Mara', cards: ['7c', '2d'], bluff: true } };
    const seats = [seat(0, 'Paul', { isHuman: true, player: 'u', ...out(4) }), seat(2, 'Mara'), seat(3, 'Vex')];
    const night = nightEntry(gameWith({ seats, handHistory: [shown, theirs, won(4, 'Mara')] }), [], 'u', 5)!;
    expect(night.bluffs).toBe(1);
    // A record from before has no count yet.
    const all = withNight(record({ bluffs: undefined }), { ...night, id: 'b' });
    expect(all.bluffs).toBe(1);
    expect(reputationOf(all, 'Paul')).toContain('Paul has shown off 1 bluff that somebody folded to.');
    expect(reputationOf(record(), 'Paul')).not.toContain('bluff');
    expect(recordLine(all)).toContain('1 bluff shown');
  });
});

describe('the biggest pot', () => {
  it('is the best of all nights, with the table it was won at', () => {
    const big = { ...won(2, 'Paul'), winners: [{ name: 'Paul', amountWon: 4_000, hand: 'Flush, K High' }], showdown: [] };
    const quiet = { ...won(3, 'Paul'), winners: [{ name: 'Paul', amountWon: 5_000, hand: 'Flush, K High' }] };
    const seats = [seat(0, 'Paul', { isHuman: true, player: 'u', ...out(4) }), seat(2, 'Mara'), seat(3, 'Vex')];
    const night = (handHistory: HandRecord[], id: string) => ({ ...nightEntry(gameWith({ seats, handHistory }), [], 'u', 5)!, id });
    expect(night([won(4, 'Mara')], 'a')).not.toHaveProperty('best');
    const one = withNight(undefined, night([big, won(4, 'Mara')], 'a'));
    expect(one.best).toEqual({ won: 4_000, hand: 'Flush, K High', theme: 't' });
    // A bet nobody called shows no hand.
    expect(withNight(one, night([quiet, won(4, 'Mara')], 'b')).best).toEqual({ won: 5_000, theme: 't' });
    expect(withNight(one, night([won(3, 'Paul'), won(4, 'Mara')], 'c')).best).toBe(one.best);
    expect(withNight(record(), night([won(4, 'Mara')], 'd'))).not.toHaveProperty('best');
  });
});

describe('names', () => {
  it('come from dares', () => {
    expect([0, 1, 2, 6, 15, 30, 99].map(nameFor)).toEqual(['a stranger', 'a stranger', 'a familiar face', 'a regular', 'trouble', 'a legend', 'a legend']);
    expect(nextName(4)).toEqual({ name: 'a regular', missing: 2 });
    expect(nextName(30)).toBeNull();
  });

  it('are news only on the night that earned them', () => {
    const r = record({ dares: 7, recent: [entry({ id: 'b', dares: 2 }), entry({ id: 'a', dares: 3 })] });
    expect(newName(r, 'b')).toBe('a regular');
    expect(newName(r, 'a')).toBeNull();
    expect(newName({ ...r, dares: 9 }, 'b')).toBeNull();
  });
});

describe('reputationOf', () => {
  it('is in the opening once there is a name', () => {
    expect(heardOf(record({ dares: 1 }), 'Paul')).toBeUndefined();
    expect(heardOf(record(), 'Paul')).toBe('Word gets around: people call Paul a familiar face.');
  });

  it('says nothing about somebody new', () => {
    expect(reputationOf(undefined, 'Paul')).toBeUndefined();
    expect(buildBotSystemPrompt(gameWith({}), gameWith({}).bots[0])).not.toContain('What you have heard');
  });

  it('tells the numbers and never the theme of another night', () => {
    const text = reputationOf(record({ recent: [entry({ theme: 'SECRET', place: 4 })] }), 'Paul')!;
    expect(text).toBe('Paul has played 3 nights at tables like this one and won 1. Paul has sent 4 players home. Last time Paul was the first to go. People call Paul a familiar face.');
    const game = gameWith({ reputation: text });
    expect(buildBotSystemPrompt(game, game.bots[0])).toContain(text);
  });

  it('is not in a guest\'s view', () => {
    const game = gameWith({ reputation: 'x', seats: [seat(0, 'Paul', { isHuman: true, player: 'u' }), seat(1, 'Rita', { isHuman: true, player: 'r' })] });
    expect(viewGame(game, 'r').reputation).toBeUndefined();
  });
});
