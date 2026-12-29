import { describe, expect, it } from 'vitest';
import { isLocalPlay } from './mode';

const on = { NODE_ENV: 'development', POKER_LOCAL: '1' };

describe('isLocalPlay', () => {
  it('needs the switch in a development server', () => {
    expect(isLocalPlay(on)).toBe(true);
    expect(isLocalPlay({ NODE_ENV: 'development' })).toBe(false);
  });

  it('is off in production, on Vercel, and wherever the real database is configured', () => {
    expect(isLocalPlay({ ...on, NODE_ENV: 'production' })).toBe(false);
    expect(isLocalPlay({ ...on, NODE_ENV: 'test' })).toBe(false);
    expect(isLocalPlay({ ...on, NODE_ENV: undefined })).toBe(false);
    expect(isLocalPlay({ ...on, VERCEL: '1' })).toBe(false);
    expect(isLocalPlay({ ...on, FIREBASE_PROJECT_ID: 'real' })).toBe(false);
  });
});
