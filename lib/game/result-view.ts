/** What a finished hand and a finished game say on the table. Pure. */
import type { Game } from '@/models/game';

const chips = (n: number) => n.toLocaleString('en-US');

export interface ResultView {
  /** "Vex wins 3,400" */
  title: string;
  /** What won it: the hand, or that nobody called. */
  line: string;
  /** Who went home with it. */
  out: string[];
}

/** The last hand is paid out and lies on the table: between two hands, and when the game is over. */
export const isSettled = (game: Pick<Game, 'status'>): boolean => game.status === 'HAND_RESULTS' || game.status === 'GAME_OVER';

/** The hand that was just settled, or null while one is being played. */
export function resultView(game: Pick<Game, 'handHistory' | 'handNumber' | 'status' | 'humanPlayerName'>): ResultView | null {
  const record = game.handHistory[game.handHistory.length - 1];
  if (!isSettled(game) || !record || record.handNumber !== game.handNumber) return null;
  const winners = [...record.winners].sort((a, b) => b.amountWon - a.amountWon);
  if (!winners.length) return null;
  const who = (name: string) => (name === game.humanPlayerName ? 'You' : name);
  const [first, ...rest] = winners;
  const title = !rest.length
    ? `${who(first.name)} ${first.name === game.humanPlayerName ? 'win' : 'wins'} ${chips(first.amountWon)}`
    : winners.map((w) => `${who(w.name)} ${chips(w.amountWon)}`).join(' · ');
  return {
    title,
    line: record.showdown ? (rest.length ? 'The pot is shared' : (first.hand ?? '')) : 'Nobody called',
    out: record.eliminated.map(who),
  };
}

/** 1 is the winner. Two who go out in the same hand share the better place. Null while still playing. */
export function finalPlace(game: Pick<Game, 'seats'>, name: string): number | null {
  const seat = game.seats.find((s) => s.name === name);
  const left = game.seats.filter((s) => s.status === 'active');
  if (!seat) return null;
  if (seat.status === 'active') return left.length === 1 ? 1 : null;
  return left.length + game.seats.filter((s) => (s.eliminatedInHand ?? 0) > (seat.eliminatedInHand ?? 0)).length + 1;
}

/** Who won the most in the hand that sent this player home. */
export function sentHomeBy(game: Pick<Game, 'seats' | 'handHistory'>, name: string): string | null {
  const hand = game.seats.find((s) => s.name === name)?.eliminatedInHand;
  const winners = game.handHistory.find((h) => h.handNumber === hand)?.winners ?? [];
  return [...winners].sort((a, b) => b.amountWon - a.amountWon)[0]?.name ?? null;
}

export const ordinal = (n: number): string => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
