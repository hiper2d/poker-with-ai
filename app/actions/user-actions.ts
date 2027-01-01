'use server';

import { FieldValue } from 'firebase-admin/firestore';
import { auth } from '@/auth';
import { withSharers } from '@/lib/duplicates/check';
import { COLLECTIONS, db } from '@/lib/firebase/server';
import { getSpendLimits } from '@/lib/spend-guard';
import { freeSpentToday } from '@/lib/spend-limits';
import { formatPeriod, getSpendForPeriod } from '@/lib/spending';
import type { PlayerRecord } from '@/lib/game/record';
import { readRecord } from '@/lib/player-record';
import { USER_TIERS, coerceTier, type PokerUser, type UserProfile, type UserTier } from '@/models/user';

async function requireEmail(): Promise<string> {
  const session = await auth();
  if (!session?.user?.email) throw new Error('Not authenticated');
  return session.user.email;
}

export async function upsertUser(email: string, name: string | null): Promise<void> {
  const ref = db.collection(COLLECTIONS.users).doc(email);
  const snapshot = await ref.get();
  if (snapshot.exists) {
    const stored = snapshot.data() as Partial<PokerUser> & { apiKeys?: unknown };
    const update: Record<string, unknown> = { name };
    // Legacy cleanup (the retired 'api' tier): normalize the tier and drop stored keys —
    // everyone plays on platform keys now, so user keys must not linger in Firestore.
    if (stored.tier !== USER_TIERS.FREE && stored.tier !== USER_TIERS.PAID) {
      update.tier = USER_TIERS.FREE;
    }
    if (stored.apiKeys !== undefined) update.apiKeys = FieldValue.delete();
    await ref.update(update);
  } else {
    const user: PokerUser = { email, name, tier: 'free', createdAt: Date.now() };
    await ref.set(user);
  }
}

export async function getUserProfile(): Promise<UserProfile> {
  const email = await requireEmail();
  const snapshot = await db.collection(COLLECTIONS.users).doc(email).get();
  const user = snapshot.data() as Partial<PokerUser> | undefined;
  const [{ dailyUsd }, { others }] = await Promise.all([getSpendLimits(), withSharers(email)]);
  const now = Date.now();
  const spentToday = [user, ...others].reduce((sum, u) => sum + freeSpentToday(u, now), 0);
  return {
    email,
    name: user?.name ?? null,
    tier: coerceTier(user?.tier),
    balance: Number(user?.balance) || 0,
    monthlySpendUsd: getSpendForPeriod(user?.spendings, formatPeriod(Date.now())),
    freeDayUsed: dailyUsd > 0 ? Math.min(1, spentToday / dailyUsd) : 1,
    sharesFreePlay: others.length > 0,
  };
}

/**
 * Self-service tier switch. Both directions are free to take: the paid tier is gated on
 * balance at game creation, not here (topping up switches to paid on its own — see
 * addBalance).
 */
export async function updateUserTier(tier: UserTier): Promise<UserProfile> {
  const email = await requireEmail();
  if (tier !== USER_TIERS.FREE && tier !== USER_TIERS.PAID) throw new Error(`Unknown tier: ${tier}`);
  await db.collection(COLLECTIONS.users).doc(email).set({ tier }, { merge: true });
  return getUserProfile();
}

export interface ModelAccess {
  tier: UserTier;
}

/** The player's nights so far. Null before the first one is over, and for somebody who isn't signed in. */
export async function getMyRecord(): Promise<PlayerRecord | null> {
  const email = (await auth())?.user?.email;
  return email ? ((await readRecord(email)) ?? null) : null;
}

/** Client-safe view for model pickers. */
export async function getModelAccess(): Promise<ModelAccess> {
  const email = await requireEmail();
  const snapshot = await db.collection(COLLECTIONS.users).doc(email).get();
  return { tier: coerceTier(snapshot.data()?.tier) };
}

/**
 * Games created since 00:00 UTC today — the free tier's daily-limit counter, exposed for
 * the profile page. Filtered in memory over the owner's games (same as listGames) to
 * avoid needing a composite index on poker_games.
 */
export async function getGamesCreatedTodayCount(): Promise<number> {
  const email = await requireEmail();
  const startOfTodayUTC = new Date();
  startOfTodayUTC.setUTCHours(0, 0, 0, 0);
  const snapshot = await db.collection(COLLECTIONS.games).where('createdBy', '==', email).get();
  return snapshot.docs.filter((d) => (d.data().createdAt ?? 0) >= startOfTodayUTC.getTime()).length;
}
