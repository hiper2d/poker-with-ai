import { describe, expect, it } from 'vitest';
import type { Game } from '@/models/game';
import { nightsWon, seriesLine } from './series';
import { gameWith } from './test-fixtures';

/** Vex has all the chips. */
const over = (more: Partial<Game> = {}) => {
  const game = gameWith({ status: 'GAME_OVER', ...more });
  return { ...game, seats: game.seats.map((s) => ({ ...s, status: s.name === 'Vex' ? ('active' as const) : ('eliminated' as const) })) };
};

describe('the score of a series', () => {
  it('counts tonight once it is over', () => {
    expect(nightsWon(over())).toEqual({ Vex: 1 });
    expect(nightsWon(over({ nightsWon: { Vex: 1, Mara: 1 } }))).toEqual({ Vex: 2, Mara: 1 });
    expect(nightsWon(gameWith({ nightsWon: { Mara: 1 } }))).toEqual({ Mara: 1 });
  });

  it('names whoever has won, the most first, and always the reader', () => {
    expect(seriesLine(over(), 'Paul')).toBe('Nights won: Vex 1, you 0.');
    expect(seriesLine(over({ night: 4, nightsWon: { Paul: 2, Mara: 1 } }), 'Paul')).toBe('Nights won: you 2, Vex 1, Mara 1.');
    expect(seriesLine(over())).toBe('Nights won: Vex 1.');
  });

  it('says nothing while there is no score, or only half of one', () => {
    expect(seriesLine(gameWith({}), 'Paul')).toBeNull();
    expect(seriesLine(gameWith({ night: 2, nightsWon: { Mara: 1 } }), 'Paul')).toBe('Nights won: Mara 1, you 0.');
    expect(seriesLine(over({ night: 3 }), 'Paul')).toBeNull();
  });
});
