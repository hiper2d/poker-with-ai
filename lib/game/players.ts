/**
 * Who sits where, and what one person may see of a table. Pure (docs/plan-multiplayer.md).
 *
 * The stored game holds everything: the deck, all hole cards, the players' emails. Every way to a
 * browser ends in `viewGame`. In a view, the seat with `isHuman` and `humanPlayerName` are the
 * viewer's own, so the page doesn't have to know how many people sit at the table.
 */
import { billFor } from '@/lib/game/bill';
import { seenLooks } from '@/lib/game/signs';
import { ownClaims } from '@/lib/game/word';
import { withoutExpiry } from '@/lib/game/ttl';
import type { Game, Seat } from '@/models/game';

/** The account behind a seat, null for a bot. A table from before several could play belongs to its host. */
export const playerOf = (game: Pick<Game, 'createdBy'>, seat: Seat): string | null =>
  seat.isHuman ? (seat.player ?? game.createdBy) : null;

export const seatOf = (game: Pick<Game, 'createdBy' | 'seats'>, email: string): Seat | null =>
  game.seats.find((s) => playerOf(game, s) === email) ?? null;

export const isHost = (game: Pick<Game, 'createdBy'>, email: string): boolean => game.createdBy === email;

/** May this account see the table at all? */
export const belongsTo = (game: Pick<Game, 'createdBy' | 'seats'>, email: string): boolean => isHost(game, email) || !!seatOf(game, email);

/**
 * The table as one person sees it: no deck, no notes of the bots (they hold reads on people), no
 * emails, and only their own cards. Once the betting is over and two or more are left, those hands
 * are face up, as at a real table, while the rest of the board comes. Whoever folded stays hidden.
 */
export function viewGame(game: Game, email: string): Game {
  if (!belongsTo(game, email)) throw new Error('Not your table');
  const host = isHost(game, email);
  const mine = seatOf(game, email);
  const live = game.hand?.players.filter((p) => !p.folded) ?? [];
  const open = new Set([...(game.hand?.complete && live.length > 1 ? live.map((p) => p.name) : []), ...(mine ? [mine.name] : [])]);
  // What broke and what it cost is the host's business. That the table stopped is everybody's.
  const error = (e: Game['gameError']) => (e && !host ? { ...e, details: '', model: undefined } : e);
  return {
    ...withoutExpiry(game),
    leases: undefined,
    guests: undefined,
    noMoney: undefined,
    driver: undefined,
    drives: (!host && game.driver === email) || undefined,
    paidBy: undefined,
    bill: billFor(game, email),
    invite: host ? game.invite : undefined,
    reputation: host ? game.reputation : undefined,
    rival: host ? game.rival : undefined,
    signs: undefined,
    looks: mine ? seenLooks(game, mine.name) : undefined,
    claims: ownClaims(game.claims, mine?.name),
    createdBy: host ? email : '',
    humanPlayerName: mine?.name ?? '',
    seats: game.seats.map(({ player: _player, ...seat }) => ({
      ...seat,
      isHuman: seat.name === mine?.name,
      ...(seat.isHuman && seat.name !== mine?.name ? { isGuest: true } : {}),
    })),
    bots: game.bots.map((b) => ({ ...b, summaries: [], lastNight: undefined, ...(host ? {} : { tokenUsage: undefined }) })),
    gameError: error(game.gameError),
    chatError: error(game.chatError),
    ...(host ? {} : { totalGameCost: undefined, totalImagesCost: undefined, gameMasterTokenUsage: undefined, gameRetry: undefined, chatRetry: undefined }),
    hand: game.hand && {
      ...game.hand,
      deck: [],
      players: game.hand.players.map((p) => ({ ...p, holeCards: open.has(p.name) ? p.holeCards : null })),
    },
  };
}
