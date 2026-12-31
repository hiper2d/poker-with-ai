/**
 * Reading and writing what belongs to one bot. Server-only.
 *
 * Both lanes work on bots at the same time, so a bot is never written back from a game that was
 * read earlier: `updateBot` changes one bot inside a transaction, and `saveGame` leaves `bots`
 * alone. Closed turns are in a subcollection no client-facing code reads, because their tails
 * hold hole cards.
 */
import type { DocumentData, Transaction } from 'firebase-admin/firestore';
import { writeMessages, type NewMessage } from '@/lib/actions/messages';
import type { BotTurnRecord } from '@/lib/ai/context/history';
import { COLLECTIONS, db } from '@/lib/firebase/server';
import { expiryDate } from '@/lib/game/ttl';
import type { Bot, ChatEvent, Game } from '@/models/game';

const gameRef = (gameId: string) => db.collection(COLLECTIONS.games).doc(gameId);

export async function fetchTurns(gameId: string, bot: Bot): Promise<BotTurnRecord[]> {
  const snapshot = await gameRef(gameId).collection(COLLECTIONS.turns).where('bot', '==', bot.name).get();
  return snapshot.docs.map((d) => d.data() as BotTurnRecord);
}

/** Close a bot's turn inside a transaction that has already read the game (`stored`), with what it did in the same one. */
export function writeTurn(tx: Transaction, gameId: string, stored: DocumentData, turn: BotTurnRecord): void {
  const expireAt = expiryDate(stored.expireAt);
  tx.set(gameRef(gameId).collection(COLLECTIONS.turns).doc(), { ...turn, ...(expireAt ? { expireAt } : {}) });
}

/**
 * A queued speaker is done: its words, its closed turn and its place in the queue, all or nothing. When the request
 * dies before, the speaker is still at the head and speaks again. Without words (nothing speakable came) the
 * queue moves on silently. Returns what is left of the queue.
 */
export async function saveSpoken(gameId: string, turn: BotTurnRecord, message: NewMessage | null): Promise<ChatEvent[]> {
  const ref = gameRef(gameId);
  return db.runTransaction(async (tx) => {
    const stored = (await tx.get(ref)).data() as Game | undefined;
    if (!stored) throw new Error(`Game ${gameId} not found`);
    const chatQueue = (stored.chatQueue ?? []).slice(1);
    const { messageCounter } = writeMessages(tx, ref, stored, message ? [message] : []);
    writeTurn(tx, gameId, stored, turn);
    tx.update(ref, { chatQueue, messageCounter });
    return chatQueue;
  });
}

/** Change one bot. `change` gets it as it is now and returns null to leave it. */
export async function updateBot(gameId: string, name: string, change: (bot: Bot) => Partial<Bot> | null): Promise<Bot[] | null> {
  return db.runTransaction(async (tx) => {
    const game = (await tx.get(gameRef(gameId))).data() as Game | undefined;
    const bot = game?.bots.find((b) => b.name === name);
    const patch = bot && change(bot);
    if (!game || !patch) return null;
    const bots = game.bots.map((b) => (b.name === name ? { ...b, ...patch } : b));
    tx.update(gameRef(gameId), { bots });
    return bots;
  });
}
