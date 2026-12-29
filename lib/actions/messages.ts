import type { DocumentData, DocumentReference, Transaction } from 'firebase-admin/firestore';
import { COLLECTIONS, db, stripUndefined } from '@/lib/firebase/server';
import type { GameMessage } from '@/models/game';
import { expiryDate, withoutExpiry } from '@/lib/game/ttl';

export type NewMessage = Omit<GameMessage, 'id' | 'timestamp'>;

/**
 * Write messages inside a transaction that has already read the game (`stored`), with the
 * werewolf-style ordered ids `000123-author-to-recipient`. Returns the new messageCounter,
 * which the caller writes with its own update of the game, and the ids.
 */
export function writeMessages(
  tx: Transaction,
  gameRef: DocumentReference,
  stored: DocumentData,
  messages: NewMessage[],
): { messageCounter: number; ids: string[] } {
  let messageCounter = (stored.messageCounter as number) ?? 0;
  // The game's own expiry, so the messages TTL policy deletes them with the game.
  const expireAt = expiryDate(stored.expireAt);
  const ids = messages.map((message) => {
    messageCounter += 1;
    const id = `${String(messageCounter).padStart(6, '0')}-${sanitize(message.authorName)}-to-${sanitize(message.recipientName)}`;
    tx.set(gameRef.collection('messages').doc(id), {
      ...stripUndefined({ ...message, id, timestamp: Date.now() }),
      ...(expireAt ? { expireAt } : {}),
    });
    return id;
  });
  return { messageCounter, ids };
}

/** Persist one message on its own. What a step of the game says goes through saveGame instead. */
export async function addMessageToGame(gameId: string, message: NewMessage): Promise<string> {
  const gameRef = db.collection(COLLECTIONS.games).doc(gameId);
  return db.runTransaction(async (tx) => {
    const stored = (await tx.get(gameRef)).data();
    if (!stored) throw new Error(`Game ${gameId} not found`);
    const { messageCounter, ids } = writeMessages(tx, gameRef, stored, [message]);
    tx.update(gameRef, { messageCounter });
    return ids[0];
  });
}

function sanitize(name: string): string {
  return name.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40);
}

/** All messages for a game, in counter order. Internal — callers handle authorization. */
export async function fetchMessages(gameId: string): Promise<GameMessage[]> {
  const snapshot = await db
    .collection(COLLECTIONS.games)
    .doc(gameId)
    .collection('messages')
    .orderBy('__name__')
    .get();
  return snapshot.docs.map((d) => withoutExpiry(d.data() as GameMessage));
}
