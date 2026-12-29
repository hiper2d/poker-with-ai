/**
 * One answer schema for every call a bot gets: a bet, a reply, an introduction, its notes.
 *
 * Providers that enforce a schema key their prompt cache on the output format, so a second
 * schema (or an enum, or a description that depends on the turn) throws the cached table away.
 * The last line of a turn says which fields it needs, and code checks them. Two rules that cost
 * real games before (docs/redesign.md, section 3):
 * - no `reasoning` field: Anthropic refuses at random when a model is asked to write it down;
 * - plain required fields, "" or 0 when unused: with nullable ones GPT-6.1 Terra hung.
 *
 * Providers that don't enforce a schema get plain text for turns that are only speech.
 */
import { enforcesSchema, type AbstractAgent, type AIMessage, type TokenUsage } from '@hiper2d/ai-agents';
import { z } from 'zod';
import { speechOf } from '@/lib/ai/speech';
import { resolveModelId } from '@/config/models';
import type { LegalActions } from '@/lib/engine/betting';
import type { ActionType } from '@/lib/engine/types';

export const BotTurnSchema = z.object({
  action: z.string().describe('Your move, when the turn asks for one: fold, check, call, bet or raise. Otherwise an empty string.'),
  amount: z.number().describe('For a bet or a raise: the total amount to raise TO. Otherwise 0.'),
  comment: z.string().describe('What you say out loud, or the text the turn asks for. An empty string when you say nothing.'),
});

export type BotTurnAnswer = z.infer<typeof BotTurnSchema>;

/** Whether this model answers speech turns through the schema, too. */
export function usesSchemaForSpeech(modelId: string): boolean {
  return enforcesSchema(resolveModelId(modelId));
}

const clean = (text: string): string => {
  const trimmed = speechOf(text).trim();
  return /^(null|none|n\/a)$/i.test(trimmed) ? '' : trimmed;
};

const VERBS: ActionType[] = ['fold', 'check', 'call', 'bet', 'raise'];

/**
 * The legal move an answer means. Null when it names none, which sends the question back to the
 * model. A move that isn't available becomes the nearest one that is, and never a fold when
 * checking is free.
 */
export function resolveMove(answer: BotTurnAnswer, legal: LegalActions): { type: ActionType; amount?: number } | null {
  const text = answer.action.toLowerCase();
  const allIn = /all[\s-]?in|shove|jam/.test(text);
  const named = VERBS.filter((v) => new RegExp(`\\b${v}`).test(text));
  if (!allIn && named.length !== 1) return null;
  const can = (type: ActionType) => legal.actions.includes(type);
  const wanted = allIn ? 'raise' : named[0];

  if (wanted === 'bet' || wanted === 'raise') {
    const type = can('raise') ? 'raise' : can('bet') ? 'bet' : null;
    if (type) {
      const amount = allIn ? legal.maxRaiseTo : Math.round(answer.amount) || legal.minRaiseTo;
      return { type, amount: Math.min(Math.max(amount, legal.minRaiseTo), legal.maxRaiseTo) };
    }
    return { type: can('call') ? 'call' : 'check' };
  }
  if (wanted === 'fold') return { type: can('check') ? 'check' : 'fold' };
  if (can(wanted)) return { type: wanted };
  return { type: wanted === 'check' ? 'fold' : 'check' };
}

export const BET_FORMAT =
  'Answer as JSON with three fields. `action`: your move. `amount`: for a bet or a raise the total you raise TO, otherwise 0. `comment`: what you say out loud as you do it, in one or two short sentences, or "" to stay silent.';

/** How a turn that is only words is answered; it depends on the model, not on the turn. */
export function speechFormat(modelId: string): string {
  return usesSchemaForSpeech(modelId)
    ? 'Answer as JSON with three fields: your words in `comment`, `action` as "" and `amount` as 0.'
    : 'Answer with your words only: no quotation marks around them, no JSON.';
}

type Asked<T> = Promise<{ answer: T; usage: TokenUsage | undefined }>;

function prepare(agent: AbstractAgent): void {
  // Every request is replayed in full by the bot's next one, so the cached part ends at its end.
  agent.cacheAnchor = 'last';
  agent.invalidResponseRetries = 1;
}

export async function askMove(agent: AbstractAgent, messages: AIMessage[], legal: LegalActions): Asked<BotTurnAnswer> {
  prepare(agent);
  const [raw, , usage] = await agent.askWithZodSchema(BotTurnSchema, messages, (a) =>
    resolveMove(a, legal) ? null : `"${a.action}" is not a move. Allowed: ${legal.actions.join(', ')}`,
  );
  return { answer: { ...raw, comment: clean(raw.comment) }, usage };
}

export async function askWords(agent: AbstractAgent, messages: AIMessage[], modelId: string): Asked<string> {
  prepare(agent);
  if (usesSchemaForSpeech(modelId)) {
    const [raw, , usage] = await agent.askWithZodSchema(BotTurnSchema, messages, (a) =>
      clean(a.comment) ? null : 'the `comment` field is empty on a turn that asks for words',
    );
    return { answer: clean(raw.comment), usage };
  }
  const [text, , usage] = await agent.askText(messages);
  return { answer: clean(text), usage };
}
