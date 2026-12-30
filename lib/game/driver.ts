/**
 * Whose page runs the bots (docs/plan-multiplayer.md). Pure.
 *
 * It is the host's. When a step is due and nobody has made it for a while, the host is gone, and the page of
 * a guest takes over. The host has the table back with the first step their page makes again. Two pages that
 * run the same table do no harm: leases and the check in saveGame see to that.
 */
import { isHost, seatOf } from '@/lib/game/players';
import type { Game } from '@/models/game';

/** A bot's turn or a payout that nobody has started. */
export const STEP_MS = 30_000;
/** A result that waits for the button. People talk about a hand, so there is more time. */
export const DEAL_MS = 60_000;

type Table = Pick<Game, 'status' | 'hand' | 'seats' | 'movedAt' | 'createdAt' | 'gameError'>;

/** When a guest may take over, in ms since 1970. Null when nobody is waited for but a player. Works on a view, too. */
export function overdueAt(game: Table): number | null {
  if (game.status === 'GAME_OVER' || game.gameError) return null;
  const since = game.movedAt ?? game.createdAt;
  if (game.status === 'HAND_RESULTS') return since + (game.seats.filter((s) => s.status === 'active').length > 1 ? DEAL_MS : STEP_MS);
  const { hand } = game;
  const person = hand && !hand.complete && game.seats.some((s) => s.name === hand.toAct && (s.isHuman || s.isGuest));
  return person ? null : since + STEP_MS;
}

/** May this guest take over now? Not while a model is being asked: then somebody's page is at work. */
export function canTakeOver(game: Game, email: string, now: number): boolean {
  const due = overdueAt(game);
  if (due === null || now < due || isHost(game, email) || !seatOf(game, email) || game.driver === email) return false;
  return !Object.values(game.leases ?? {}).some((l) => l && l.until > now);
}

export const mayDrive = (game: Pick<Game, 'createdBy' | 'driver'>, email: string): boolean => isHost(game, email) || game.driver === email;
