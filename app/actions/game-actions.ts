'use server';

import { firstTip } from '@/lib/game/signs';
import { startingStyles, STYLE_REASON_MAX_LENGTH } from '@/lib/game/play-style';
import { RELATION_REASON_MAX_LENGTH, STARTING_RELATIONS_MAX, startingRelations } from '@/lib/game/relations';
import { auth } from '@/auth';
import { GAME_CONFIG } from '@/config/game';
import { createAgent } from '@/lib/ai/agent-factory';
import {
  buildStoryGenSystemPrompt,
  buildStoryGenUserPrompt,
  StoryGenSchema,
} from '@/lib/ai/prompts/story-gen';
import { addMessageToGame } from '@/lib/actions/messages';
import { assertCanSpend } from '@/lib/spend-guard';
import { PlayerError } from '@/lib/player-error';
import { logger } from '@/lib/logging/logger';
import { shuffle } from '@/lib/engine/deck';
import { COLLECTIONS, db, stripUndefined } from '@/lib/firebase/server';
import { assertDeviceSeen } from '@/lib/duplicates/check';
import { deleteViews } from '@/lib/live/views';
import { belongsTo, viewGame } from '@/lib/game/players';
import { rematchOf, rematchProblem } from '@/lib/game/rematch';
import { heardOf, reputationOf } from '@/lib/game/record';
import { readRecord } from '@/lib/player-record';
import { gameExpiry, withoutExpiry } from '@/lib/game/ttl';
import type { Bot, Game, GameMessage, Seat } from '@/models/game';
import { GAME_STATES, RECIPIENT_ALL } from '@/models/game';
import type { GamePreview, GamePreviewInput } from '@/models/preview';
import { getTierAndKeys } from '@/lib/api-keys';
import { allowedCast, dealModels, validateModelUsageForTier } from '@/lib/model-access';
import { FREE_TIER_LIMITS } from '@/config/tiers';
import { configureStoryAgent } from '@/config/models';
import { getUserBalance } from '@/lib/user-balance';
import { chargeUsageOutsideGame } from '@/lib/cost-tracking';
import { ART_STYLE_SET_ASIDE_MESSAGE, screenArtStyle, screenCast, screenHumanInput } from '@/lib/screen/screen';
import { sanitizeArtStyle } from '@/lib/images/art-style';
import { copyImages, runPortraitGeneration } from '@/lib/images/portraits';
import { after } from 'next/server';
import { USER_TIERS, type UserTier } from '@/models/user';

/** Appearance text goes verbatim into the portrait prompt; keep it to a short description. */
const VISUAL_DESCRIPTION_MAX_LENGTH = 400;

async function requireEmail(): Promise<string> {
  const session = await auth();
  if (!session?.user?.email) throw new Error('Not authenticated');
  return session.user.email;
}

/**
 * Tier gates before any tokens are spent (werewolf's game-creation gates):
 * - paid: a positive balance — every model call after this bills against it.
 * - free: at most FREE_TIER_LIMITS.GAMES_PER_CALENDAR_DAY games since 00:00 UTC.
 * - both: room in the spending limits (lib/spend-guard.ts).
 */
/** `checked`: false for the page's own question, which comes before the browser has been looked at. */
async function assertTierAllowsNewGame(email: string, tier: UserTier, checked = true): Promise<void> {
  if (tier === USER_TIERS.PAID) {
    const balance = await getUserBalance(email);
    if (balance <= 0) {
      throw new PlayerError(
        'Insufficient balance. Please add funds on your profile page before starting a game.',
      );
    }
    return;
  }
  await assertCanSpend(email);
  if (checked) await assertDeviceSeen(email);
  const startOfTodayUTC = new Date();
  startOfTodayUTC.setUTCHours(0, 0, 0, 0);
  const snapshot = await db.collection(COLLECTIONS.games).where('createdBy', '==', email).get();
  const today = snapshot.docs.filter(
    (d) => (d.data().createdAt ?? 0) >= startOfTodayUTC.getTime(),
  ).length;
  if (today >= FREE_TIER_LIMITS.GAMES_PER_CALENDAR_DAY) {
    throw new PlayerError(
      `Free tier limit reached: you can create up to ${FREE_TIER_LIMITS.GAMES_PER_CALENDAR_DAY} games per day. Please try again tomorrow or add funds on your profile page.`,
    );
  }
}

