/** Measuring the message log. The bots' memory itself is in lib/ai/context. */
import type { GameMessage } from '@/models/game';

/** Rough chars/4 heuristic: consistent over/under matters more than accuracy here. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Message ids are `${counter:06d}-author-to-recipient`; parseInt stops at the dash. */
export function messageCounterOf(m: GameMessage): number {
  return m.id ? parseInt(m.id, 10) || 0 : 0;
}
