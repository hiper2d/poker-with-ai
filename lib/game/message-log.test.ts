import { describe, expect, it } from 'vitest';
import { estimateTokens, messageCounterOf } from './message-log';
import { msg } from './test-fixtures';

describe('message log', () => {
  it('parses the counter prefix and tolerates missing ids', () => {
    expect(messageCounterOf(msg(123, 'TABLE_TALK', 'hi'))).toBe(123);
    expect(messageCounterOf({ ...msg(1, 'TABLE_TALK', 'hi'), id: undefined })).toBe(0);
  });

  it('counts tokens with the chars/4 heuristic', () => {
    expect(estimateTokens('abcdefgh')).toBe(2);
    expect(estimateTokens('')).toBe(0);
  });
});
