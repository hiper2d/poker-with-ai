/**
 * The clock for a person who doesn't act while other people wait (docs/plan-multiplayer.md). Pure.
 * Alone with the bots nobody is hurried.
 */
import { legalActions } from '@/lib/engine';
import type { Game } from '@/models/game';

export const TURN_MS = 60_000;
/** Somebody who let the clock run out once is away: short waits until they do something again. */
export const AWAY_MS = 8_000;

type Table = Pick<Game, 'status' | 'hand' | 'seats' | 'movedAt'>;

/** When the person whose turn it is gets passed over, in ms since 1970. Null when no clock runs. Works on a view, too. */
export function turnEnds(game: Table): number | null {
  const { hand } = game;
  if (game.status !== 'BETTING' || !hand || hand.complete || !game.movedAt) return null;
  const people = game.seats.filter((s) => s.isHuman || s.isGuest);
  const seat = people.find((s) => s.name === hand.toAct);
  if (!seat || people.length < 2) return null;
  return game.movedAt + (seat.away ? AWAY_MS : TURN_MS);
}

/** What the clock plays for them: a check costs nothing, a bet is given up. Null while there is time. */
export function clockMove(game: Table, now: number): { player: string; type: 'check' | 'fold' } | null {
  const ends = turnEnds(game);
  if (ends === null || now < ends) return null;
  return { player: game.hand!.toAct!, type: legalActions(game.hand!).actions.includes('check') ? 'check' : 'fold' };
}

export const withAway = (seats: Game['seats'], name: string, away: boolean): Game['seats'] =>
  seats.map((s) => (s.name === name && !!s.away !== away ? { ...s, away: away || undefined } : s));
