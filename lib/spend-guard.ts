/**
 * The gate in front of every model call. lib/ai/agent-factory.ts installs it as the library's
 * before-ask hook, so no text call can go around it, the library's own re-sends included. The
 * two kinds of call that are not agents ask here themselves: the pictures (lib/images) and the
 * content screen's callers. Server-only.
 *
 * It fails closed: when the ledgers cannot be read, the call is not made.
 */
import type { SpendLedger } from '@hiper2d/ai-agents';
import { sharedWith } from '@/lib/duplicates/check';
import { COLLECTIONS, db, FREE_POOL_DOC } from '@/lib/firebase/server';
import { logger } from '@/lib/logging/logger';
import { DEFAULT_SPEND_LIMITS, limitsFromConfig, reachedLimit, type SpendingUser, type SpendLimits } from '@/lib/spend-limits';
import { coerceTier, USER_TIERS } from '@/models/user';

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

/** Throws SpendLimitError when this player's next model call is not covered. */
export async function assertCanSpend(email: string | undefined): Promise<void> {
  if (!email) throw new Error('A model call without a player to bill');
  const [user, pool, limits] = await Promise.all([
    db.collection(COLLECTIONS.users).doc(email).get(),
    db.collection(COLLECTIONS.ledgers).doc(FREE_POOL_DOC).get(),
    getSpendLimits(),
  ]);
  const player = user.data() as SpendingUser | undefined;
  const others = coerceTier(player?.tier) === USER_TIERS.FREE ? await sharedWith(email) : [];
  const reached = reachedLimit(
    player,
    pool.data()?.dailySpend as Partial<SpendLedger> | undefined,
    limits,
    Date.now(),
    others,
  );
  if (!reached) return;
  logger.info('spend limit reached', { user: email, scope: reached.scope });
  throw reached;
}
