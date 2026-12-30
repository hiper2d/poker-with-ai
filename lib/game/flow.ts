/**
 * Pure tournament-flow helpers used by the game pump — no IO, fully testable.
 */
import { GAME_CONFIG } from '@/config/game';
import type { Seat } from '@/models/game';

/** Blind level for a 1-based hand number, capped at the last scheduled level. */
export function blindLevelForHand(handNumber: number): number {
  return Math.min(
    Math.floor((handNumber - 1) / GAME_CONFIG.handsPerBlindLevel),
    GAME_CONFIG.blindLevels.length - 1,
  );
}

/** Seat indexes. The button and the small blind can lie at an empty seat. */
export interface Positions {
  button: number;
  small: number;
  big: number;
}

/**
 * The dead button rule: the big blind always moves to the next player, so nobody skips it or pays it
 * twice. The small blind is where the big one was and the button where the small one was, also when
 * that player has gone: then nobody posts the small blind, or the button lies at an empty seat.
 * With two left the button posts the small blind. `last` is null for the first hand (and for
 * tables from before 2026-12-30): then they follow from the button.
 */
export function nextPositions(seats: Seat[], buttonSeat: number, last: Pick<Positions, 'small' | 'big'> | null): Positions {
  const active = seats.filter((s) => s.status === 'active').length;
  if (!last) {
    const button = nextActiveSeat(seats, buttonSeat);
    const small = active === 2 ? button : nextActiveSeat(seats, button);
    return { button, small, big: nextActiveSeat(seats, small) };
  }
  const big = nextActiveSeat(seats, last.big);
  if (active > 2) return { button: last.small, small: last.big, big };
  const other = nextActiveSeat(seats, big);
  return { button: other, small: other, big };
}

/** Next active seat clockwise. */
export function nextActiveSeat(seats: Seat[], buttonSeat: number): number {
  const sorted = [...seats].sort((a, b) => a.seatIndex - b.seatIndex);
  const start = sorted.findIndex((s) => s.seatIndex === buttonSeat);
  for (let i = 1; i <= sorted.length; i++) {
    const seat = sorted[(start + i) % sorted.length];
    if (seat.status === 'active') return seat.seatIndex;
  }
  return buttonSeat;
}
