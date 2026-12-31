import { describe, expect, it } from 'vitest';
import { isBehind, withTail } from './live-view';
import { msg } from './test-fixtures';

const log = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(from + i, 'GAME_ACTION', `m${from + i}`));

describe('the newest messages of a view', () => {
  it('go behind the ones the page has, each once', () => {
    expect(withTail(log(1, 5), log(3, 7))).toEqual(log(1, 7));
    expect(withTail(log(1, 5), log(6, 7))).toEqual(log(1, 7));
    expect(withTail([], log(1, 2))).toEqual(log(1, 2));
  });
  it('change nothing when they are known', () => {
    expect(withTail(log(1, 5), log(2, 4))).toEqual(log(1, 5));
    expect(withTail(log(1, 5), [])).toEqual(log(1, 5));
  });
  it('are not enough when some in between are missing', () => {
    expect(withTail(log(1, 5), log(7, 9))).toBeNull();
  });
});

describe('a view that arrives late', () => {
  const at = (movedAt: number | undefined, messageCounter: number) => ({ movedAt, messageCounter });
  const page = (movedAt: number | undefined, last: number) => ({ game: { movedAt }, messages: log(1, last) });
  it('is behind when the page has a later move or a later message', () => {
    expect(isBehind(at(1, 5), page(2, 5))).toBe(true);
    expect(isBehind(at(2, 4), page(2, 5))).toBe(true);
  });
  it('is news when it is as new or newer', () => {
    expect(isBehind(at(2, 5), page(2, 5))).toBe(false);
    expect(isBehind(at(3, 5), page(2, 5))).toBe(false);
    expect(isBehind(at(undefined, 0), page(undefined, 0))).toBe(false);
  });
});
