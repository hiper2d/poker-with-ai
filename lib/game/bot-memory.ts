/**
 * Reading and writing what belongs to one bot. Server-only.
 *
 * Both lanes work on bots at the same time, so a bot is never written back from a game that was
 * read earlier: `updateBot` changes one bot inside a transaction, and `saveGame` leaves `bots`
 * alone. Closed turns are in a subcollection no client-facing code reads, because their tails
 * hold hole cards.
 */
import type { BotTurnRecord } from '@/lib/ai/context/history';
import { COLLECTIONS, db } from '@/lib/firebase/server';
import { expiryDate } from '@/lib/game/ttl';
import type { Bot, Game } from '@/models/game';

const gameRef = (gameId: string) => db.collection(COLLECTIONS.games).doc(gameId);

export async function fetchTurns(gameId: string, bot: Bot): Promise<BotTurnRecord[]> {
  const snapshot = await gameRef(gameId).collection(COLLECTIONS.turns).where('bot', '==', bot.name).get();
  return snapshot.docs.map((d) => d.data() as BotTurnRecord);
}

export async function saveTurn(gameId: string, turn: BotTurnRecord): Promise<void> {
  const game = await gameRef(gameId).get();
  const expireAt = expiryDate(game.data()?.expireAt);
  await gameRef(gameId).collection(COLLECTIONS.turns).add({ ...turn, ...(expireAt ? { expireAt } : {}) });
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
