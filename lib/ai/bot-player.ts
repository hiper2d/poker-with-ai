/**
 * A bot's calls. Every one of them is the same request with another end (lib/ai/context), so
 * the provider can reuse what it already read. The caller saves the returned turn: the next
 * request replays it.
 */
import type { AIMessage, TokenUsage } from '@hiper2d/ai-agents';
import { GAME_CONFIG } from '@/config/game';
import type { ApiKeyMap } from '@/config/models';
import { createAgent } from '@/lib/ai/agent-factory';
import { askMove, askWords, resolveMove, speechFormat, type BotTurnAnswer } from '@/lib/ai/bot-turn';
import { buildRequest, lastCounter, type BotTurnRecord } from '@/lib/ai/context/history';
import { buildNote, squashed, type MemoryStep } from '@/lib/ai/context/memory';
import { aiCall } from '@/lib/ai/errors';
import {
  buildBotSystemPrompt,
  buildCompactTail,
  buildIntroTail,
  buildMoveTail,
  buildReplyTail,
  buildSquashTail,
} from '@/lib/ai/prompts/bot-prompts';
import { recordBotUsage } from '@/lib/cost-tracking';
import { legalActions } from '@/lib/engine/betting';
import type { BettingAction } from '@/lib/engine/types';
import { effectiveModel, laneRetry, retryNote } from '@/lib/game/retry';
import type { Bot, Game, GameMessage, Lane } from '@/models/game';

/** What a call is made from: the whole message log and the bot's closed turns. */
export interface BotLog {
  messages: GameMessage[];
  turns: BotTurnRecord[];
}

async function call<T>(
  game: Game,
  bot: Bot,
  apiKeys: ApiKeyMap,
  lane: Lane,
  run: (agent: ReturnType<typeof createAgent>, model: string, retry: string) => Promise<{ answer: T; usage: TokenUsage | undefined }>,
): Promise<T> {
  const model = effectiveModel(game, bot.name, bot.aiType, lane);
  const { answer, usage } = await aiCall(bot.name, model, () =>
    run(
      createAgent(bot.name, buildBotSystemPrompt(game, bot), model, apiKeys, { gameId: game.id, userId: game.createdBy }),
      model,
      retryNote(laneRetry(game, lane), bot.name),
    ),
  );
  await recordBotUsage(game, bot.name, model, usage);
  return answer;
}

/** The retry note is sent once and never stored: it is about this attempt only. */
function withRetry(request: AIMessage[], retry: string): AIMessage[] {
  if (!retry) return request;
  const last = request[request.length - 1];
  return [...request.slice(0, -1), { ...last, content: last.content + retry }];
}

function closedTurn(bot: Bot, log: BotLog, tail: string, kind: BotTurnRecord['kind'], answer: BotTurnAnswer): BotTurnRecord {
  return { bot: bot.name, upTo: lastCounter(log.messages), tail, kind, answer, at: Date.now() };
}

export interface BotMove {
  action: BettingAction;
  tableTalk?: string;
  turn: BotTurnRecord;
}

export async function decideBotAction(game: Game, bot: Bot, log: BotLog, apiKeys: ApiKeyMap): Promise<BotMove> {
  const hand = game.hand;
  if (!hand || hand.toAct !== bot.name) throw new Error(`Not ${bot.name}'s turn`);
  const legal = legalActions(hand);
  const tail = buildMoveTail(game, hand, bot, legal);
  const answer = await call(game, bot, apiKeys, 'game', (agent, model, retry) =>
    askMove(agent, withRetry(buildRequest(bot, log.messages, log.turns, tail, model), retry), legal),
  );
  const move = resolveMove(answer, legal)!; // askMove rejects an answer without a move
  return {
    action: { player: bot.name, ...move },
    tableTalk: answer.comment || undefined,
    // As it was played, so the bot's memory agrees with the table.
    turn: closedTurn(bot, log, tail, 'move', { action: move.type, amount: move.amount ?? 0, comment: answer.comment }),
  };
}

export interface BotWords {
  text: string;
  turn: BotTurnRecord;
}

/** An introduction, or a reply to somebody or to the end of a hand. */
export async function speak(
  game: Game,
  bot: Bot,
  log: BotLog,
  apiKeys: ApiKeyMap,
  what: { intro: true } | { cause?: { author: string; text: string } },
): Promise<BotWords> {
  let tail = '';
  const text = await call(game, bot, apiKeys, 'chat', (agent, model, retry) => {
    const format = speechFormat(model);
    tail = 'intro' in what ? buildIntroTail(format, !!bot.lastNight) : buildReplyTail(game, bot, what.cause, format);
    return askWords(agent, withRetry(buildRequest(bot, log.messages, log.turns, tail, model), retry), model);
  });
  return { text, turn: closedTurn(bot, log, tail, 'words', { action: '', amount: 0, comment: text }) };
}

/** The bot's memory after a step: what replaces `summaries` and `chatWatermark`. */
export type BotMemory = Pick<Bot, 'summaries' | 'chatWatermark'>;

export async function tidyMemory(game: Game, bot: Bot, log: BotLog, apiKeys: ApiKeyMap, step: MemoryStep, lane: Lane): Promise<BotMemory> {
  if (step === 'squash') {
    const old = bot.summaries.slice(0, bot.summaries.length - GAME_CONFIG.memory.notesKept);
    const merged = await call(game, bot, apiKeys, lane, (agent, model, retry) =>
      askWords(agent, [{ role: 'user', content: buildSquashTail(old, speechFormat(model)) + retry }], model),
    );
    return { summaries: squashed(bot.summaries, merged), chatWatermark: bot.chatWatermark };
  }
  // Whatever arrives while the bot writes stays in its live block.
  const cut = lastCounter(log.messages);
  const words = await call(game, bot, apiKeys, lane, (agent, model, retry) =>
    askWords(agent, withRetry(buildRequest(bot, log.messages, log.turns, buildCompactTail(speechFormat(model)), model), retry), model),
  );
  return { summaries: [...bot.summaries, buildNote(game, bot, log.messages, cut, words)], chatWatermark: cut };
}
