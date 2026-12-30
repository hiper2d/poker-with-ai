/**
 * What free play may cost, as pure rules. A free player has a day's and a month's allowance,
 * and all free play of poker together has a day's pool of its own (Alex's numbers,
 * docs/redesign.md). Paid players have no allowance: their balance is the limit.
 *
 * lib/spend-guard.ts reads the ledgers and asks here before every model call;
 * lib/cost-tracking.ts writes them in the same transaction as the charge.
 */
import { evaluateBudget, ledgerSpend, periodKey, type BudgetVerdict, type SpendLedger } from '@hiper2d/ai-agents';
import { FREE_TIER_LIMITS } from '@/config/tiers';
import { PlayerError } from '@/lib/player-error';
import { normalizeSpendings } from '@/lib/spending';
import { coerceTier, USER_TIERS } from '@/models/user';

export interface SpendLimits {
  dailyUsd: number;
  monthlyUsd: number;
  /** All free players of poker together, per UTC day. */
  poolDailyUsd: number;
}

export const DEFAULT_SPEND_LIMITS: SpendLimits = {
  dailyUsd: FREE_TIER_LIMITS.DAILY_SPEND_USD,
  monthlyUsd: FREE_TIER_LIMITS.MONTHLY_SPEND_USD,
  poolDailyUsd: FREE_TIER_LIMITS.POOL_DAILY_SPEND_USD,
};

/**
 * The shared `config/limits` doc may lower a cap without a deploy, never raise one: a higher
 * number needs a commit. A missing or unreadable field means the default; 0 stops free play.
 */
export function limitsFromConfig(data: Record<string, unknown> | undefined | null): SpendLimits {
  const lowered = (value: unknown, cap: number): number =>
    typeof value === 'number' && value >= 0 ? Math.min(value, cap) : cap;
  return {
    dailyUsd: lowered(data?.pokerFreeDailySpendUSD, DEFAULT_SPEND_LIMITS.dailyUsd),
    monthlyUsd: lowered(data?.pokerFreeMonthlySpendUSD, DEFAULT_SPEND_LIMITS.monthlyUsd),
    poolDailyUsd: lowered(data?.pokerFreePoolDailySpendUSD, DEFAULT_SPEND_LIMITS.poolDailyUsd),
  };
}

export type LimitScope = 'day' | 'month' | 'pool' | 'balance';

/** A limit was reached. Nothing was sent to a provider, and no retry helps before `resetsAt`. */
export class SpendLimitError extends PlayerError {
  constructor(
    readonly scope: LimitScope,
    message: string,
    /** Epoch ms when free play opens again; absent for an empty balance. */
    readonly resetsAt?: number,
  ) {
    super(message);
    this.name = 'SpendLimitError';
  }
}

/** For a player whose accounts share the allowance: this one may have spent nothing itself. */
const SHARED_MESSAGES: Partial<Record<LimitScope, string>> = {
  day: "Your accounts share one day's free play, and it is used up. It starts again at midnight UTC.",
  month: "Your accounts share one month's free play, and it is used up. It starts again on the 1st.",
};

const MESSAGES: Record<Exclude<LimitScope, 'balance'>, string> = {
  day: "You have used up today's free play. It starts again at midnight UTC.",
  month: "You have used up this month's free play. It starts again on the 1st.",
  pool: 'Free play is used up for everyone today. It starts again at midnight UTC.',
};

export interface SpendingUser {
  tier?: unknown;
  balance?: unknown;
  spendings?: unknown[];
  dailySpend?: Partial<SpendLedger> | null;
}

export function freeSpentToday(user: SpendingUser | undefined, now: number): number {
  return ledgerSpend(user?.dailySpend, 'day', now, USER_TIERS.FREE);
}

function freeSpentThisMonth(user: SpendingUser | undefined, now: number): number {
  const month = periodKey(now, 'month');
  return normalizeSpendings(user?.spendings).find((r) => r.period === month)?.freeAmountUsd ?? 0;
}

/**
 * The limit that stops this player's next model call, or null when there is room. `others` are the
 * accounts that share this one's free allowance (lib/duplicates/check.ts).
 */
export function reachedLimit(
  user: SpendingUser | undefined,
  pool: Partial<SpendLedger> | undefined | null,
  limits: SpendLimits,
  now: number = Date.now(),
  others: SpendingUser[] = [],
): SpendLimitError | null {
  const all = (spent: typeof freeSpentToday) => [user, ...others].reduce((sum, u) => sum + spent(u, now), 0);
  if (coerceTier(user?.tier) === USER_TIERS.PAID) {
    return Number(user?.balance) > 0
      ? null
      : new SpendLimitError('balance', 'Your balance is empty. Add funds on your profile page to keep playing.');
  }
  // The longest wait first: "come back tomorrow" is wrong when the month is spent, too.
  const checks: [Exclude<LimitScope, 'balance'>, BudgetVerdict][] = [
    ['month', evaluateBudget(all(freeSpentThisMonth), { window: 'month', limitUSD: limits.monthlyUsd }, now)],
    ['day', evaluateBudget(all(freeSpentToday), { window: 'day', limitUSD: limits.dailyUsd }, now)],
    ['pool', evaluateBudget(ledgerSpend(pool, 'day', now, USER_TIERS.FREE), { window: 'day', limitUSD: limits.poolDailyUsd }, now)],
  ];
  for (const [scope, verdict] of checks) {
    if (!verdict.allowed) return new SpendLimitError(scope, (others.length && SHARED_MESSAGES[scope]) || MESSAGES[scope], verdict.resetsAt);
  }
  return null;
}

/** Why a table with several people stops: everybody on its bill has reached a limit. Every player reads it, so it is about nobody in particular. */
export function tableLimit(reached: SpendLimitError[]): SpendLimitError {
  const pool = reached.find((r) => r.scope === 'pool');
  if (pool && reached.every((r) => r.scope === 'pool')) return pool;
  const next = reached.filter((r) => r.resetsAt).sort((a, b) => a.resetsAt! - b.resetsAt!)[0];
  return new SpendLimitError(
    next?.scope ?? 'balance',
    `Nobody who shares the cost of this table has free play or balance left. It goes on when one of you adds funds${next ? ' or gets new free play' : ''}.`,
    next?.resetsAt,
  );
}
