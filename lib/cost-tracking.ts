/**
 * Usage recording and billing — werewolf's cost-tracking ported to poker collections.
 * Server-only (NOT 'use server': these move money).
 *
 * One Firestore transaction commits the user charge, the monthly-spending record, the
 * game's accumulated cost and a per-request stat doc together, so stats and money can
 * never disagree:
 * - Billing keys off the user's CURRENT tier read inside the transaction, so an
 *   upgrade-to-paid bills even games created on the free tier.
 * - Paid tier pays model cost + markup; an insufficient balance throws BEFORE any
 *   write, so we never record a cost we didn't charge.
 * - Free tier is never charged; the platform's cost lands in the player's day and month
 *   and in the pool all free players share, which is what lib/spend-guard.ts checks
 *   before the next call.
 *
 * Callers pass the in-memory Game so its usage totals can be synced with what the
 * transaction committed — play-actions saves the whole game doc afterwards, and a stale
 * in-memory copy would clobber the transaction's writes.
 *
 * Cost is never computed here: the library stamps `costUSD` (and `durationMs`) on the
 * TokenUsage every agent call returns, priced by the model's API name with cache tiers,
 * extended-context and peak-hour rules applied upstream.
 */
import { API_KEY_CONSTANTS, type TokenUsage } from '@hiper2d/ai-agents';
import { DEFAULT_IMAGE_MODEL } from '@hiper2d/ai-agents/images';
import { PAID_TIER_MARKUP } from '@/config/pricing';
import { findModelConfig, resolveModelId } from '@/config/models';
import { COLLECTIONS, db, FREE_POOL_DOC } from '@/lib/firebase/server';
import { PlayerError } from '@/lib/player-error';
import { addFreeDailySpend, applySpending, formatPeriod } from '@/lib/spending';
import type { Bot, Game, TokenUsageTotals } from '@/models/game';
import { USER_TIERS, coerceTier, type UserTier } from '@/models/user';
import { deductBalance, updateUserMonthlySpending } from '@/lib/user-balance';

const to6dp = (n: number): number => parseFloat((Number(n) || 0).toFixed(6));

const REQUEST_STATS_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days

interface StatContext {
  actor: 'bot' | 'gm' | 'screen' | 'judge' | 'image';
  botName?: string;
  /** For calls outside the model catalog (the content-screen judges), which carry their own key name. */
  apiKeyName?: string;
}

function buildRequestStatDoc(
  gameId: string,
  userEmail: string,
  billedTier: string,
  modelId: string,
  context: StatContext,
  usage: TokenUsage,
  costUsd: number,
  timestamp: number,
): Record<string, unknown> {
  const config = findModelConfig(modelId);
  return {
    gameId,
    userId: userEmail,
    tier: billedTier,
    actor: context.actor,
    ...(context.botName ? { botName: context.botName } : {}),
    modelId: resolveModelId(modelId),
    modelApiName: config?.modelApiName ?? modelId,
    apiKeyName: context.apiKeyName ?? config?.apiKeyName ?? 'unknown',
    thinkingEnabled: config?.hasThinking ?? false,
    inputTokens: usage.inputTokens,
    cachedInputTokens: usage.cachedInputTokens ?? 0,
    outputTokens: usage.outputTokens,
    reasoningTokens: usage.reasoningTokens ?? 0,
    costUsd,
    durationMs: usage.durationMs ?? 0,
    status: 'ok',
    createdAt: new Date(timestamp),
    expireAt: new Date(timestamp + REQUEST_STATS_TTL_MS),
  };
}

function addTotals(current: TokenUsageTotals | undefined, usage: TokenUsage, costUsd: number): TokenUsageTotals {
  return {
    inputTokens: (current?.inputTokens ?? 0) + usage.inputTokens,
    outputTokens: (current?.outputTokens ?? 0) + usage.outputTokens,
    costUsd: to6dp((current?.costUsd ?? 0) + costUsd),
  };
}

/**
 * Charge the user AND commit the game cost in a single transaction. `buildGameUpdate`
 * inspects the freshly-read game doc and returns the field map to write, or null to
 * abort cleanly (game/bot missing) without charging anything.
 */
