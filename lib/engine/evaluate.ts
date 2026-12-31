import { Hand } from 'pokersolver';
import type { Card } from './types';

export interface EvaluatedHand {
  name: string; // player name
  /** Human-readable rank, e.g. "Two Pair, A's & Q's" */
  description: string;
}

const rank = (value: string) => (value === 'T' ? '10' : value);

/**
 * Two hands of the same name that aren't worth the same get the card that decides: "Pair, 5's (A kicker)".
 * Hands are compared with everybody else at the showdown, best five cards first to last.
 */
function describe(hands: { descr: string; cards: { value: string }[] }[]): string[] {
  return hands.map((hand) => {
    const plain = hand.descr.replace(/\b([2-9TJQKA]|10)[shdc] High/, (_, value) => `${rank(value)} High`);
    const same = hands.filter((other) => other.descr === hand.descr || other.descr.replace(/[shdc] High/, '') === hand.descr.replace(/[shdc] High/, ''));
    const decides = hand.cards.findIndex((card, i) => same.some((other) => other.cards[i]?.value !== card.value));
    return decides < 0 ? plain : `${plain} (${rank(hand.cards[decides].value)} kicker)`;
  });
}

/**
 * What a player holds right now, for their own eyes: "Two Pair, A's & Q's". Before the flop only a pair
 * is worth a word. When what counts lies on the board, it says so, because everybody has that. Only a flush
 * on the board can be beaten by a card that the name doesn't show.
 */
export function handSoFar(holeCards: Card[], board: Card[]): string | null {
  if (holeCards.length < 2) return null;
  const mine = Hand.solve([...holeCards, ...board]);
  if (!board.length) return holeCards[0][0] === holeCards[1][0] ? describe([mine])[0] : null;
  const shared = Hand.solve([...board]);
  const name = describe([mine])[0];
  const better = name.startsWith('Flush') && !Hand.winners([mine, shared]).includes(shared);
  return name === describe([shared])[0] && !better ? `${name}, on the board` : name;
}

/**
 * Returns the winning player names among contenders (ties = split pot).
 * Thin wrapper around pokersolver so the rest of the engine never touches the lib directly.
 */
export function findWinners(
  contenders: { name: string; holeCards: [Card, Card] }[],
  board: Card[],
): { winners: string[]; evaluated: EvaluatedHand[] } {
  const solved = contenders.map((c) => ({
    name: c.name,
    hand: Hand.solve([...c.holeCards, ...board]),
  }));
  const winningHands = Hand.winners(solved.map((s) => s.hand));
  const winners = solved.filter((s) => winningHands.includes(s.hand)).map((s) => s.name);
  const descriptions = describe(solved.map((s) => s.hand));
  return {
    winners,
    evaluated: solved.map((s, i) => ({ name: s.name, description: descriptions[i] })),
  };
}
