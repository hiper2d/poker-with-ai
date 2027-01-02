/**
 * What the events list shows. The log has a line for every check; the player gets one paragraph per
 * street, and the moments that matter (an all-in, a result, blinds that go up) stand out. Pure.
 */
import { cardText, recordView, type ResultView } from '@/lib/game/result-view';
import type { Game, GameMessage } from '@/models/game';

export type FeedItem =
  /** Talk, feelings, the story: shown as it is. */
  | { kind: 'message'; id: string; message: GameMessage }
  | { kind: 'deal'; id: string; hand: number; text: string; raised: boolean }
  | { kind: 'moves'; id: string; text: string }
  | { kind: 'allIn'; id: string; text: string }
  | { kind: 'shown'; id: string; text: string }
  | { kind: 'board'; id: string; streets: { name: string; cards: string[] }[] }
  | { kind: 'result'; id: string; result: ResultView };

/** Trace of how the table works, not something that happened in the game. What a word was worth (WORD) stands with the result. */
const HIDDEN = ['COMPACTION', 'GM_ROUTER_SELECTION', 'WORD'];
const EVENTS = ['GAME_ACTION', 'BOARD', 'HAND_RESULT', 'SHOWN', ...HIDDEN];

export const isAllIn = (m: Pick<GameMessage, 'messageType' | 'msg'>): boolean =>
  m.messageType === 'GAME_ACTION' && typeof m.msg === 'string' && (m.msg.endsWith(' and is all in.') || m.msg.includes(' offers double or nothing, '));

/** The moments worth another look than a check. */
export const isBigMoment = (m: Pick<GameMessage, 'messageType' | 'msg'>): boolean => m.messageType === 'HAND_RESULT' || m.messageType === 'SHOWN' || isAllIn(m);

/** Card codes in brackets, as the log writes shown hands, the way a player reads them. */
export const withSuits = (text: string): string =>
  text.replace(/\(([2-9TJQKA][hdcs](?: [2-9TJQKA][hdcs])*)\)/g, (_, cards: string) => `(${cards.split(' ').map(cardText).join(' ')})`);

const andList = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/**
 * Neighbours who do the same share a sentence: "Vex and Mara check. Paul bets 400." So do raises that answer
 * each other: "Vex raises to 800, Paul to 1,600, Vex to 3,200."
 */
function movesText(moves: GameMessage[]): string {
  const said: { names: string[]; text: string; did: string }[] = [];
  for (const m of moves) {
    const text = String(m.msg);
    const did = text.startsWith(`${m.authorName} `) ? text.slice(m.authorName.length + 1) : '';
    const last = said[said.length - 1];
    const raise = did.match(/^raises (to [\d,]+)\.$/);
    if (raise && last?.did === 'raises') last.text = `${last.text.slice(0, -1)}, ${m.authorName} ${raise[1]}.`;
    else if (raise) said.push({ names: [m.authorName], text, did: 'raises' });
    else if (last && ['checks.', 'folds.', 'calls.'].includes(did) && last.did === did) last.names.push(m.authorName);
    else said.push({ names: [m.authorName], text, did });
  }
  return said.map((s) => (s.names.length > 1 ? `${andList(s.names)} ${s.did.replace('s.', '.')}` : s.text)).join(' ');
}

