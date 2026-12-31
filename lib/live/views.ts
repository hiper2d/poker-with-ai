/**
 * The views that browsers listen to (docs/plan-multiplayer.md): one document per person at a shared table,
 * cut by `viewGame` to what that person may see. The game itself is never readable by a browser. Server only.
 */
import { createHash } from 'node:crypto';
import { after } from 'next/server';
import { COLLECTIONS, db } from '@/lib/firebase/server';
import { isShared } from '@/lib/game/bill';
import { TAIL, viewId, type StoredView } from '@/lib/game/live-view';
import { playerOf, viewGame } from '@/lib/game/players';
import { expiryDate, withoutExpiry } from '@/lib/game/ttl';
import { logger } from '@/lib/logging/logger';
import type { Game, GameMessage } from '@/models/game';

/**
 * Who a browser is for Firebase. A hash, because it stands in document names. The prefix keeps it apart from
 * Werewolf's ids in the same project: a pass from here opens nothing there.
 */
export const uidOf = (email: string): string =>
  `poker_${createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 40)}`;

/** Everybody with an account at the table, the host included. */
const people = (game: Game): string[] => [
  ...new Set([game.createdBy, ...game.seats.flatMap((s) => playerOf(game, s) ?? [])]),
];

/**
 * Write everybody's view of the game as it is stored now. One transaction reads the game and writes the views, so
 * of two that run at once the later one never leaves an older table behind. A view that didn't change is not written.
 */
export async function writeViews(gameId: string): Promise<void> {
  const ref = db.collection(COLLECTIONS.games).doc(gameId);
  await db.runTransaction(async (tx) => {
    const game = (await tx.get(ref)).data() as (Game & { expireAt?: unknown }) | undefined;
    if (!game || !isShared(game)) return;
    const from = String(Math.max(1, (game.messageCounter ?? 0) - TAIL + 1)).padStart(6, '0');
    const tail = await tx.get(ref.collection('messages').orderBy('__name__').startAt(from));
    const messages = JSON.stringify(tail.docs.map((d) => withoutExpiry(d.data() as GameMessage)));
    const seats = people(game).map((email) => ({ email, uid: uidOf(email) }));
    const refs = seats.map(({ uid }) => db.collection(COLLECTIONS.views).doc(viewId(gameId, uid)));
    const old = await Promise.all(refs.map((r) => tx.get(r)));
    const expireAt = expiryDate(game.expireAt);
    seats.forEach(({ email, uid }, i) => {
      const view = JSON.stringify(viewGame(game, email));
      const mark = createHash('sha256').update(view).update(messages).digest('base64url');
      if (old[i].data()?.mark === mark) return;
      tx.set(refs[i], { uid, gameId, game: view, messages, mark, ...(expireAt ? { expireAt } : {}) } satisfies StoredView & { expireAt?: Date });
    });
  });
}

/** After the answer is sent, so nobody waits for the others' views. A failure costs them one step, never the action. */
export function publishViews(gameId: string): void {
  after(() => writeViews(gameId).catch((error) => logger.warn('could not write the live views', { gameId, error: String(error) })));
}

/** The table is deleted. The pages that listen hear of it. */
export async function deleteViews(gameId: string): Promise<void> {
  const views = await db.collection(COLLECTIONS.views).where('gameId', '==', gameId).get();
  await Promise.all(views.docs.map((d) => d.ref.delete()));
}
