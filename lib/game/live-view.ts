/**
 * What a page does with a view that arrives by itself (lib/watch-table.ts). Pure.
 *
 * A view holds the table as one player sees it and the newest messages only: the whole log of a
 * tournament would be sent again with every move.
 */
import { messageCounterOf } from '@/lib/game/message-log';
import type { Game, GameMessage } from '@/models/game';

/** `poker_views/{gameId}__{uid}`. JSON, because a game has optional fields everywhere. */
export interface StoredView {
  uid: string;
  gameId: string;
  game: string;
  messages: string;
  /** Changes when the game or the messages do. */
  mark: string;
}

/** How many messages a view carries. More than a step ever writes, so a gap is rare. */
export const TAIL = 15;

export const viewId = (gameId: string, uid: string): string => `${gameId}__${uid}`;

/** A line the player has just sent, shown before the server has it. It has no number yet. */
const isEcho = (m: GameMessage): boolean => messageCounterOf(m) === 0;
const newest = (messages: GameMessage[]): number => messageCounterOf(messages.findLast((m) => !isEcho(m)) ?? { id: '' } as GameMessage);

/** The page's messages with the new ones behind them. Null when some in between are missing and have to be fetched. */
export function withTail(known: GameMessage[], tail: GameMessage[]): GameMessage[] | null {
  if (!tail.length) return known;
  const last = newest(known);
  if (messageCounterOf(tail[0]) > last + 1) return null;
  const fresh = tail.filter((m) => messageCounterOf(m) > last);
  // An echo stays last until its own line arrives.
  const waiting = known.filter((m) => isEcho(m) && !fresh.some((f) => f.authorName === m.authorName && f.msg === m.msg));
  return [...known.filter((m) => !isEcho(m)), ...fresh, ...waiting];
}

/** Two answers can cross. Of the log on the page and one that arrives, the one that goes further. */
export const laterLog = (known: GameMessage[], arrived: GameMessage[]): GameMessage[] =>
  newest(arrived) < newest(known) ? known.filter((m) => !isEcho(m)) : arrived;

/** What may be read while the rest of the board still runs out: the new lines up to the cards and the result they decide. */
export function beforeRunOut(known: GameMessage[], log: GameMessage[]): GameMessage[] {
  const last = newest(known);
  const secret = log.findIndex((m) => messageCounterOf(m) > last && (m.messageType === 'BOARD' || m.messageType === 'HAND_RESULT'));
  return secret < 0 ? log : log.slice(0, secret);
}

/** A view can arrive after the page has moved on by its own steps. It must not put an old hand back on the table. */
export const isBehind = (view: Pick<Game, 'movedAt' | 'messageCounter'>, page: { game: Pick<Game, 'movedAt'>; messages: GameMessage[] }): boolean =>
  (view.movedAt ?? 0) < (page.game.movedAt ?? 0) || view.messageCounter < newest(page.messages);
