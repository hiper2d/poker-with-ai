import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { localDb } from '@/lib/local/memory-db';
import { isLocalPlay } from '@/lib/local/mode';

/**
 * Firebase Admin SDK — server-side only. A browser reads nothing from Firestore but its own view of a
 * shared table (`poker_views`, lib/watch-table.ts); everything else goes through server actions.
 */
function initAdmin() {
  if (getApps().length > 0) return getApps()[0];
  const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env;
  if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
    throw new Error('Missing FIREBASE_* env vars — see .env.example');
  }
  return initializeApp({
    credential: cert({
      projectId: FIREBASE_PROJECT_ID,
      clientEmail: FIREBASE_CLIENT_EMAIL,
      privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    }),
  });
}

export const db = isLocalPlay() ? localDb() : getFirestore(initAdmin());
try {
  // optional fields (action.amount, tableTalk) are legitimately undefined
  db.settings({ ignoreUndefinedProperties: true });
} catch {
  // settings() throws if already applied after first use (dev hot-reload) — safe to ignore
}

/**
 * This app shares the werewolf Firebase project. Only `config` is shared between the
 * two games; every other collection is poker-owned and carries the `poker_` prefix.
 */
/**
 * Firestore rejects `undefined` values and db.settings({ignoreUndefinedProperties}) cannot
 * be applied after first use (dev hot-reload). Strip undefined deterministically instead.
 */
export function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export const COLLECTIONS = {
  games: 'poker_games',
  users: 'poker_users',
  requestStats: 'poker_requestStats',
  stripeEvents: 'poker_stripeEvents',
  /** Running totals; FREE_POOL_DOC is what all free players spent today (lib/spend-limits.ts). */
  ledgers: 'poker_ledgers',
  screenCalls: 'poker_screenCalls',
  /** One browser each, for finding two accounts of one person (lib/duplicates/check.ts). */
  devices: 'poker_devices',
  /** Subcollection of a game: portraits, scenes and the kept sheet (lib/images/portraits.ts). */
  images: 'poker_images',
  /** Subcollection of a game: each bot's closed turns, hole cards included. Never sent to a client. */
  turns: 'poker_turns',
  /** What each person at a shared table may see: the only documents a browser reads itself (lib/live/views.ts). */
  views: 'poker_views',
  config: 'config',
} as const;

export const FREE_POOL_DOC = 'freePlay';
