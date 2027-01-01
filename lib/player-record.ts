/** Server only: the record of a player's nights on their own poker_users document. The rules are in lib/game/record.ts. */
import { COLLECTIONS, db, stripUndefined } from '@/lib/firebase/server';
import { finalPlace } from '@/lib/game/result-view';
import { nightEntry, withNight, type PlayerRecord } from '@/lib/game/record';
import { playerOf } from '@/lib/game/players';
import { logger } from '@/lib/logging/logger';
import type { Game, GameMessage } from '@/models/game';

export async function readRecord(email: string): Promise<PlayerRecord | undefined> {
  return (await db.collection(COLLECTIONS.users).doc(email).get()).data()?.record as PlayerRecord | undefined;
}

/** After a settled hand: counts the night of every person it was the last hand for. A failure costs a line in a record, never the game. */
export async function recordNights(game: Game, messages: GameMessage[]): Promise<void> {
  const done = game.seats.filter((s) => s.isHuman && (s.eliminatedInHand === game.handNumber || finalPlace(game, s.name) === 1));
  await Promise.all(done.map(async (seat) => {
    const email = playerOf(game, seat)!;
    try {
      const entry = nightEntry(game, messages, email, Date.now());
      if (!entry) return;
      const ref = db.collection(COLLECTIONS.users).doc(email);
      await db.runTransaction(async (tx) => {
        const stored = (await tx.get(ref)).data()?.record as PlayerRecord | undefined;
        const record = withNight(stored, entry);
        if (record !== stored) tx.set(ref, { record: stripUndefined(record) }, { merge: true });
      });
    } catch (error) {
      logger.error('a night was not recorded', { gameId: game.id, user: email, error: String(error) });
    }
  }));
}
