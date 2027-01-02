/**
 * The score between people who play more than one night together: how many nights each of them has won. A rematch
 * carries it on (lib/game/rematch.ts), so there is something to even out. Pure.
 */
import type { Game } from '@/models/game';

type Played = Pick<Game, 'status' | 'seats' | 'night' | 'nightsWon'>;

/** With tonight, once it is over. */
export function nightsWon(game: Played): Record<string, number> {
  const winner = game.status === 'GAME_OVER' ? game.seats.find((s) => s.status === 'active')?.name : undefined;
  return { ...game.nightsWon, ...(winner ? { [winner]: (game.nightsWon?.[winner] ?? 0) + 1 } : {}) };
}

/**
 * "Nights won: Mara 2, you 1." Everybody at the table who has won one, and always the reader. Null before the first night is over,
 * and for a series that is older than the count: a score with nights missing would be wrong.
 */
export function seriesLine(game: Played, you?: string): string | null {
  const won = nightsWon(game);
  const nights = Object.values(won).reduce((sum, n) => sum + n, 0);
  const played = (game.night ?? 1) - (game.status === 'GAME_OVER' ? 0 : 1);
  if (!played || nights !== played) return null;
  const score = game.seats
    .map((s) => ({ name: s.name === you ? 'you' : s.name, won: won[s.name] ?? 0 }))
    .filter((s) => s.won || s.name === 'you')
    .sort((a, b) => b.won - a.won);
  return score.length ? `Nights won: ${score.map((s) => `${s.name} ${s.won}`).join(', ')}.` : null;
}
