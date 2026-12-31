/** The sizes a player can pick for a bet or a raise. Pure. */

export interface RaiseRange {
  /** What a call costs. */
  callAmount: number;
  minRaiseTo: number;
  maxRaiseTo: number;
  /** Everything in the middle, bets of this street included. */
  pot: number;
}

export const withinRange = (amount: number, { minRaiseTo, maxRaiseTo }: Pick<RaiseRange, 'minRaiseTo' | 'maxRaiseTo'>): number =>
  Math.min(Math.max(Math.round(amount), minRaiseTo), maxRaiseTo);

/** A raise by the pot is counted after the call: with 300 in the middle and 200 to call it goes to 700, not 500. */
export function raiseSizes(currentBet: number, range: RaiseRange): [string, number][] {
  const pot = range.pot + range.callAmount;
  return ([['Min', range.minRaiseTo], ['½ pot', currentBet + pot / 2], ['Pot', currentBet + pot], ['All in', range.maxRaiseTo]] as [string, number][])
    .map(([label, to]) => [label, withinRange(to, range)]);
}
