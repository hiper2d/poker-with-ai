import { describe, expect, it } from 'vitest';
import { handSoFar } from './evaluate';

describe('handSoFar', () => {
  it('names a pair before the flop and nothing else', () => {
    expect(handSoFar(['9s', '9d'], [])).toBe("Pair, 9's");
    expect(handSoFar(['As', 'Kd'], [])).toBeNull();
  });
  it('names the best hand with the board', () => {
    expect(handSoFar(['Qd', '3s'], ['9s', '3h', '7d'])).toBe("Pair, 3's");
    expect(handSoFar(['Qd', '3s'], ['Qs', '3h', '7d', 'Ts'])).toBe("Two Pair, Q's & 3's");
    expect(handSoFar(['Qd', '3s'], ['Ts', '4h', '7d'])).toBe('Q High');
  });
  it('says when the board alone is as good', () => {
    expect(handSoFar(['Ad', '6d'], ['7h', '4h', '3s', '2s', '4c'])).toBe("Pair, 4's, on the board");
    expect(handSoFar(['7d', '2c'], ['Ks', '9h', '4d'])).toBe('K High, on the board');
  });
});
