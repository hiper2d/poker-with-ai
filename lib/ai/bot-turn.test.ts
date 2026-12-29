import { describe, expect, it } from 'vitest';
import type { LegalActions } from '@/lib/engine/betting';
import { resolveMove } from './bot-turn';

const facing: LegalActions = { actions: ['fold', 'call', 'raise'], callAmount: 200, minRaiseTo: 400, maxRaiseTo: 5000 };
const free: LegalActions = { actions: ['fold', 'check', 'bet'], callAmount: 0, minRaiseTo: 100, maxRaiseTo: 5000 };
const short: LegalActions = { actions: ['fold', 'call'], callAmount: 150, minRaiseTo: 150, maxRaiseTo: 150 };
const move = (action: string, legal: LegalActions, amount = 0) => resolveMove({ action, amount, comment: '' }, legal);

describe('resolveMove', () => {
  it('takes a legal move, however it is spelled', () => {
    expect(move('call', facing)).toEqual({ type: 'call' });
    expect(move('Fold.', facing)).toEqual({ type: 'fold' });
    expect(move('raise to 900', facing, 900)).toEqual({ type: 'raise', amount: 900 });
  });

  it('keeps a raise inside the limits, and raises the minimum without an amount', () => {
    expect(move('raise', facing, 50)).toEqual({ type: 'raise', amount: 400 });
    expect(move('raise', facing, 99_999)).toEqual({ type: 'raise', amount: 5000 });
    expect(move('bet', free)).toEqual({ type: 'bet', amount: 100 });
  });

  it('reads all in as everything, or as a call when that is all there is', () => {
    expect(move('all-in', facing)).toEqual({ type: 'raise', amount: 5000 });
    expect(move('all in', short)).toEqual({ type: 'call' });
  });

  it('turns an unavailable move into the nearest one and never folds for free', () => {
    expect(move('raise', free, 300)).toEqual({ type: 'bet', amount: 300 });
    expect(move('check', facing)).toEqual({ type: 'fold' });
    expect(move('call', free)).toEqual({ type: 'check' });
    expect(move('fold', free)).toEqual({ type: 'check' });
  });

  it('gives the question back when no single move is named', () => {
    expect(move('', facing)).toBeNull();
    expect(move('I think about it', facing)).toBeNull();
    expect(move('call or raise', facing)).toBeNull();
  });
});
