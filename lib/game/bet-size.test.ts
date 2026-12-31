import { describe, expect, it } from 'vitest';
import { raiseSizes } from './bet-size';

const sizes = (currentBet: number, pot: number, callAmount: number, minRaiseTo = 100, maxRaiseTo = 10_000) =>
  Object.fromEntries(raiseSizes(currentBet, { pot, callAmount, minRaiseTo, maxRaiseTo }));

describe('raiseSizes', () => {
  it('counts the call before the pot', () => {
    expect(sizes(200, 300, 200)).toMatchObject({ Pot: 700, '½ pot': 450 });
    expect(sizes(300, 750, 150)).toMatchObject({ Pot: 1_200, '½ pot': 750 });
  });
  it('is the pot itself when nobody has bet', () => {
    expect(sizes(0, 800, 0)).toMatchObject({ Pot: 800, '½ pot': 400 });
  });
  it('stays between the smallest raise and all in', () => {
    expect(sizes(200, 300, 200, 500, 600)).toEqual({ Min: 500, '½ pot': 500, Pot: 600, 'All in': 600 });
  });
});
