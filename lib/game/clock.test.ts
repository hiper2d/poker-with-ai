import { describe, expect, it } from 'vitest';
import { startHand } from '@/lib/engine';
import type { Seat } from '@/models/game';
import { AWAY_MS, clockMove, TURN_MS, turnEnds, withAway } from './clock';
import { gameWith } from './test-fixtures';

const seats = (people: number, away = false): Seat[] =>
  ['Paul', 'Rita', 'Vex'].map((name, i) => ({ seatIndex: i, name, isHuman: i < people, stack: 1_000, status: 'active' as const, ...(away && i === 0 ? { away: true } : {}) }));
/** Paul, on the button, acts first. */
const table = (people: number, away = false) =>
  gameWith({ status: 'BETTING', seats: seats(people, away), hand: startHand(seats(people), 0, 1, 50, 100), movedAt: 1_000 });

describe('the clock', () => {
  it('runs only while somebody else is waiting', () => {
    expect(turnEnds(table(1))).toBeNull();
    expect(turnEnds(table(2))).toBe(1_000 + TURN_MS);
    expect(turnEnds({ ...table(2), status: 'HAND_RESULTS' })).toBeNull();
  });

  it('is short for somebody who is away', () => {
    expect(turnEnds(table(2, true))).toBe(1_000 + AWAY_MS);
  });

  it('never runs for a bot', () => {
    const game = table(2);
    game.hand!.toAct = 'Vex';
    expect(turnEnds(game)).toBeNull();
  });

  it('gives a bet up, and checks when that is free', () => {
    const game = table(2);
    expect(clockMove(game, 1_000 + TURN_MS - 1)).toBeNull();
    expect(clockMove(game, 1_000 + TURN_MS)).toEqual({ player: 'Paul', type: 'fold' });
    game.hand!.players.find((p) => p.name === 'Paul')!.streetCommitted = game.hand!.currentBet;
    expect(clockMove(game, 1_000 + TURN_MS)).toEqual({ player: 'Paul', type: 'check' });
  });

  it('marks who is away, and who is back', () => {
    const gone = withAway(seats(2), 'Rita', true);
    expect(gone.map((s) => !!s.away)).toEqual([false, true, false]);
    expect(withAway(gone, 'Rita', false).some((s) => s.away)).toBe(false);
  });
});
