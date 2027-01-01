/**
 * When and into what a bot compacts its live block. Pure.
 *
 * Compaction is a step of its own in front of the bot's next call, in whichever lane is about to
 * make it: a bot that is never called never compacts. The model writes what it wants to remember
 * of the people; code adds the hands and, when the cut lands inside a hand, that hand so far.
 */
import { GAME_CONFIG } from '@/config/game';
import { eventLines, liveTokens, type BotTurnRecord } from '@/lib/ai/context/history';
import type { Bot, Game, GameMessage, HandRecord } from '@/models/game';

export type MemoryStep = 'squash' | 'compact';

/** What the bot has to do before its next call, if anything. */
export function memoryStep(bot: Bot, messages: GameMessage[], turns: BotTurnRecord[]): MemoryStep | null {
  if (bot.summaries.length >= GAME_CONFIG.memory.notesMax) return 'squash';
  return liveTokens(bot, messages, turns) > GAME_CONFIG.memory.liveTokens ? 'compact' : null;
}

export function handLine(r: HandRecord): string {
  const winners = r.winners
    .map((w) => `${w.name} won ${w.amountWon}${w.shownCards ? ` showing ${w.shownCards.join(' ')}` : ''}`)
    .join(', ');
  const losers = (r.showdown ?? [])
    .filter((s) => !r.winners.some((w) => w.name === s.name))
    .map((s) => `${s.name} showed ${s.cards.join(' ')}`)
    .join(', ');
  return [
    `Hand #${r.handNumber}: ${winners}`,
    losers,
    r.shown ? `nobody called, ${r.shown.name} showed ${r.shown.cards.join(' ')}${r.shown.bluff ? ', a bluff' : ''}` : '',
    r.board.length ? `board ${r.board.join(' ')}` : '',
    r.eliminated.length ? `out: ${r.eliminated.join(', ')}` : '',
  ].filter(Boolean).join('; ');
}

/** The note that replaces everything up to message `cut`. */
export function buildNote(game: Game, bot: Bot, messages: GameMessage[], cut: number, words: string): string {
  const inBlock = messages.filter((m) => {
    const counter = parseInt(m.id ?? '', 10) || 0;
    return counter > bot.chatWatermark && counter <= cut;
  });
  const settled = new Set(inBlock.filter((m) => m.messageType === 'HAND_RESULT').map((m) => m.handNumber));
  const hands = game.handHistory.filter((r) => settled.has(r.handNumber)).map(handLine);

  const open = game.hand && !game.hand.complete ? game.hand : null;
  const cards = open?.players.find((p) => p.name === bot.name)?.holeCards;
  const soFar = open ? eventLines(inBlock.filter((m) => m.handNumber === open.handNumber), bot.name, 0) : '';
  return [
    `(up to hand #${game.handNumber})\n${words}`,
    hands.length ? `Hands played:\n${hands.join('\n')}` : '',
    soFar ? `Hand #${open!.handNumber} so far${cards ? `, you hold ${cards.join(' ')}` : ''}:\n${soFar}` : '',
  ].filter(Boolean).join('\n\n');
}

/** The notes after the oldest ones were merged into one. */
export function squashed(notes: string[], merged: string): string[] {
  return [merged, ...notes.slice(notes.length - GAME_CONFIG.memory.notesKept)];
}
