import { describe, expect, it } from 'vitest';
import type { Seat } from '@/models/game';
import type { Card } from './types';
import { applyAction, legalActions, livePlayers, settleHand, startHand } from './betting';
import { freshDeck, shuffle } from './deck';
import { findWinners } from './evaluate';
import { buildPots } from './pots';
import type { HandState } from './types';

const mkSeats = (stacks: number[]): Seat[] =>
  stacks.map((stack, i) => ({
    seatIndex: i,
    name: ['Alice', 'Bob', 'Cara', 'Dan'][i],
    isHuman: i === 0,
    stack,
    status: 'active' as const,
  }));

function playStreet(hand: HandState) {
  while (!hand.complete && hand.toAct) {
    const street = hand.street;
    const legal = legalActions(hand);
    applyAction(hand, { player: hand.toAct, type: legal.actions.includes('check') ? 'check' : 'call' });
    if (hand.street !== street) break;
  }
}

describe('deck', () => {
  it('has 52 unique cards and shuffling preserves them', () => {
    const deck = freshDeck();
    expect(new Set(deck).size).toBe(52);
    expect(new Set(shuffle(deck)).size).toBe(52);
  });
});

describe('startHand', () => {
  it('deals 2 cards each, posts blinds, sets first actor', () => {
    const hand = startHand(mkSeats([10_000, 10_000, 10_000]), 0, 1, 50, 100);
    expect(hand.players).toHaveLength(3);
    expect(hand.deck).toHaveLength(52 - 6);
    expect(hand.currentBet).toBe(100);
    expect(hand.players.map((p) => p.totalCommitted).sort((a, b) => a - b)).toEqual([0, 50, 100]);
    expect(hand.toAct).not.toBeNull();
  });

  it('heads-up: button posts SB and acts first preflop', () => {
    const hand = startHand(mkSeats([1_000, 1_000]), 0, 1, 50, 100);
    // seat 0 (Alice) is button → SB → acts first
    expect(hand.toAct).toBe('Alice');
    const alice = hand.players.find((p) => p.name === 'Alice')!;
    expect(alice.totalCommitted).toBe(50);
  });
});

describe('betting round', () => {
  it('closes preflop and deals a flop after calls, BB gets the option', () => {
    const hand = startHand(mkSeats([10_000, 10_000, 10_000]), 0, 1, 50, 100);
    playStreet(hand);
    expect(hand.street).toBe('flop');
    expect(hand.board).toHaveLength(3);
    expect(hand.currentBet).toBe(0);
  });

  it('a raise reopens action', () => {
    const hand = startHand(mkSeats([10_000, 10_000, 10_000]), 0, 1, 50, 100);
    const first = hand.toAct!;
    applyAction(hand, { player: first, type: 'raise', amount: 300 });
    expect(hand.currentBet).toBe(300);
    expect(hand.minRaise).toBe(200);
    // everyone else still owes action
    expect(hand.toAct).not.toBeNull();
    expect(hand.toAct).not.toBe(first);
  });

  it('all-in for less than min-raise does not reopen action', () => {
    // Cara is short: raise-to amounts get clamped to her stack
    const seats = mkSeats([10_000, 10_000, 350]);
    const hand = startHand(seats, 0, 1, 50, 100);
    // order after button(0): Bob(SB), Cara(BB), Alice first to act
    expect(hand.toAct).toBe('Alice');
    applyAction(hand, { player: 'Alice', type: 'raise', amount: 300 }); // full raise
    applyAction(hand, { player: 'Bob', type: 'call' });
    // Cara all-in to 350 — only +50 over 300, below minRaise 200 → no reopen
    applyAction(hand, { player: 'Cara', type: 'raise', amount: 350 });
    expect(hand.minRaise).toBe(200);
    // Alice and Bob owe only the 50 call
    const legal = legalActions(hand);
    expect(legal.callAmount).toBe(50);
  });

  it('folds end the hand uncontested', () => {
    const hand = startHand(mkSeats([10_000, 10_000, 10_000]), 0, 1, 50, 100);
    applyAction(hand, { player: hand.toAct!, type: 'fold' });
    applyAction(hand, { player: hand.toAct!, type: 'fold' });
    expect(hand.complete).toBe(true);
    expect(livePlayers(hand)).toHaveLength(1);
  });

  it('runs the board out when everyone is all-in', () => {
    const hand = startHand(mkSeats([500, 500]), 0, 1, 50, 100);
    applyAction(hand, { player: hand.toAct!, type: 'raise', amount: 500 });
    applyAction(hand, { player: hand.toAct!, type: 'call' });
    expect(hand.complete).toBe(true);
    expect(hand.board).toHaveLength(5);
  });
});

describe('street progression', () => {
  it('a checked-down hand visits flop, turn, river and completes at showdown', () => {
    const hand = startHand(mkSeats([10_000, 10_000, 10_000]), 0, 1, 50, 100);
    expect(hand.street).toBe('preflop');
    playStreet(hand);
    expect(hand.street).toBe('flop');
    expect(hand.board).toHaveLength(3);
    playStreet(hand);
    expect(hand.street).toBe('turn');
    expect(hand.board).toHaveLength(4);
    playStreet(hand);
    expect(hand.street).toBe('river');
    expect(hand.board).toHaveLength(5);
    playStreet(hand);
    expect(hand.complete).toBe(true);
    expect(hand.toAct).toBeNull();
  });
});

