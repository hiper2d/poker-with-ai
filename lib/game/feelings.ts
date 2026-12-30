/**
 * Play styles and relations as they are stored. Both lanes move them (a pot in the game lane, words
 * in the chat lane), so they are only ever changed inside a transaction, from what is stored at that
 * moment, together with the lines in the log that say why. Server-only.
 */
import { writeMessages, type NewMessage } from '@/lib/actions/messages';
import { COLLECTIONS, db, stripUndefined } from '@/lib/firebase/server';
import type { StyleChange } from '@/lib/game/play-style';
import type { RelationChange } from '@/lib/game/relations';
import { RECIPIENT_ALL, type Game } from '@/models/game';

export type Feelings = Pick<Game, 'playStyles' | 'relations'>;
export interface FeelingChanges {
  styles: StyleChange[];
  relations: RelationChange[];
}

/** The two fields after the changes, and what the log says about them. */
export function applyFeelings(game: Feelings & Pick<Game, 'handNumber'>, { styles, relations }: FeelingChanges): { fields: Feelings; says: NewMessage[] } {
  const playStyles = { ...game.playStyles };
  for (const { name, style, since, reason, talk, shown } of styles) {
    playStyles[name] = { style, since, reason, talk: talk ?? playStyles[name]?.talk, shown };
  }
  const edges = { ...game.relations };
  for (const { name, toward, relation, since, reason, talk } of relations) {
    edges[name] = { ...edges[name], [toward]: { relation, since, reason, talk: talk ?? edges[name]?.[toward]?.talk } };
  }
  const line = (messageType: NewMessage['messageType'], msg: string): NewMessage => ({
    recipientName: RECIPIENT_ALL, authorName: 'GM', msg, messageType, handNumber: game.handNumber,
  });
  return {
    fields: stripUndefined({ playStyles, relations: edges }),
    says: [...styles.map((c) => line('PLAY_STYLE', c.text)), ...relations.map((c) => line('RELATION', c.text))],
  };
}

/** For a change outside a step of the game. `change` gets the game as it is now. Returns what is stored afterwards. */
export async function updateFeelings(gameId: string, change: (fresh: Game) => FeelingChanges): Promise<Feelings> {
  const ref = db.collection(COLLECTIONS.games).doc(gameId);
  return db.runTransaction(async (tx) => {
    const stored = (await tx.get(ref)).data() as Game | undefined;
    if (!stored) return {};
    const changes = change(stored);
    if (!changes.styles.length && !changes.relations.length) return { playStyles: stored.playStyles, relations: stored.relations };
    const { fields, says } = applyFeelings(stored, changes);
    const { messageCounter } = writeMessages(tx, ref, stored, says);
    tx.update(ref, { ...fields, messageCounter });
    return fields;
  });
}
