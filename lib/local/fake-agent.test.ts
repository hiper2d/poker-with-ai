import { describe, expect, it } from 'vitest';
import { buildDecisionPrompt } from '@/lib/ai/prompts/bot-prompts';
import { BettingDecisionSchema } from '@/lib/ai/types';
import { applyAction, legalActions, settleHand, startHand } from '@/lib/engine/betting';
import { gameWith } from '@/lib/game/test-fixtures';
import type { Seat } from '@/models/game';
import { fakeDecision, handAppeal } from './fake-agent';

describe('fakeDecision', () => {
  it('answers the real decision prompt with a legal action, hand after hand', () => {
    const seats: Seat[] = ['Paul', 'Vex', 'Mara'].map((name, i) => ({ seatIndex: i, name, isHuman: i === 0, stack: 10_000, status: 'active' }));
    const game = gameWith({ seats });
    const used = new Set<string>();
    for (let n = 1; n <= 40; n++) {
      const hand = startHand(seats, n % 3, n, 50, 100);
      for (let turn = 0; !hand.complete && turn < 200; turn++) {
        const legal = legalActions(hand);
        const decision = BettingDecisionSchema.parse(fakeDecision(buildDecisionPrompt(game, hand, hand.toAct!, legal, [])));
        expect(legal.actions).toContain(decision.action);
        used.add(decision.action);
        applyAction(hand, { player: hand.toAct!, type: decision.action, amount: decision.amount ?? undefined });
      }
      expect(hand.complete).toBe(true);
      const total = Object.values(settleHand(hand).stackDeltas).reduce((a, b) => a + b, 0);
      expect(total).toBe(0);
    }
    expect([...used].sort()).toEqual(expect.arrayContaining(['call', 'check', 'fold', 'raise']));
  });

  it('likes aces more than seven-deuce', () => {
    expect(handAppeal(['As', 'Ah'], [])).toBeGreaterThan(handAppeal(['7s', '2h'], []));
  });
});
