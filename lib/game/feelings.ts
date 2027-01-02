/**
 * Play styles and relations as they are stored. Both lanes move them (a pot in the game lane, words
 * in the chat lane), so they are only ever changed inside a transaction, from what is stored at that
 * moment, together with the lines in the log that say why. Server-only.
 */
import { writeMessages, type NewMessage } from '@/lib/actions/messages';
import { COLLECTIONS, db, stripUndefined } from '@/lib/firebase/server';
import type { StyleChange } from '@/lib/game/play-style';
import type { RelationChange } from '@/lib/game/relations';
import { withClaim } from '@/lib/game/word';
import { RECIPIENT_ALL, type Claim, type Game, type HandRecord } from '@/models/game';

export type Feelings = Pick<Game, 'playStyles' | 'relations'>;
export interface FeelingChanges {
  styles: StyleChange[];
  relations: RelationChange[];
  /** What somebody has just said about their cards. */
  claims?: Claim[];
  /** The hand that was just played, when seen cards have settled whose word was good, and what the log says about it. */
  proof?: { record: HandRecord; text: string };
}

/** The two fields after the changes, and what the log says about them. */
export function applyFeelings(game: Feelings & Pick<Game, 'handNumber'>, { styles, relations, proof }: FeelingChanges): { fields: Feelings; says: NewMessage[] } {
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
    says: [...styles.map((c) => line('PLAY_STYLE', c.text)), ...relations.map((c) => line('RELATION', c.text)), ...(proof ? [line('WORD', proof.text)] : [])],
  };
}

/** For a change outside a step of the game. `change` gets the game as it is now. Returns what is stored afterwards. */
export async function updateFeelings(gameId: string, change: (fresh: Game) => FeelingChanges): Promise<Feelings> {
  const ref = db.collection(COLLECTIONS.games).doc(gameId);
  return db.runTransaction(async (tx) => {
    const stored = (await tx.get(ref)).data() as Game | undefined;
    if (!stored) return {};
    const changes = change(stored);
    const claims = (changes.claims ?? []).reduce((all, claim) => withClaim({ claims: all }, claim), stored.claims ?? []);
    if (!changes.styles.length && !changes.relations.length && !changes.claims?.length && !changes.proof) return { playStyles: stored.playStyles, relations: stored.relations };
    const { fields, says } = applyFeelings(stored, changes);
    const { messageCounter } = writeMessages(tx, ref, stored, says);
    tx.update(ref, {
      ...fields,
      messageCounter,
      ...(changes.claims?.length ? { claims } : {}),
      ...(changes.proof ? { handHistory: stripUndefined([...stored.handHistory.slice(0, -1), changes.proof.record]) } : {}),
    });
    return fields;
  });
}
