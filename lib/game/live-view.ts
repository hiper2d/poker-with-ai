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
export const TAIL = 30;

export const viewId = (gameId: string, uid: string): string => `${gameId}__${uid}`;

const newest = (messages: GameMessage[]): number => (messages.length ? messageCounterOf(messages[messages.length - 1]) : 0);

/** The page's messages with the new ones behind them. Null when some in between are missing and have to be fetched. */
export function withTail(known: GameMessage[], tail: GameMessage[]): GameMessage[] | null {
  if (!tail.length) return known;
  const last = newest(known);
  if (messageCounterOf(tail[0]) > last + 1) return null;
  return [...known, ...tail.filter((m) => messageCounterOf(m) > last)];
}

/** A view can arrive after the page has moved on by its own steps. It must not put an old hand back on the table. */
export const isBehind = (view: Pick<Game, 'movedAt' | 'messageCounter'>, page: { game: Pick<Game, 'movedAt'>; messages: GameMessage[] }): boolean =>
  (view.movedAt ?? 0) < (page.game.movedAt ?? 0) || view.messageCounter < newest(page.messages);