async function commitUsageAtomically(
  game: Game,
  modelId: string,
  context: StatContext,
  usage: TokenUsage | undefined,
  buildGameUpdate: (fresh: Game) => Record<string, unknown> | null,
  syncInMemory: (game: Game, committed: Record<string, unknown>) => void,
): Promise<void> {
  if (!usage) return;
  const costUsd = to6dp(usage.costUSD);
  const timestamp = Date.now();

  const gameRef = db.collection(COLLECTIONS.games).doc(game.id);
  const userRef = db.collection(COLLECTIONS.users).doc(game.createdBy);
  // Pre-allocated so the write can join the transaction (refs can't be created inside).
  const statRef = db.collection(COLLECTIONS.requestStats).doc();
  const poolRef = db.collection(COLLECTIONS.ledgers).doc(FREE_POOL_DOC);

  let committedUpdate: Record<string, unknown> | null = null;
  await db.runTransaction(async (transaction) => {
    committedUpdate = null;
    // ---- all reads first (Firestore requires reads before writes) ----
    const gameSnap = await transaction.get(gameRef);
    const gameUpdate = gameSnap.exists ? buildGameUpdate(gameSnap.data() as Game) : null;

    const userSnap = await transaction.get(userRef);
    const poolSnap = await transaction.get(poolRef);
    const userData = userSnap.data() ?? {};
    // Bills by the user's tier NOW, not the game's creation tier; a stray legacy tier
    // string (the retired 'api') bills as free so its spend lands in a bucket.
    const billedTier = coerceTier(userData.tier);
    // The table was deleted while the model was thinking. The call still cost money, so it
    // counts against free play; a paid player isn't charged for a table that is gone.
    if (!gameUpdate && billedTier === USER_TIERS.PAID) return;

    let recordedAmount = costUsd;
    const userUpdate: Record<string, unknown> = {};
    if (billedTier === USER_TIERS.PAID && costUsd > 0) {
      const chargedAmount = to6dp(costUsd * (1 + PAID_TIER_MARKUP));
      const balance = Number(userData.balance) || 0;
      if (balance < chargedAmount) {
        throw new PlayerError('Insufficient balance. Please add funds on your profile page to continue playing.');
      }
      userUpdate.balance = to6dp(balance - chargedAmount);
      recordedAmount = chargedAmount;
    }
    userUpdate.spendings = applySpending(userData.spendings, formatPeriod(timestamp), recordedAmount, billedTier);
    if (billedTier === USER_TIERS.FREE) {
      userUpdate.dailySpend = addFreeDailySpend(userData.dailySpend, costUsd, timestamp);
    }

    // ---- writes ----
    if (userSnap.exists) {
      transaction.update(userRef, userUpdate);
    } else {
      transaction.set(userRef, userUpdate, { merge: true });
    }
    if (billedTier === USER_TIERS.FREE) {
      transaction.set(poolRef, { dailySpend: addFreeDailySpend(poolSnap.data()?.dailySpend, costUsd, timestamp) });
    }
    if (gameUpdate) transaction.update(gameRef, gameUpdate);
    transaction.set(
      statRef,
      buildRequestStatDoc(
        game.id, game.createdBy, billedTier, modelId, context,
        usage, costUsd, timestamp,
      ),
    );
    committedUpdate = gameUpdate;
  });

  // Sync the caller's in-memory game with what actually committed, so a later
  // whole-doc save writes the same numbers instead of older ones. Narrow, in-place
  // field updates only: replacing game.bots wholesale would detach the bot objects
  // callers still hold references to (and mutate after this returns).
  if (committedUpdate) syncInMemory(game, committedUpdate);
}

/** Record one bot model call: accumulate on the bot and the game, bill the owner. */
export async function recordBotUsage(
  game: Game,
  botName: string,
  modelId: string,
  usage: TokenUsage | undefined,
): Promise<void> {
  if (!usage) return;
  const costUsd = to6dp(usage.costUSD);
  await commitUsageAtomically(
    game,
    modelId,
    { actor: 'bot', botName },
    usage,
    (fresh) => {
      let botFound = false;
      const bots: Bot[] = fresh.bots.map((bot) => {
        if (bot.name !== botName) return bot;
        botFound = true;
        return { ...bot, tokenUsage: addTotals(bot.tokenUsage, usage, costUsd) };
      });
      if (!botFound) return null; // bot not in the game — abort without charging
      return { bots, totalGameCost: to6dp((fresh.totalGameCost ?? 0) + costUsd) };
    },
    (inMemory, committed) => {
      const bot = inMemory.bots.find((b) => b.name === botName);
      const committedBot = (committed.bots as Bot[]).find((b) => b.name === botName);
      if (bot && committedBot) bot.tokenUsage = committedBot.tokenUsage;
      inMemory.totalGameCost = committed.totalGameCost as number;
    },
  );
}

