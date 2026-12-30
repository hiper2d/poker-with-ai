'use server';

import { createHash, randomBytes } from 'node:crypto';
import { auth } from '@/auth';
import { INVITES_OPEN } from '@/config/game';
import { gameAction } from '@/lib/actions/game-action';
import { fetchMessages, writeMessages } from '@/lib/actions/messages';
import { getTierAndKeys } from '@/lib/api-keys';
import { assertDeviceSeen } from '@/lib/duplicates/check';
import { COLLECTIONS, db, stripUndefined } from '@/lib/firebase/server';
import { freePlaces, joinProblem, sitDown } from '@/lib/game/join';
import { belongsTo, seatOf, viewGame } from '@/lib/game/players';
import { logger } from '@/lib/logging/logger';
import { PlayerError } from '@/lib/player-error';
import { screenHumanInput } from '@/lib/screen/screen';
import { RECIPIENT_ALL, type Game, type GameMessage } from '@/models/game';
import { USER_TIERS } from '@/models/user';

/** The path of the host's invite link. A new link makes the old one useless. */
export const inviteLink = gameAction('inviteLink', {}, async ({ game }, renew: boolean = false): Promise<string> => {
  if (!INVITES_OPEN) throw new Error('Invites are not open yet');
  const token = (!renew && game.invite) || randomBytes(12).toString('base64url');
  if (token !== game.invite) await db.collection(COLLECTIONS.games).doc(game.id).update({ invite: token });
  return `/games/${encodeURIComponent(game.id)}/join?key=${token}`;
});

/** What somebody with a link sees before sitting down. No cards, no emails. */
export interface OpenTable {
  theme: string;
  scene: string;
  host: string;
  hand: number;
  places: { name: string; story: string; chips: number }[];
  /** Their share of the cost comes from a balance, not from free play. */
  paid: boolean;
  /** Set when they already sit here. */
  seated: boolean;
}

async function invited(gameId: string, key: string): Promise<{ email: string; game: Game } | null> {
  const email = (await auth())?.user?.email;
  if (!INVITES_OPEN || !email || typeof key !== 'string' || !key) return null;
  const game = (await db.collection(COLLECTIONS.games).doc(gameId).get()).data() as Game | undefined;
  return game?.invite === key ? { email, game } : null;
}

/** Null for a wrong or old link: which of the two is nobody's business. */
export async function tableToJoin(gameId: string, key: string): Promise<OpenTable | null> {
  const found = await invited(gameId, key);
  if (!found) return null;
  const { email, game } = found;
  return {
    theme: game.theme,
    scene: game.scene,
    host: seatOf(game, game.createdBy)?.name ?? '',
    hand: game.handNumber,
    places: freePlaces(game).map((name) => ({
      name,
      story: game.bots.find((b) => b.name === name)?.story ?? '',
      chips: game.seats.find((s) => s.name === name)!.stack,
    })),
    paid: (await getTierAndKeys(email)).tier === USER_TIERS.PAID,
    seated: belongsTo(game, email),
  };
}

/** Sit down in a character's place. Returns what stands in the way, or null when it worked. */
export async function joinTable(gameId: string, key: string, wanted: { name: string; place: string }): Promise<string | null> {
  const found = await invited(gameId, key);
  if (!found) return 'This invite is not valid any more. Ask your friend for a new one.';
  const { email, game } = found;
  const who = { email, name: String(wanted.name).trim(), place: String(wanted.place) };
  const early = joinProblem(game, who);
  if (early) return early;

  const { tier, apiKeys } = await getTierAndKeys(email);
  // A guest's free play pays for a part of the table, so it needs the same check as a table of their own.
  if (tier === USER_TIERS.FREE) {
    try {
      await assertDeviceSeen(email);
    } catch (error) {
      if (error instanceof PlayerError) return error.message;
      throw error;
    }
  }
  // The name goes into every character's prompt.
  const screen = await screenHumanInput({ source: 'preview', text: `Player name: ${who.name}`, userEmail: email, apiKeys, tier });
  if (screen.blocked) return screen.message ?? 'This name can\'t be used here. Please pick another one.';

  const ref = db.collection(COLLECTIONS.games).doc(gameId);
  const problem = await db.runTransaction(async (tx) => {
    const now = (await tx.get(ref)).data() as Game | undefined;
    if (!now || now.invite !== key) return 'This invite is not valid any more. Ask your friend for a new one.';
    const late = joinProblem(now, who);
    if (late) return late;
    const chips = now.seats.find((s) => s.name === who.place)!.stack.toLocaleString('en-US');
    const { messageCounter } = writeMessages(tx, ref, now, [{
      recipientName: RECIPIENT_ALL, authorName: 'GM', messageType: 'GAME_ACTION', handNumber: now.handNumber,
      msg: `${who.name} sits down in the place of ${who.place}, with ${chips} chips.`,
    }]);
    tx.update(ref, { ...stripUndefined(sitDown(now, who)), messageCounter });
    return null;
  });
  if (!problem) logger.info('a player joined', { gameId });
  return problem;
}

export interface TableNow {
  game: Game;
  messages: GameMessage[];
  /** Say it next time, and nothing comes back until something has changed. */
  mark: string;
}

/** The table as this player sees it, when it differs from what they have seen; 'gone' when the host has deleted it. For `watchTable`. */
export async function tableNow(gameId: string, seen: string): Promise<TableNow | 'gone' | null> {
  const email = (await auth())?.user?.email;
  if (!INVITES_OPEN || !email) return null;
  const stored = (await db.collection(COLLECTIONS.games).doc(gameId).get()).data() as Game | undefined;
  if (!stored) return 'gone';
  if (!belongsTo(stored, email)) return null;
  const game = viewGame(stored, email);
  const mark = createHash('sha256').update(JSON.stringify([game, stored.messageCounter])).digest('base64url');
  return mark === seen ? null : { game, messages: await fetchMessages(gameId), mark };
}
