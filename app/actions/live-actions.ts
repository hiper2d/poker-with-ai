'use server';

import { auth } from '@/auth';
import { INVITES_OPEN } from '@/config/game';
import { COLLECTIONS, db } from '@/lib/firebase/server';
import { viewId, type StoredView } from '@/lib/game/live-view';
import { uidOf } from '@/lib/live/views';
import { isLocalPlay } from '@/lib/local/mode';
import { logger } from '@/lib/logging/logger';

/**
 * The browser's pass to its own views in Firestore, which knows nothing of the sign-in here. Null when there
 * is none to give (local play has no Firebase): the page then asks the server instead of listening.
 */
export async function livePass(): Promise<{ token: string; uid: string } | null> {
  const email = (await auth())?.user?.email;
  if (!INVITES_OPEN || !email || isLocalPlay()) return null;
  try {
    const { getAuth } = await import('firebase-admin/auth');
    const uid = uidOf(email);
    return { token: await getAuth().createCustomToken(uid), uid };
  } catch (error) {
    logger.error('no pass for the live views', { error: String(error) });
    return null;
  }
}

/** The player's own view, for a page that can't listen. Null when it has seen this one, 'none' when there isn't any. */
export async function myView(gameId: string, seen: string): Promise<Pick<StoredView, 'game' | 'messages' | 'mark'> | 'none' | null> {
  const email = (await auth())?.user?.email;
  if (!INVITES_OPEN || !email) return null;
  const view = (await db.collection(COLLECTIONS.views).doc(viewId(gameId, uidOf(email))).get()).data() as StoredView | undefined;
  if (!view) return 'none';
  return view.mark === seen ? null : { game: view.game, messages: view.messages, mark: view.mark };
}
