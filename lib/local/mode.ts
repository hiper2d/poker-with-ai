/**
 * Local play: the whole game with no key, no database and no sign-in, for developing where none
 * of them exist. `POKER_LOCAL=1 npm run dev` switches it on.
 *
 * It can never run in production: `next build` and `next start` force NODE_ENV to production,
 * Vercel always sets VERCEL, and a machine that has the real database configured gets the real
 * database. All four conditions have to hold, and mode.test.ts pins each of them.
 */
export function isLocalPlay(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === 'development' && env.POKER_LOCAL === '1' && !env.VERCEL && !env.FIREBASE_PROJECT_ID;
}

/** Who sits at the keyboard in local play. */
export const LOCAL_USER = { email: 'player@local.test', name: 'Local Player' };

/** With the cookie `local-player=Rita` a browser is somebody else, to try a table with two people. */
export const localUser = (name: string | undefined) => (name && /^\w{1,20}$/.test(name) ? { email: `${name.toLowerCase()}@local.test`, name } : LOCAL_USER);
