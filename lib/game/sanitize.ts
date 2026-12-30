import { withoutExpiry } from '@/lib/game/ttl';
import type { Game } from '@/models/game';

/**
 * Client-safe copy of the game doc: no deck, no other players' hole cards, no bot
 * memory (summaries hold each bot's private reads — including reads on the human).
 * Once the betting is over and two or more are left, their cards are face up, as at a real table:
 * the client shows them while the rest of the board comes. Whoever folded stays hidden.
 * Shown-down cards reach the client through HAND_RESULT messages / handHistory instead.
 * The storage-only `expireAt` Timestamp is dropped too (lib/game/ttl.ts).
 */
export function sanitizeGame(game: Game): Game {
  const safe: Game = {
    ...withoutExpiry(game),
    leases: undefined,
    bots: game.bots.map((b) => ({ ...b, summaries: [] })),
  };
  if (!game.hand) return safe;
  const live = game.hand.players.filter((p) => !p.folded);
  const faceUp = game.hand.complete && live.length > 1 ? live.map((p) => p.name) : [];
  return {
    ...safe,
    hand: {
      ...game.hand,
      deck: [],
      players: game.hand.players.map((p) => ({
        ...p,
        holeCards: faceUp.includes(p.name) || game.seats.find((s) => s.name === p.name)?.isHuman ? p.holeCards : null,
      })),
    },
  };
}
