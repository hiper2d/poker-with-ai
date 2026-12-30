/**
 * The gate in front of every model call. lib/ai/agent-factory.ts installs it as the library's
 * before-ask hook, so no text call can go around it, the library's own re-sends included. The
 * two kinds of call that are not agents ask here themselves: the pictures (lib/images) and the
 * content screen's callers. Server-only.
 *
 * It fails closed: when the ledgers cannot be read, the call is not made.
 */
import type { SpendLedger } from '@hiper2d/ai-agents';
import { withSharers } from '@/lib/duplicates/check';
import { isShared, onTheBill } from '@/lib/game/bill';
import { COLLECTIONS, db, FREE_POOL_DOC } from '@/lib/firebase/server';
import { logger } from '@/lib/logging/logger';
import { DEFAULT_SPEND_LIMITS, limitsFromConfig, reachedLimit, tableLimit, type SpendLimitError, type SpendLimits } from '@/lib/spend-limits';
import type { Game } from '@/models/game';

const CACHE_MS = 60_000;
let cache: { limits: SpendLimits; expiresAt: number } | null = null;

export async function getSpendLimits(): Promise<SpendLimits> {
  if (cache && cache.expiresAt > Date.now()) return cache.limits;
  let limits = DEFAULT_SPEND_LIMITS;
  try {
    limits = limitsFromConfig((await db.collection(COLLECTIONS.config).doc('limits').get()).data());
  } catch (error) {
    logger.warn('config/limits unreadable, the default spend limits apply', { error: String(error) });
  }
  cache = { limits, expiresAt: Date.now() + CACHE_MS };
  return limits;
}

async function limitOf(email: string): Promise<SpendLimitError | null> {
  const [{ user, others }, pool, limits] = await Promise.all([
    withSharers(email),
    db.collection(COLLECTIONS.ledgers).doc(FREE_POOL_DOC).get(),
    getSpendLimits(),
  ]);
  return reachedLimit(
    user,
    pool.data()?.dailySpend as Partial<SpendLedger> | undefined,
    limits,
    Date.now(),
    others,
  );
}

/** Throws SpendLimitError when this player's next model call is not covered. */
export async function assertCanSpend(email: string | undefined): Promise<void> {
  if (!email) throw new Error('A model call without a player to bill');
  const reached = await limitOf(email);
  if (!reached) return;
  logger.info('spend limit reached', { user: email, scope: reached.scope });
  throw reached;
}

/**
 * The check for a call that a table makes. Where several people play, everybody on the bill is looked
 * at (lib/game/bill.ts): who has nothing left is written down, so that the charge goes to the others, and
 * is back on the bill as soon as there is money again. It throws when nobody can pay.
 */
export async function assertTableCanPay(gameId: string | undefined, email: string | undefined): Promise<void> {
  const ref = gameId ? db.collection(COLLECTIONS.games).doc(gameId) : null;
  const game = (await ref?.get())?.data() as Game | undefined;
  if (!ref || !game || !isShared(game)) return assertCanSpend(email);
  const accounts = onTheBill(game);
  const limits = await Promise.all(accounts.map(limitOf));
  const broke = accounts.filter((_, i) => limits[i]);
  if ([...broke].sort().join() !== [...(game.noMoney ?? [])].sort().join()) await ref.update({ noMoney: broke });
  if (broke.length < accounts.length) return;
  const stop = tableLimit(limits.filter((l) => l !== null));
  logger.info('nobody at the table can pay', { gameId, scope: stop.scope });
  throw stop;
}