/** Record a GM-model call (dealer narration or the Pit Boss router). */
export async function recordGmUsage(
  game: Game,
  modelId: string,
  usage: TokenUsage | undefined,
): Promise<void> {
  if (!usage) return;
  const costUsd = to6dp(usage.costUSD);
  await commitUsageAtomically(
    game,
    modelId,
    { actor: 'gm' },
    usage,
    (fresh) => ({
      gameMasterTokenUsage: addTotals(fresh.gameMasterTokenUsage, usage, costUsd),
      totalGameCost: to6dp((fresh.totalGameCost ?? 0) + costUsd),
    }),
    (inMemory, committed) => {
      inMemory.gameMasterTokenUsage = committed.gameMasterTokenUsage as TokenUsageTotals;
      inMemory.totalGameCost = committed.totalGameCost as number;
    },
  );
}

/**
 * Record a call to a decision model: the content screen (lib/screen) or the judge of table talk
 * (lib/ai/judge.ts). It joins the game's running cost like any GM call, under its own actor so
 * the stats can tell them apart.
 */
export async function recordScreenUsage(
  game: Game,
  model: string,
  apiKeyName: string,
  usage: TokenUsage,
  actor: 'screen' | 'judge' = 'screen',
): Promise<void> {
  const costUsd = to6dp(usage.costUSD);
  await commitUsageAtomically(
    game,
    model,
    { actor, apiKeyName },
    usage,
    (fresh) => ({ totalGameCost: to6dp((fresh.totalGameCost ?? 0) + costUsd) }),
    (inMemory, committed) => {
      inMemory.totalGameCost = committed.totalGameCost as number;
    },
  );
}

/**
 * Record an image draw (portrait sheet + scene). Images bill as cost only — no tokens — and
 * join both the game total and its image share. Throws on an empty paid balance like every
 * other charge; the image pipeline catches it (the pictures already exist).
 */
export async function recordImageUsage(game: Game, costUSD: number): Promise<void> {
  if (!(costUSD > 0)) return;
  const costUsd = to6dp(costUSD);
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUSD: costUsd };
  await commitUsageAtomically(
    game,
    DEFAULT_IMAGE_MODEL,
    { actor: 'image', apiKeyName: API_KEY_CONSTANTS.GOOGLE },
    usage,
    (fresh) => ({
      totalGameCost: to6dp((fresh.totalGameCost ?? 0) + costUsd),
      totalImagesCost: to6dp((fresh.totalImagesCost ?? 0) + costUsd),
    }),
    (inMemory, committed) => {
      inMemory.totalGameCost = committed.totalGameCost as number;
      inMemory.totalImagesCost = committed.totalImagesCost as number;
    },
  );
}

/**
 * Bill a call made before the game doc exists (story generation, the preview screen) — the
 * one path outside the game transaction (werewolf does the same for previews): paid pays
 * cost + markup from balance, free records the platform's cost in the spending history.
 */
export async function chargeUsageOutsideGame(email: string, tier: UserTier, costUsd: number): Promise<void> {
  if (!(costUsd > 0)) return;
  if (tier === USER_TIERS.PAID) {
    const chargedAmount = to6dp(costUsd * (1 + PAID_TIER_MARKUP));
    const success = await deductBalance(email, chargedAmount);
    if (!success) {
      throw new PlayerError('Insufficient balance. Please add funds on your profile page before starting a game.');
    }
    // Record the billed amount (cost + markup), not the raw model cost, so paid
    // spending history matches what was actually charged.
    await updateUserMonthlySpending(email, chargedAmount, tier);
  } else {
    await updateUserMonthlySpending(email, costUsd, tier);
  }
}