describe('settleHand', () => {
  it('uncontested pot returns uncalled excess to the aggressor', () => {
    const hand = startHand(mkSeats([10_000, 10_000, 10_000]), 0, 1, 50, 100);
    const first = hand.toAct!;
    applyAction(hand, { player: first, type: 'raise', amount: 500 });
    applyAction(hand, { player: hand.toAct!, type: 'fold' });
    applyAction(hand, { player: hand.toAct!, type: 'fold' });
    const result = settleHand(hand);
    // The pot is the blinds and the 100 that matched them. The other 400 were never called.
    expect(result.winners.map((w) => [w.name, w.amountWon])).toEqual([[first, 250]]);
    expect(result.returned).toEqual({ name: first, amount: 400 });
    expect(result.stackDeltas[first]).toBe(150);
    expect(Object.values(result.stackDeltas).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('chips are conserved at showdown', () => {
    const hand = startHand(mkSeats([1_000, 1_000, 1_000]), 0, 1, 50, 100);
    while (!hand.complete) playStreet(hand);
    const result = settleHand(hand);
    expect(Object.values(result.stackDeltas).reduce((a, b) => a + b, 0)).toBe(0);
    expect(result.winners.length).toBeGreaterThan(0);
    expect(result.winners[0].shownCards).toBeDefined();
  });
});

describe('pots', () => {
  it('builds layered side pots from unequal commitments', () => {
    const base = { streetCommitted: 0, folded: false, startingStack: 1000 };
    const pots = buildPots([
      { ...base, name: 'A', holeCards: ['Ah', 'Kh'], totalCommitted: 100, allIn: true },
      { ...base, name: 'B', holeCards: ['2c', '3d'], totalCommitted: 300, allIn: false },
      { ...base, name: 'C', holeCards: ['7s', '8s'], totalCommitted: 300, allIn: false },
    ]);
    expect(pots).toHaveLength(2);
    expect(pots[0]).toEqual({ amount: 300, eligible: ['A', 'B', 'C'] });
    expect(pots[1]).toEqual({ amount: 400, eligible: ['B', 'C'] });
  });
});

describe('evaluate', () => {
  it('picks the better hand at showdown', () => {
    const { winners } = findWinners(
      [
        { name: 'A', holeCards: ['Ah', 'Ad'] },
        { name: 'B', holeCards: ['Kh', 'Kd'] },
      ],
      ['2c', '7s', '9h', 'Jd', '3c'],
    );
    expect(winners).toEqual(['A']);
  });
});

describe('all-ins', () => {
  const act = (hand: HandState, type: 'fold' | 'check' | 'call' | 'bet' | 'raise', amount?: number) =>
    applyAction(hand, { player: hand.toAct!, type, ...(amount ? { amount } : {}) });
  const total = (deltas: Record<string, number>) => Object.values(deltas).reduce((a, b) => a + b, 0);

  it('somebody who has acted may not raise again after an all-in for less', () => {
    // Button Alice. Bob SB, Cara BB, Dan first. Bob has 450 in all.
    const hand = startHand(mkSeats([10_000, 450, 10_000, 10_000]), 0, 1, 50, 100);
    act(hand, 'raise', 300); // Dan
    act(hand, 'call'); // Alice
    act(hand, 'raise', 450); // Bob, all-in: 150 more, a full raise is 200
    expect(hand.toAct).toBe('Cara');
    expect(legalActions(hand).actions).toContain('raise'); // she has not acted yet
    act(hand, 'call');
    expect(hand.toAct).toBe('Dan');
    expect(legalActions(hand).actions).toEqual(['fold', 'call']);
    expect(() => act(hand, 'raise', 2_000)).toThrow(/Illegal/);
  });

  it('two all-ins for less that add up to a full raise open the betting again', () => {
    const hand = startHand(mkSeats([10_000, 400, 520, 10_000]), 0, 1, 50, 100);
    act(hand, 'raise', 300); // Dan
    act(hand, 'call'); // Alice
    act(hand, 'raise', 400); // Bob, all-in
    act(hand, 'raise', 520); // Cara, all-in: 220 over Dan's 300
    expect(hand.toAct).toBe('Dan');
    expect(legalActions(hand).actions).toContain('raise');
  });

  it('deals the whole board when the blinds put everybody all-in', () => {
    const hand = startHand(mkSeats([40, 90]), 0, 1, 50, 100);
    expect(hand.complete).toBe(true);
    expect(hand.board).toHaveLength(5);
    expect(total(settleHand(hand).stackDeltas)).toBe(0);
  });

  it('does not ask the big blind when the only other player is all-in for less', () => {
    const hand = startHand(mkSeats([40, 5_000]), 0, 1, 50, 100);
    expect(hand.complete).toBe(true);
    expect(hand.board).toHaveLength(5);
    const { stackDeltas } = settleHand(hand);
    expect(total(stackDeltas)).toBe(0);
    expect(Math.abs(stackDeltas.Bob)).toBeLessThanOrEqual(40);
  });

  it('uncalled chips come back without making the loser a winner', () => {
    const hand = startHand(mkSeats([1_000, 5_000]), 0, 1, 50, 100);
    act(hand, 'call'); // Alice
    act(hand, 'raise', 5_000); // Bob
    act(hand, 'call'); // Alice, all-in for 1000
    hand.board = ['2c', '7d', '9h', 'Js', '3c'];
    hand.players.find((p) => p.name === 'Alice')!.holeCards = ['Ah', 'Ad'];
    hand.players.find((p) => p.name === 'Bob')!.holeCards = ['Kh', 'Qd'];
    const result = settleHand(hand);
    expect(result.winners.map((w) => [w.name, w.amountWon])).toEqual([['Alice', 2_000]]);
    expect(result.stackDeltas).toEqual({ Alice: 1_000, Bob: -1_000 });
  });

  it('pays the main pot and the side pot to different players', () => {
    const hand = startHand(mkSeats([1_000, 500, 1_000]), 0, 1, 50, 100);
    act(hand, 'raise', 1_000); // Alice
    act(hand, 'call'); // Bob, all-in for 500
    act(hand, 'call'); // Cara
    hand.board = ['2c', '7d', '9h', 'Js', '3c'];
    const give = (name: string, cards: HandState['players'][0]['holeCards']) => {
      hand.players.find((p) => p.name === name)!.holeCards = cards;
    };
    give('Bob', ['Ah', 'Ad']);
    give('Cara', ['Kh', 'Kd']);
    give('Alice', ['Qh', 'Td']);
    const result = settleHand(hand);
    expect(result.stackDeltas).toEqual({ Alice: -1_000, Bob: 1_000, Cara: 0 });
  });

  it('gives the big blind back as the pot when nobody posted a small one and everybody folded', () => {
    const hand = startHand(mkSeats([1_000, 1_000, 1_000, 1_000]), 0, 1, 50, 100, true);
    const big = hand.posted!.big;
    while (!hand.complete) act(hand, 'fold');
    const result = settleHand(hand);
    expect(result.winners.map((w) => [w.name, w.amountWon])).toEqual([[big, 100]]);
    expect(result.returned).toBeUndefined();
    expect(Object.values(result.stackDeltas)).toEqual([0, 0, 0, 0]);
  });

  it('never loses or makes a chip, whatever the players do', () => {
    for (let game = 0; game < 2_000; game++) {
      const n = 2 + Math.floor(Math.random() * 3);
      const stacks = Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 1_500));
      const hand = startHand(mkSeats(stacks), game % n, 1, 50, 100, n > 2 && Math.random() < 0.3);
      for (let step = 0; !hand.complete; step++) {
        expect(step).toBeLessThan(200);
        const { actions, minRaiseTo, maxRaiseTo } = legalActions(hand);
        const type = actions[Math.floor(Math.random() * actions.length)];
        act(hand, type, minRaiseTo + Math.floor(Math.random() * (maxRaiseTo - minRaiseTo + 1)));
      }
      const { stackDeltas, winners } = settleHand(hand);
      expect(total(stackDeltas)).toBe(0);
      expect(winners.length).toBeGreaterThan(0);
      for (const p of hand.players) expect(p.startingStack + stackDeltas[p.name]).toBeGreaterThanOrEqual(0);
      if (livePlayers(hand).length > 1) expect(hand.board).toHaveLength(5);
    }
  });
});

describe('what a showdown is called', () => {
  const named = (hands: string[][], board: string[]) =>
    findWinners(hands.map((h, i) => ({ name: `P${i}`, holeCards: h as [Card, Card] })), board as Card[]).evaluated.map((e) => e.description);

  it('names the kicker when it decides between two hands of the same name', () => {
    expect(named([['5h', 'Ad'], ['5s', 'Qh']], ['5c', 'Kd', '9c', '2s', '3d'])).toEqual(["Pair, 5's (A kicker)", "Pair, 5's (K kicker)"]);
    expect(named([['Ah', '2d'], ['Qh', '2h']], ['9s', '9d', '3s', '3c', '7h'])).toEqual(["Two Pair, 9's & 3's (A kicker)", "Two Pair, 9's & 3's (Q kicker)"]);
  });

  it('and leaves it out when it does not', () => {
    expect(named([['5h', 'Ad'], ['Ks', 'Qh']], ['5c', 'Kd', '9c', '2s', '3d'])).toEqual(["Pair, 5's", "Pair, K's"]);
    expect(named([['Ah', '2d'], ['Ac', '4h']], ['As', 'Kd', 'Qc', 'Jc', '9d'])).toEqual(["Pair, A's", "Pair, A's"]);
    expect(named([['Kh', '2h']], ['5h', '9h', 'Jh', '3s', '4c'])).toEqual(['Flush, K High']);
  });
});