/** Why this player can't open a table right now, for the page to say before the form is filled in. */
export async function newTableProblem(): Promise<string | null> {
  const email = await requireEmail();
  const { tier } = await getTierAndKeys(email);
  try {
    await assertTierAllowsNewGame(email, tier, false);
    return null;
  } catch (error) {
    if (error instanceof PlayerError) return error.message;
    throw error;
  }
}

/** What the form gets back. A thrown message never reaches the player in production, this does. */
export type Answer<T> = { ok: true; value: T } | { ok: false; message: string };

async function answer<T>(action: string, fallback: string, run: () => Promise<T>): Promise<Answer<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    if (error instanceof PlayerError) return { ok: false, message: error.message };
    logger.error('action failed', { action, error: String(error) });
    return { ok: false, message: fallback };
  }
}

export async function previewGame(input: GamePreviewInput): Promise<Answer<GamePreview>> {
  return answer(
    'previewGame',
    'The game master did not come back with a story. Deal again, or pick another model for it.',
    () => dealPreview(input),
  );
}

async function dealPreview(input: GamePreviewInput): Promise<GamePreview> {
  const email = await requireEmail();
  validateInput(input);
  const { tier, apiKeys } = await getTierAndKeys(email);
  const botCount = input.playerCount - 1;

  await assertTierAllowsNewGame(email, tier);
  // Deal first so tier violations surface before we spend tokens on story generation.
  const dealt = dealModels(input.botModelIds, botCount, tier, input.gmModelId);
  validateModelUsageForTier(tier, input.gmModelId, dealt);

  // Before any story token: the name and theme go into the story prompt verbatim, and the art
  // style into every image prompt. An undrawable style is set aside, not rejected.
  const artStyle = sanitizeArtStyle(input.artStyle);
  const screen = await screenHumanInput({
    source: 'preview',
    text: [
      `Player name: ${input.humanPlayerName.trim()}`,
      `Theme: ${input.theme.trim()}`,
      ...(artStyle ? [`Art style: ${artStyle}`] : []),
    ].join('\n'),
    userEmail: email,
    apiKeys,
    tier,
  });
  if (screen.blocked) throw new PlayerError(screen.message ?? 'This text can\'t be sent to the AI players. Please rephrase it.');
  const artStyleNotice = artStyle && screen.imageUnsafe ? ART_STYLE_SET_ASIDE_MESSAGE : undefined;

  const gm = createAgent('GM', buildStoryGenSystemPrompt(), input.gmModelId, apiKeys, { userId: email });
  configureStoryAgent(gm);
  const [story, , usage] = await gm.askWithZodSchema(StoryGenSchema, [
    { role: 'user', content: buildStoryGenUserPrompt(input.theme, input.humanPlayerName, botCount) },
  ]);
  if (usage) await chargeUsageOutsideGame(email, tier, usage.costUSD);

  // Models sometimes deal the human's own character into `players` despite the prompt, or
  // repeat a name. Either would seat two players under one name, so drop them here — and if
  // that leaves the table short, say so instead of quietly opening a smaller game.
  const seen = new Set<string>([input.humanPlayerName.trim().toLowerCase()]);
  const rivals = story.players.filter((p) => {
    const key = p.name.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (rivals.length < botCount) {
    throw new PlayerError(
      `The story generator dealt only ${rivals.length} of ${botCount} rival characters (it named you as one, or repeated a name). Deal again.`,
    );
  }

  const characters = rivals.slice(0, botCount).map((p, i) => ({
    ...p,
    modelId: dealt[i % dealt.length],
  }));
  return { scene: story.scene, characters, ...(artStyleNotice ? { artStyleNotice } : {}) };
}

export async function createGame(input: GamePreviewInput, preview: GamePreview): Promise<Answer<string>> {
  return answer('createGame', 'The table could not be opened. Try again in a moment.', () => openTable(input, preview));
}

async function openTable(input: GamePreviewInput, preview: GamePreview): Promise<string> {
  const email = await requireEmail();
  validateInput(input);
  const { tier, apiKeys } = await getTierAndKeys(email);
  await assertTierAllowsNewGame(email, tier);
  validateModelUsageForTier(
    tier,
    input.gmModelId,
    preview.characters.map((c) => c.modelId),
  );

  // Everything on the preview is editable after it was screened, and the art style may have been
  // retyped: judge what is actually submitted. A cast past the picture bar keeps its stories but
  // loses its appearances (the portraits then follow the stories); a style past it is dropped.
  const characters = preview.characters.map((c) => ({
    ...c,
    visualDescription: (c.visualDescription ?? '').trim().slice(0, VISUAL_DESCRIPTION_MAX_LENGTH),
    playStyleReason: (c.playStyleReason ?? '').trim().slice(0, STYLE_REASON_MAX_LENGTH),
    relations: (c.relations ?? []).slice(0, STARTING_RELATIONS_MAX).map((r) => ({
      ...r,
      reason: (r.reason ?? '').trim().slice(0, RELATION_REASON_MAX_LENGTH),
    })),
  }));
  const [cast, style] = await Promise.all([
    screenCast({ scene: preview.scene, characters, userEmail: email, apiKeys, tier }),
    screenArtStyle({ theme: input.theme, artStyle: sanitizeArtStyle(input.artStyle), userEmail: email, apiKeys, tier }),
  ]);
  if (cast.blocked) throw new PlayerError(cast.message ?? 'This cast can\'t be sent to the AI players. Please rephrase it.');
  if (cast.imageUnsafe) characters.forEach((c) => (c.visualDescription = ''));
  const artStyle = style.unsafe ? undefined : sanitizeArtStyle(input.artStyle);

  const now = Date.now();
  const id = `${input.theme.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${now}`;

  const seats: Seat[] = [
    { seatIndex: 0, name: input.humanPlayerName, isHuman: true, player: email, stack: GAME_CONFIG.startingStack, status: 'active' },
    ...characters.map((c, i) => ({
      seatIndex: i + 1,
      name: c.name,
      isHuman: false,
      stack: GAME_CONFIG.startingStack,
      status: 'active' as const,
    })),
  ];

  const bots: Bot[] = characters.map((c) => ({
    name: c.name,
    gender: c.gender,
    story: c.story,
    personaId: c.personaId,
    aiType: c.modelId,
    ...(c.visualDescription ? { visualDescription: c.visualDescription } : {}),
    summaries: [],
    chatWatermark: 0,
  }));

  const record = await readRecord(email);
  const reputation = reputationOf(record, input.humanPlayerName);
  const game: Game = {
    ...newTable(seats, bots),
    id,
    theme: input.theme,
    scene: preview.scene,
    createdBy: email,
    createdWithTier: tier,
    humanPlayerName: input.humanPlayerName,
    seats,
    bots,
    ...firstTip(bots, input.humanPlayerName),
    playStyles: startingStyles(characters),
    relations: startingRelations(characters, input.humanPlayerName),
    gameMasterAiType: input.gmModelId,
    ...(reputation ? { reputation } : {}),
    createdAt: now,
    ...(artStyle ? { artStyle } : {}),
    // Drawn after the response is sent (below); the table opens with initials meanwhile.
    images: { status: 'pending' },
  };

  await saveNewGame(game, [preview.scene, heardOf(record, input.humanPlayerName)].filter(Boolean).join(' '));
  // Portraits take ~20-40 s: drawn after the response so the table opens at once. The game
  // page re-triggers a draw that never started (ensurePortraits) — the claim makes it idempotent.
  after(() => runPortraitGeneration(id));
  return id;
}

async function saveNewGame(game: Game, story: string): Promise<void> {
  // expireAt joins after the JSON round-trip, which would turn the Date into a string.
  await db.collection(COLLECTIONS.games).doc(game.id).set({ ...stripUndefined(game), expireAt: gameExpiry(game.createdAt) });
  await addMessageToGame(game.id, {
    recipientName: RECIPIENT_ALL,
    authorName: 'GM',
    msg: story,
    messageType: 'GAME_STORY',
    handNumber: 0,
  });
}

/** Another night with the same characters, who remember the last one. The host of a finished table only. */
export async function playAgain(gameId: string): Promise<Answer<string>> {
  return answer('playAgain', 'The table could not be opened. Try again in a moment.', () => openRematch(gameId));
}

async function openRematch(gameId: string): Promise<string> {
  const email = await requireEmail();
  const snapshot = await db.collection(COLLECTIONS.games).doc(gameId).get();
  const last = snapshot.data() as Game | undefined;
  if (!last || last.createdBy !== email) throw new PlayerError('Only the host can call for another night.');
  const problem = rematchProblem(last);
  if (problem) throw new PlayerError(problem);

  // The texts were screened when the first table opened, and nobody could edit them since.
  const { tier } = await getTierAndKeys(email);
  await assertTierAllowsNewGame(email, tier);
  const cast = allowedCast(tier, last.gameMasterAiType, last.bots.map((b) => b.aiType));
  validateModelUsageForTier(tier, cast.gm, cast.bots);

  const { story, oldSeats, ...next } = rematchOf({ ...last, bots: last.bots.map((b, i) => ({ ...b, aiType: cast.bots[i] })) }, email);
  const now = Date.now();
  const id = `${last.id.replace(/-\d+$/, '')}-${now}`;
  const reputation = reputationOf(await readRecord(email), last.humanPlayerName);
  const pictures = last.images?.status === 'ready';
  const game: Game = {
    ...newTable(next.seats, next.bots),
    ...next,
    id,
    theme: last.theme,
    scene: last.scene,
    createdBy: email,
    createdWithTier: tier,
    humanPlayerName: last.humanPlayerName,
    gameMasterAiType: cast.gm,
    ...(reputation ? { reputation } : {}),
    createdAt: now,
    ...(last.artStyle ? { artStyle: last.artStyle } : {}),
    // The same faces: copied, not drawn and paid for again.
    images: pictures ? await copyImages(last, id, oldSeats, gameExpiry(now)) : { status: 'pending' },
  };
  await saveNewGame(game, story);
  if (!pictures) after(() => runPortraitGeneration(id));
  return id;
}

/** What every table starts with, whoever sits at it. */
function newTable(seats: Seat[], bots: Bot[]) {
  return {
    status: GAME_STATES.WELCOME,
    buttonSeat: Math.floor(Math.random() * seats.length),
    blindLevel: 0,
    handNumber: 0,
    hand: null,
    gameQueue: [],
    // intros live on the chat queue — they must never block the deal. Shuffled so the
    // table doesn't introduce itself in seating order every game.
    chatQueue: shuffle(bots).map((b) => ({ actor: b.name, kind: 'WELCOME_INTRO' as const })),
    messageCounter: 0,
    handHistory: [],
    gameError: null,
    chatError: null,
    gameRetry: null,
    chatRetry: null,
  };
}

/** Safety net for a draw `after()` never ran (a crashed function): the game page calls this when
 * it finds portraits still pending. Owner only; a no-op unless the game is pending or stale. */
export async function ensurePortraits(gameId: string): Promise<void> {
  await getGame(gameId); // ownership check
  after(() => runPortraitGeneration(gameId));
}

/** Delete a table for good — the game doc and its whole message log. Owner only. */
export async function deleteGame(gameId: string): Promise<void> {
  const email = await requireEmail();
  const ref = db.collection(COLLECTIONS.games).doc(gameId);
  const snapshot = await ref.get();
  // Already gone: deleting twice is fine, and clears what a broken-off delete left.
  if (!snapshot.exists) return deleteViews(gameId);
  if (snapshot.data()?.createdBy !== email) throw new Error('Not your table');
  await db.recursiveDelete(ref);
  await deleteViews(gameId);
}

export async function listGames(): Promise<Game[]> {
  const email = await requireEmail();
  const games = db.collection(COLLECTIONS.games);
  const [hosted, joined] = await Promise.all([
    games.where('createdBy', '==', email).get(),
    games.where('guests', 'array-contains', email).get(),
  ]);
  return [...hosted.docs, ...joined.docs]
    .map((d) => viewGame(d.data() as Game, email))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getGame(gameId: string): Promise<Game> {
  const email = await requireEmail();
  const snapshot = await db.collection(COLLECTIONS.games).doc(gameId).get();
  if (!snapshot.exists) throw new Error(`Game ${gameId} not found`);
  const game = snapshot.data() as Game;
  if (!belongsTo(game, email)) throw new Error('Not your game');
  return viewGame(game, email);
}

export async function getGameMessages(gameId: string): Promise<GameMessage[]> {
  await getGame(gameId); // ownership check
  const snapshot = await db
    .collection(COLLECTIONS.games)
    .doc(gameId)
    .collection('messages')
    .orderBy('__name__')
    .get();
  return snapshot.docs.map((d) => withoutExpiry(d.data() as GameMessage));
}

function validateInput(input: GamePreviewInput): void {
  if (!input.theme.trim()) throw new PlayerError('Theme is required');
  if (!input.humanPlayerName.trim()) throw new PlayerError('Player name is required');
  if (input.playerCount < GAME_CONFIG.minPlayers || input.playerCount > GAME_CONFIG.maxPlayers)
    throw new PlayerError(`Player count must be ${GAME_CONFIG.minPlayers}-${GAME_CONFIG.maxPlayers}`);
  if (input.botModelIds.length === 0) throw new PlayerError('Select at least one bot model');
}
