import { describe, expect, it } from 'vitest';
import type { HandState, PlayerHandState } from '@/lib/engine/types';
import { sanitizeGame } from './sanitize';
import { gameWith } from './test-fixtures';

const seen = (complete: boolean, ...folded: string[]) => {
  const players = ['Paul', 'Vex', 'Mara'].map(
    (name): PlayerHandState => ({
      name, holeCards: ['As', 'Kd'], startingStack: 1, streetCommitted: 0, totalCommitted: 0, folded: folded.includes(name), allIn: true,
    }),
  );
  const { hand } = sanitizeGame(gameWith({ status: 'BETTING', hand: { players, complete, deck: ['2c'], board: [] } as unknown as HandState }));
  expect(hand!.deck).toEqual([]);
  return hand!.players.filter((p) => p.holeCards).map((p) => p.name);
};

describe('whose cards reach the browser', () => {
  it('only your own while there is betting', () => {
    expect(seen(false)).toEqual(['Paul']);
    expect(seen(false, 'Paul')).toEqual(['Paul']);
  });

  it('those at a showdown, never those who folded', () => {
    expect(seen(true)).toEqual(['Paul', 'Vex', 'Mara']);
    expect(seen(true, 'Mara')).toEqual(['Paul', 'Vex']);
  });

  it('nobody else shows when everybody folded to the winner', () => {
    expect(seen(true, 'Paul', 'Mara')).toEqual(['Paul']);
  });
});
