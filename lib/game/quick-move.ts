/**
 * A move without a model, for the quick end of a night (lib/game/play-out.ts). It looks at the cards the way a
 * beginner does, and at how the character plays right now: a scared one gives up, a reckless one doesn't. Pure.
 */
import { legalActions } from '@/lib/engine/betting';
import type { BettingAction, HandState } from '@/lib/engine/types';
import type { PlayStyle } from '@/lib/game/play-style';

const RANKS = '23456789TJQKA';

/** 0..1, how much a beginner likes these two cards with this board. */
export function handAppeal(hole: string[], board: string[]): number {
  const ranks = hole.map((c) => RANKS.indexOf(c[0]));
  const boardRanks = board.map((c) => RANKS.indexOf(c[0]));
  const pair = ranks[0] === ranks[1];
  const hits = ranks.filter((r) => boardRanks.includes(r)).length;
  const suited = hole[0]?.[1] === hole[1]?.[1];
  const flush = [...hole, ...board].filter((c) => c[1] === hole[0]?.[1]).length >= 5;
  const base = (ranks[0] + ranks[1]) / 30 + (pair ? 0.35 : 0) + (suited ? 0.05 : 0);
  return Math.min(1, base * (board.length ? 0.6 : 1) + hits * 0.3 + (flush ? 0.5 : 0));
}

/** How much better the cards look to somebody in this mood. */
export const NERVE: Record<PlayStyle, number> = { scared: -0.2, cautious: -0.1, steady: 0, bold: 0.1, reckless: 0.2 };

/** A stack of this many big blinds or less is short. */
const SHORT = 12;

/** What the player to act does. Always legal. */
export function quickMove(hand: HandState, style: PlayStyle, random: () => number = Math.random): BettingAction {
  const player = hand.players.find((p) => p.name === hand.toAct)!;
  const legal = legalActions(hand);
  const pot = hand.players.reduce((sum, p) => sum + p.totalCommitted, 0);
  const mood = handAppeal(player.holeCards ?? [], hand.board) + NERVE[style] + (random() - 0.5) * 0.4;
  const price = legal.callAmount / (pot + legal.callAmount || 1);

  const raise = legal.actions.find((a) => a === 'bet' || a === 'raise');
  // With few chips left nobody waits for aces: all in with anything decent, as at a real table.
  if (raise && !hand.board.length && player.startingStack <= SHORT * hand.bigBlind && mood > 0.45) {
    return { player: player.name, type: raise, amount: legal.maxRaiseTo };
  }
  if (raise && mood > 0.75) {
    const size = hand.currentBet + (pot + legal.callAmount) * (0.4 + random() * 0.5);
    const amount = Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round(size / 50) * 50));
    return { player: player.name, type: raise, amount };
  }
  if (legal.actions.includes('check')) return { player: player.name, type: 'check' };
  return { player: player.name, type: mood > 0.25 + price * 0.8 ? 'call' : 'fold' };
}

/** Everything in, or whatever comes closest to it. Always legal. */
export function allIn(hand: HandState): { type: 'bet' | 'raise' | 'call' | 'check'; amount?: number } {
  const { actions, maxRaiseTo } = legalActions(hand);
  const raise = actions.find((a) => a === 'bet' || a === 'raise');
  if (raise) return { type: raise as 'bet' | 'raise', amount: maxRaiseTo };
  return { type: actions.includes('check') ? 'check' : 'call' };
}
