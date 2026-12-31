import { describe, expect, it } from 'vitest';
import type { HandRecord } from '@/models/game';
import { nightOf } from './night';
import { gameWith } from './test-fixtures';

const record = (handNumber: number, name: string, amountWon: number, over: Partial<HandRecord> = {}): HandRecord => ({
  handNumber, winners: [{ name, amountWon, hand: "Pair, A's" }], potSize: amountWon, board: [], keyActions: '', eliminated: [], showdown: [], ...over,
});

describe('nightOf', () => {
  it('has nothing to say about an empty night', () => {
    expect(nightOf(gameWith({}))).toEqual([]);
  });

  it('names your biggest pot, and the biggest one when it was somebody else\'s', () => {
    const handHistory = [record(1, 'Paul', 900), record(2, 'Paul', 2_000, { showdown: undefined }), record(3, 'Vex', 5_000)];
    expect(nightOf(gameWith({ status: 'GAME_OVER', handHistory }))).toEqual([
      { label: 'Your biggest pot', text: '2,000, and nobody called' },
      { label: 'Biggest pot of the night', text: "Vex: 5,000 with Pair, A's" },
    ]);
    expect(nightOf(gameWith({ handHistory: handHistory.slice(0, 2) })).map((l) => l.label)).toEqual(['Biggest pot so far']);
  });

  it('knows whom you sent home and who will remember you', () => {
    const game = gameWith({
      handHistory: [record(4, 'Paul', 900)],
      relations: {
        Vex: { Paul: { relation: 'hates', since: 2, reason: 'Paul laughed.' } },
        Mara: { Paul: { relation: 'likes', since: 0 }, Vex: { relation: 'hates', since: 1 } },
      },
    });
    game.seats[2].eliminatedInHand = 4;
    expect(nightOf(game).slice(1)).toEqual([
      { label: 'You sent home', text: 'Mara' },
      { label: 'Won\'t forget you', relation: 'hates', text: 'Vex hates you. Paul laughed.' },
      { label: 'On your side', relation: 'likes', text: 'Mara likes you.' },
    ]);
  });
});
