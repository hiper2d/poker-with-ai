/**
 * What a bot sent to its model before, rebuilt byte for byte. Pure.
 *
 * A request is: the system prompt, which never changes during a game, then the bot's notes on
 * what was compacted, then its live block. In the live block everything that happened between two
 * of its turns is one user message, closed by that turn's tail (the state of the table and the
 * question, stored in `poker_turns` as it was sent), and the bot's answer is the assistant message.
 * So each request starts with the whole request before it, which is what providers cache.
 *
 * Nothing here may depend on the present: an old event always reads the same.
 */
import type { AIMessage } from '@hiper2d/ai-agents';
import { usesSchemaForSpeech, type BotTurnAnswer } from '@/lib/ai/bot-turn';
import { estimateTokens, messageCounterOf } from '@/lib/game/message-log';
import type { Bot, GameMessage } from '@/models/game';

/** One closed turn of one bot. Server-only: a tail holds the bot's hole cards. */
export interface BotTurnRecord {
  bot: string;
  /** Counter of the last message the bot had seen when it was asked. */
  upTo: number;
  tail: string;
  kind: 'move' | 'words';
  answer: BotTurnAnswer;
  at: number;
}

const SPEECH = ['TABLE_TALK', 'HUMAN_PLAYER_MESSAGE', 'BOT_INTRO', 'BOT_ANSWER'];
const FACTS = ['GAME_ACTION', 'BOARD', 'HAND_RESULT', 'SHOWN', 'PLAY_STYLE', 'RELATION', 'WORD'];

/** One event as this bot perceives it, or null for what it can't see or said itself. */
export function eventLine(m: GameMessage, botName: string): string | null {
  if (typeof m.msg !== 'string' || !m.msg) return null;
  if (FACTS.includes(m.messageType)) return m.msg;
  if (SPEECH.includes(m.messageType) && m.authorName !== botName) return `${m.authorName} says: "${m.msg}"`;
  return null;
}

/** Events with a counter in (from, to], one per line. */
export function eventLines(messages: GameMessage[], botName: string, from: number, to = Infinity): string {
  return messages
    .filter((m) => messageCounterOf(m) > from && messageCounterOf(m) <= to)
    .map((m) => eventLine(m, botName))
    .filter((line) => line !== null)
    .join('\n');
}

export const lastCounter = (messages: GameMessage[]): number =>
  messages.reduce((max, m) => Math.max(max, messageCounterOf(m)), 0);

const block = (events: string, tail: string): string => (events ? `## What happened\n${events}\n\n${tail}` : tail);

function liveTurns(bot: Bot, turns: BotTurnRecord[]): BotTurnRecord[] {
  return turns
    .filter((t) => t.bot === bot.name && t.upTo > bot.chatWatermark)
    .sort((a, b) => a.upTo - b.upTo || a.at - b.at);
}

export function notesText(bot: Bot): string {
  return bot.summaries.length
    ? `## Your notes from earlier tonight\n${bot.summaries.map((s, i) => `### Note ${i + 1}\n${s}`).join('\n\n')}\n\n`
    : '';
}

/** Everything after the system prompt, ending with this turn's tail. */
export function buildRequest(bot: Bot, messages: GameMessage[], turns: BotTurnRecord[], tail: string, modelId: string): AIMessage[] {
  const request: AIMessage[] = [];
  let seen = bot.chatWatermark;
  const user = (upTo: number, text: string) => {
    const content = block(eventLines(messages, bot.name, seen, upTo), text);
    request.push({ role: 'user', content: request.length ? content : notesText(bot) + content });
    seen = Math.max(seen, upTo);
  };
  for (const turn of liveTurns(bot, turns)) {
    user(turn.upTo, turn.tail);
    const plain = turn.kind === 'words' && !usesSchemaForSpeech(modelId);
    request.push({ role: 'assistant', content: plain ? turn.answer.comment : JSON.stringify(turn.answer) });
  }
  user(lastCounter(messages), tail);
  return request;
}

/** Size of the live block, for deciding when to compact it. */
export function liveTokens(bot: Bot, messages: GameMessage[], turns: BotTurnRecord[]): number {
  const own = liveTurns(bot, turns).reduce((sum, t) => sum + estimateTokens(t.tail + JSON.stringify(t.answer)), 0);
  return own + estimateTokens(eventLines(messages, bot.name, bot.chatWatermark));
}
