/**
 * One model call per bot at a time (docs/redesign.md, section 5). Server-only.
 *
 * Both lanes, a second tab and later other players can want the same bot at once. Whoever calls
 * its model takes the bot's lease on the game document first. Everybody else finds it taken,
 * does nothing and comes back. A lease runs out by itself, so a crashed call blocks nobody for
 * long, and a call that outlived its lease must not save its answer.
 */
import { COLLECTIONS, db } from '@/lib/firebase/server';
import type { Bot, Game } from '@/models/game';

/** Longer than a call can take: the library's 60 s timeout, one re-send, and the saving. */
export const LEASE_MS = 150_000;

export interface Lease {
  token: string;
  until: number;
}

/** The call took longer than its lease, and somebody else may have answered since. */
export class LeaseLostError extends Error {}

export const WAITING = Symbol('waiting for the bot');

/** By seat order, not by name: a name may hold a dot, which Firestore reads as a path. */
const leaseField = (game: Game, bot: Bot): string => `leases.b${game.bots.findIndex((b) => b.name === bot.name)}`;

/**
 * Runs `work` while holding the bot's lease, or returns WAITING when somebody else has it or the
 * step was done meanwhile (`stillDue` looks at the game as it is now). `bot` is brought up to
 * date first. `work` calls `check` after its model call, before it saves anything.
 */
export async function withLease<T>(
  game: Game,
  bot: Bot,
  stillDue: (fresh: Game) => boolean,
  work: (check: () => Promise<void>) => Promise<T>,
  now: () => number = Date.now,
): Promise<T | typeof WAITING> {
  const ref = db.collection(COLLECTIONS.games).doc(game.id);
  const field = leaseField(game, bot);
  const key = field.split('.')[1];
  const token = crypto.randomUUID();

  const fresh = await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data() as Game | undefined;
    const held = current?.leases?.[key];
    if (!current || (held && held.until > now()) || !stillDue(current)) return null;
    tx.update(ref, { [field]: { token, until: now() + LEASE_MS } satisfies Lease });
    return current;
  });
  if (!fresh) return WAITING;
  Object.assign(bot, fresh.bots.find((b) => b.name === bot.name));

  const mine = async (): Promise<boolean> => {
    const lease = ((await ref.get()).data() as Game | undefined)?.leases?.[key];
    return lease?.token === token && lease.until > now();
  };
  try {
    return await work(async () => {
      if (!(await mine())) throw new LeaseLostError(`The lease on ${bot.name} ran out`);
    });
  } catch (error) {
    if (error instanceof LeaseLostError) return WAITING;
    throw error;
  } finally {
    await db.runTransaction(async (tx) => {
      const lease = ((await tx.get(ref)).data() as Game | undefined)?.leases?.[key];
      if (lease?.token === token) tx.update(ref, { [field]: null });
    });
  }
}