export function eventFeed(game: Pick<Game, 'handHistory' | 'humanPlayerName'>, messages: GameMessage[], withEvents: boolean): FeedItem[] {
  const items: FeedItem[] = [];
  let moves: GameMessage[] = [];
  const flush = () => {
    if (moves.length) items.push({ kind: 'moves', id: moves[0].id ?? '', text: movesText(moves) });
    moves = [];
  };
  for (const m of messages) {
    const id = m.id ?? '';
    if (HIDDEN.includes(m.messageType)) continue;
    if (!EVENTS.includes(m.messageType)) {
      flush();
      items.push({ kind: 'message', id, message: m });
      continue;
    }
    if (!withEvents || typeof m.msg !== 'string') continue;
    const text = m.msg;
    const dealt = m.messageType === 'GAME_ACTION' && m.authorName === 'GM' ? text.match(/^Hand #\d+: (.*)$/) : null;
    if (m.messageType === 'GAME_ACTION' && !dealt && !isAllIn(m)) {
      moves.push(m);
      continue;
    }
    flush();
    if (dealt) {
      items.push({ kind: 'deal', id, hand: m.handNumber, text: dealt[1][0].toUpperCase() + dealt[1].slice(1), raised: dealt[1].includes('go up') });
    } else if (m.messageType === 'BOARD') {
      const streets = text.split('.').map((s) => s.trim().split(': ')).filter((s) => s.length === 2);
      items.push({ kind: 'board', id, streets: streets.map(([name, cards]) => ({ name, cards: cards.split(' ') })) });
    } else if (m.messageType === 'HAND_RESULT') {
      const record = game.handHistory.find((h) => h.handNumber === m.handNumber);
      const result = record && recordView(record, game.humanPlayerName);
      items.push({ kind: 'result', id, result: result ?? { title: withSuits(text), line: '', out: [], notes: [] } });
    } else if (m.messageType === 'SHOWN') items.push({ kind: 'shown', id, text: withSuits(text) });
    else items.push({ kind: 'allIn', id, text });
  }
  flush();
  return items;
}

const BANNERS = ['GAME_ACTION', 'HAND_RESULT', 'SHOWN'];

/**
 * What the line over the table is about. A mood that words changed during a hand is news, too. After a hand the result is the
 * news, and the moods it moved are read in the talk. New cards are news when you act first on them, unless a mood has just shown.
 */
export function newestBanner(messages: GameMessage[]): GameMessage | undefined {
  const at = messages.findLastIndex((m) => BANNERS.includes(m.messageType));
  const mood = messages.findLastIndex((m) => m.messageType === 'PLAY_STYLE');
  const settled = at >= 0 && messages[at].messageType !== 'GAME_ACTION';
  const board = messages.findLastIndex((m) => m.messageType === 'BOARD');
  if (board > at && at > mood && !settled) return messages[board];
  return mood > at && !settled ? messages[mood] : messages[at];
}

const DID: Record<string, string> = { check: 'checked', call: 'called', fold: 'folded' };

/** New cards, and the move that brought them: "Mara called. Turn: A♣" */
function boardLine(game: Pick<Game, 'humanPlayerName' | 'hand'>, m: GameMessage): string {
  const cards = String(m.msg).replace(/\b[2-9TJQKA][hdcs]\b/g, cardText).replace(/\.$/, '');
  if (!game.hand || game.hand.handNumber !== m.handNumber) return cards;
  const { actionLog, street } = game.hand;
  const last = actionLog.findLast((a) => a.street !== street);
  if (!last || !DID[last.type]) return cards;
  const before = actionLog.filter((a) => a.street === last.street);
  if (before.every((a) => a.type === 'check')) return `Everybody checked. ${cards}`;
  return `${last.player === game.humanPlayerName ? 'You' : last.player} ${DID[last.type]}. ${cards}`;
}

/**
 * The one line over the table. The log's own line says everything, and was cut off just where the news was. The hand's
 * number and the shown hands stand on the table anyway, and a press on the line opens the whole text.
 */
export function headline(game: Pick<Game, 'handHistory' | 'humanPlayerName' | 'hand'>, m: GameMessage): string {
  const text = String(m.msg);
  // Nobody has a move to make in such a hand, so the blinds are no news.
  if (m.messageType !== 'HAND_RESULT' && game.hand?.blind && game.hand.handNumber === m.handNumber) return `Double or nothing: ${Math.min(...game.hand.players.map((p) => p.startingStack)).toLocaleString('en-US')} each`;
  if (m.messageType === 'BOARD') return boardLine(game, m);
  if (m.messageType === 'GAME_ACTION' && m.authorName === 'GM') {
    const blinds = text.match(/^Hand #\d+: ([^.]*\.)/)?.[1];
    return blinds ? blinds[0].toUpperCase() + blinds.slice(1) : text;
  }
  // A fold or a call alone hides the news on a phone: the bet it answers.
  if (m.messageType === 'GAME_ACTION' && / (folds|calls)\.$/.test(text) && game.hand && !game.hand.complete && game.hand.handNumber === m.handNumber) {
    const { actionLog, street } = game.hand;
    const bet = actionLog.findLast((a) => a.street === street && (a.type === 'bet' || a.type === 'raise'));
    if (bet && bet.player !== m.authorName) {
      const who = bet.player === game.humanPlayerName ? 'You' : bet.player;
      return `${who} ${bet.type === 'bet' ? 'bet' : 'raised to'} ${bet.amount?.toLocaleString('en-US')}. ${text}`;
    }
  }
  if (m.messageType === 'SHOWN') return withSuits(text.startsWith(`${game.humanPlayerName} shows `) ? text.replace(`${game.humanPlayerName} shows `, 'You show ') : text);
  const record = m.messageType === 'HAND_RESULT' ? game.handHistory.find((h) => h.handNumber === m.handNumber) : undefined;
  const result = record && recordView(record, game.humanPlayerName);
  if (!record || !result) return withSuits(text);
  const how = !result.line ? '.' : record.showdown && record.winners.length === 1 ? ` with ${result.line}.` : `. ${result.line}.`;
  const { out } = result;
  return `${result.title}${how}${out.length ? ` ${andList(out)} ${out.length > 1 || out[0] === 'You' ? 'are' : 'is'} out.` : ''}`;
}
