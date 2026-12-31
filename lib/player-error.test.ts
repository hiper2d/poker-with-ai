import { afterEach, expect, it, vi } from 'vitest';
import { PlayerError, playerMessage } from './player-error';

afterEach(() => vi.unstubAllEnvs());

it('shows what was written for the player, after production has replaced the message', () => {
  const { digest } = new PlayerError('This table was opened on the paid tier.');
  const arrived = Object.assign(new Error('An error occurred in the Server Components render.'), { digest });
  expect(playerMessage(arrived)).toBe('This table was opened on the paid tier.');
});

it('keeps every other error private, and shows it in development only', () => {
  const error = Object.assign(new Error('key abc'), { digest: '123456' });
  for (const e of [error, 'x', null]) expect(playerMessage(e)).toMatch(/^Something went wrong/);
  vi.stubEnv('NODE_ENV', 'development');
  expect(playerMessage(error)).toBe('key abc');
});
