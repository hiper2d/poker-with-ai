/**
 * A person sits down in a character's place (docs/plan-multiplayer.md). Pure: what the join action
 * reads and writes in one transaction.
 *
 * They take over the seat and the chips, under their own name. The character is gone with its notes
 * and moods, and what the others felt about it doesn't pass to the new person.
 */
import { seatOf } from '@/lib/game/players';
import { isSettled } from '@/lib/game/result-view';
import type { Game } from '@/models/game';

export const NAME_MAX_LENGTH = 24;

/** Characters whose place is free: still in the game, not taken by a person. */
export const freePlaces = (game: Pick<Game, 'seats'>): string[] => game.seats.filter((s) => !s.isHuman && s.status === 'active').map((s) => s.name);

/** Why this person can't sit down there now, in words for them. Null when they can. */
export function joinProblem(game: Game, who: { email: string; name: string; place: string }, now: number = Date.now()): string | null {
  const name = who.name.trim();
  if (seatOf(game, who.email)) return 'You already sit at this table.';
  if (game.status === 'GAME_OVER' || !freePlaces(game).length) return 'There is no free place at this table any more.';
  if (!freePlaces(game).includes(who.place)) return `The place of ${who.place} is taken. Pick another one.`;
  if (!name) return 'You need a name at the table.';
  if (name.length > NAME_MAX_LENGTH) return `A name can have up to ${NAME_MAX_LENGTH} letters.`;
  // Names are how the game tells everybody apart, those who left included: the log still speaks of them.
  if ([...game.seats.map((s) => s.name), 'GM', 'ALL', 'Pit Boss'].some((n) => n.toLowerCase() === name.toLowerCase())) return `Somebody here is called ${name} already.`;
  if (game.hand && !isSettled(game)) return 'A hand is being played. You can sit down when it is over.';
  // Whoever it is: leases go by the characters' order, which changes when one leaves.
  if (Object.values(game.leases ?? {}).some((l) => l && l.until > now)) return 'Somebody is just saying something. Try again in a moment.';
  return null;
}

export type Joined = Pick<Game, 'seats' | 'guests' | 'bots' | 'chatQueue' | 'playStyles' | 'relations'>;

/** The fields that change. Ask `joinProblem` first. */
export function sitDown(game: Game, who: { email: string; name: string; place: string }): Joined {
  const without = <T>(record: Record<string, T> | undefined): Record<string, T> =>
    Object.fromEntries(Object.entries(record ?? {}).filter(([name]) => name !== who.place));
  return {
    seats: game.seats.map((s) => (s.name === who.place ? { ...s, name: who.name.trim(), isHuman: true, player: who.email } : s)),
    guests: [...(game.guests ?? []), who.email],
    bots: game.bots.filter((b) => b.name !== who.place),
    chatQueue: game.chatQueue.filter((e) => e.actor !== who.place),
    playStyles: without(game.playStyles),
    relations: Object.fromEntries(Object.entries(without(game.relations)).map(([bot, toward]) => [bot, without(toward)])),
  };
}
