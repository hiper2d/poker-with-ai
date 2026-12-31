import { describe, expect, it } from 'vitest';
import { beforeRunOut, isBehind, laterLog, withTail } from './live-view';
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

describe('a line that is still being sent', () => {
  const echo = { ...msg(0, 'HUMAN_PLAYER_MESSAGE', 'Hi', 'Rita'), id: 'local-1767' };
  const saved = msg(6, 'HUMAN_PLAYER_MESSAGE', 'Hi', 'Rita');
  it('stays last, and gives way to the saved one', () => {
    expect(withTail([...log(1, 5), echo], [...log(4, 5), msg(6, 'GAME_ACTION', 'x')])).toEqual([...log(1, 5), msg(6, 'GAME_ACTION', 'x'), echo]);
    expect(withTail([...log(1, 5), echo], [...log(1, 5), saved])).toEqual([...log(1, 5), saved]);
  });
  it('does not hide how far the page is', () => {
    expect(isBehind({ movedAt: 1, messageCounter: 4 }, { game: { movedAt: 1 }, messages: [...log(1, 5), echo] })).toBe(true);
  });
  it('is dropped when an answer replaces the log, which never goes back', () => {
    expect(laterLog([...log(1, 5), echo], log(1, 4))).toEqual(log(1, 5));
    expect(laterLog([...log(1, 5), echo], log(1, 6))).toEqual(log(1, 6));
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

describe('while the board runs out', () => {
  it('tells who called, but not the cards and the result', () => {
    const known = [...log(1, 4), msg(5, 'BOARD', 'Flop: 9s 3h Td.')];
    const call = msg(6, 'GAME_ACTION', 'Vex calls and is all in.');
    const rest = [msg(7, 'BOARD', 'Turn: Qs. River: 8c.'), msg(8, 'HAND_RESULT', 'Vex wins 900.')];
    expect(beforeRunOut(known, [...known, call, ...rest])).toEqual([...known, call]);
    expect(beforeRunOut(known, [...known, call])).toEqual([...known, call]);
  });
});
