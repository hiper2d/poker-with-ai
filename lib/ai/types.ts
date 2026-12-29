/**
 * The structured outputs poker asks its models for. Message and usage types come from
 * @hiper2d/ai-agents (AIMessage, TokenUsage); a bot's own answers are in
 * lib/ai/bot-turn.ts.
 */
import { z } from 'zod';

/** The Pit Boss's pick of who talks next. An empty `speakers` list is a valid answer. */
export const ChatRoutingSchema = z.object({
  reasoning: z.string().describe('One short sentence on why these players speak next'),
  speakers: z.array(z.string()).describe('Player names, in the order they should speak'),
});

export type ChatRouting = z.infer<typeof ChatRoutingSchema>;
