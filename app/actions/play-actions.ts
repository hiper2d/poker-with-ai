'use server';

import { GAME_CONFIG } from '@/config/game';
import type { ApiKeyMap } from '@/config/models';
import { gameAction, type ActionContext } from '@/lib/actions/game-action';
import { screenHumanInput } from '@/lib/screen/screen';
import { clockMove, withAway } from '@/lib/game/clock';
import { canTakeOver } from '@/lib/game/driver';
import { styleChanges, wordsShow } from '@/lib/game/play-style';
import { relationChanges } from '@/lib/game/relations';
import { applyFeelings, type FeelingChanges, type Feelings } from '@/lib/game/feelings';
import { hearWords, type Heard } from '@/lib/ai/judge';
import { addMessageToGame, fetchMessages, writeMessages, type NewMessage } from '@/lib/actions/messages';
import { decideBotAction, speak, tidyMemory, type BotLog } from '@/lib/ai/bot-player';
import { memoryStep } from '@/lib/ai/context/memory';
import type { BotTurnRecord } from '@/lib/ai/context/history';
import { PlayerError } from '@/lib/player-error';
import { isShared } from '@/lib/game/bill';
import { writeViews } from '@/lib/live/views';
import { fetchTurns, saveSpoken, updateBot, writeTurn } from '@/lib/game/bot-memory';
import { WAITING, withLease } from '@/lib/game/lease';
import { chatBudget, liveBots, shouldRouteReaction } from '@/lib/game/chat-router';
import { routeChat } from '@/lib/ai/pit-boss';
import { isAiCallError, isResponseFormatFailure, type AiCallError } from '@/lib/ai/errors';
import { blindLevelForHand, nextPositions } from '@/lib/game/flow';
import { isHost, seatOf } from '@/lib/game/players';
import { nextState } from '@/config/state-graph';
import { applyAction, settleHand, startHand } from '@/lib/engine/betting';
import type { ActionType, BettingAction, HandState } from '@/lib/engine/types';
import { COLLECTIONS, db, stripUndefined } from '@/lib/firebase/server';
import type {
  Bot,
  ChatEvent,
  Game,
  GameErrorState,
  GameMessage,
  HandRecord,
  Lane,
  RetryPlan,
  RoutingCause,
} from '@/models/game';
import { GAME_STATES, PIT_BOSS, RECIPIENT_ALL } from '@/models/game';
import { ERROR_FIELD, laneBlocked, laneError, RETRY_FIELD } from '@/lib/game/retry';
import { getApiKeysForUser, getTierAndKeys } from '@/lib/api-keys';
import { validateModelUsageForTier } from '@/lib/model-access';
import { assertTableCanPay } from '@/lib/spend-guard';
import { SpendLimitError } from '@/lib/spend-limits';

export interface PlayResult {
  game: Game;
  messages: GameMessage[];
  /** false = nothing to do server-side (waiting on the human or game over). */
  progressed: boolean;
  /** Set only when this step queued chat replies, so the client can wake the chat pump. */
  chatQueued?: number;
  /** The game lane's error: non-null means the lane is stopped until the player retries. */
  gameError: GameErrorState | null;
}

/**
 * The game pump target: performs ONE step (an intro, one bot decision, a settlement,
 * or a hand start) per call so the client can render between steps.
 */
export const advanceGame = gameAction(
  'advanceGame',
  { lane: 'game', drives: true },
  async (ctx: ActionContext): Promise<PlayResult> => {
  const game = ctx.game;
  let progressed = true;
  let chatQueued: number | undefined;

  // A stopped lane stays stopped until the player clears the error: the pump calling again
  // (a stray tick, a second tab, a remount) must not re-fire a failed model call.
  readAt.set(game, stepOf(game));
  if (laneBlocked(game, 'game')) {
    return {
      game: ctx.view(game),
      messages: await fetchMessages(game.id),
      progressed: false,
      gameError: laneError(game, 'game'),
    };
  }

  try {
    switch (game.status) {
      case GAME_STATES.WELCOME: {
        // intros run on the independent chat queue — deal immediately
        await startNextHand(game);
        break;
      }

      case GAME_STATES.BETTING: {
        const hand = game.hand;
        if (!hand) {
          await startNextHand(game);
          break;
        }
        if (hand.complete) {
          chatQueued = await settleAndRecord(game);
          break;
        }
        const bot = game.bots.find((b) => b.name === hand.toAct);
        if (!bot) {
          progressed = false; // human's turn — the UI takes over
          break;
        }
        const queued = await withLease(
          game,
          bot,
          // Another tab may have played this turn since the game was read.
          (fresh) =>
            fresh.handNumber === game.handNumber &&
            fresh.hand?.toAct === bot.name &&
            fresh.hand.actionLog.length === hand.actionLog.length,
          (check) => playBotTurn(game, hand, bot, check),
        );
        if (queued === WAITING) return waitingResult(ctx, game);
        return { game: ctx.view(game), messages: await fetchMessages(game.id), progressed: true, chatQueued: queued, gameError: null };
      }

      case GAME_STATES.HAND_RESULTS: {
        if (nextState(game) === GAME_STATES.GAME_OVER) {
          // A decided game doesn't wait on a button.
          game.status = GAME_STATES.GAME_OVER;
          const champion = game.seats.find((s) => s.status === 'active');
          await saveGame(game, [fromGm(game, 'GAME_STORY', `${champion?.name ?? 'Nobody'} takes it all. The table goes quiet.`)]);
        } else {
          // The pot is paid out; the table lingers so the player can read the result and
          // hear the reactions. `nextHand` (the "Deal next hand" button) moves the game on.
          progressed = false;
        }
        break;
      }

      case GAME_STATES.COMPACTION: {
        game.gameQueue = [];
        await startNextHand(game);
        break;
      }

      default:
        progressed = false;
    }

  } catch (error) {
    if (error instanceof StaleStepError) return waitingResult(ctx, game);
    // A failed model call is the player's decision to make, not ours to paper over: record
    // it, stop the pump, and let them retry (optionally on another model). The game is NOT
    // saved here — nothing the failed step touched gets persisted half-done.
    if (!isAiCallError(error)) throw error;
    const gameError = await ctx.recordFailure('game', aiFailure(error, 'advanceGame', true));
    return {
      game: ctx.view(game),
      messages: await fetchMessages(game.id),
      progressed: false,
      gameError,
    };
  }

  return {
    game: ctx.view(game),
    messages: await fetchMessages(game.id),
    progressed,
    chatQueued,
    gameError: null,
  };
  },
);

export interface ChatResult {
  messages: GameMessage[];
  /** Who is still queued to speak after this step, in order — [0] is talking now. */
  queue: string[];
  progressed: boolean;
  /** The chat lane's error: non-null means the lane is stopped until the player retries. */
  chatError: GameErrorState | null;
  /** Set when the content screen rejected the player's message: nothing was saved. */
  rejected?: { reason: string | null; message: string };
  /** What the player's words did to the bots, when they were judged. */
  heard?: Heard;
}

const actorsOf = (queue: ChatEvent[]): string[] => queue.map((e) => e.actor);

/**
 * The chat pump target: processes ONE chat-queue event per call. Fully independent of
 * the game pump — it only ever writes `chatQueue` (and messages), so neither pump can
 * block or clobber the other.
 */
export const advanceChat = gameAction(
  'advanceChat',
  { lane: 'chat', drives: true },
  async (ctx: ActionContext): Promise<ChatResult> => {
  const game = ctx.game;
  if (laneBlocked(game, 'chat')) {
    return {
      messages: await fetchMessages(game.id),
      queue: actorsOf(game.chatQueue),
      progressed: false,
      chatError: laneError(game, 'chat'),
    };
  }
  const event = game.chatQueue[0];
  if (!event) {
    return {
      messages: await fetchMessages(game.id),
      queue: [],
      progressed: false,
      chatError: null,
    };
  }
  const bot = game.bots.find((b) => b.name === event.actor);
  if (bot) {
    try {
      const spoke = await withLease(
        game,
        bot,
        (fresh) => JSON.stringify(fresh.chatQueue[0]) === JSON.stringify(event),
        async (check) => {
          // Taken off the queue while the lease is held, so a second tab can't replay it.
          return (await playChatTurn(game, bot, event, check)) ?? game.chatQueue;
        },
      );
      if (spoke !== WAITING) {
        return { messages: await fetchMessages(game.id), queue: actorsOf(spoke), progressed: true, chatError: null };
      }
      const fresh = (await db.collection(COLLECTIONS.games).doc(game.id).get()).data() as Game;
      return { messages: await fetchMessages(game.id), queue: actorsOf(fresh.chatQueue), progressed: true, chatError: laneError(fresh, 'chat') };
    } catch (error) {
      if (!isAiCallError(error)) throw error;
      // The event stays at the head of the queue, so a retry replays this same speaker.
      const chatError = await ctx.recordFailure('chat', aiFailure(error, 'advanceChat', true));
      return {
        messages: await fetchMessages(game.id),
        queue: actorsOf(game.chatQueue),
        progressed: false,
        chatError,
      };
    }
  }

  const queue = await dequeueChat(game.id);
  return { messages: await fetchMessages(game.id), queue: actorsOf(queue), progressed: true, chatError: null };
  },
);

/**
 * Human table talk: store the message, ask the Pit Boss who answers, queue their replies.
 * The game never waits for chat.
 *
 * The message is persisted BEFORE routing, so a failed routing call never costs the
 * player what they typed (werewolf learned this one the hard way).
 */
export const sendChatMessage = gameAction(
  'sendChatMessage',
  { anyPlayer: true },
  async (ctx: ActionContext, text: string): Promise<ChatResult> => {
    const game = ctx.game;
    const trimmed = text.trim();
    if (!trimmed) throw new Error('Empty message');
    if (retryPending(game)) {
      // A queued speaker still needs retrying; a new message would jump the line.
      return {
        messages: await fetchMessages(game.id),
        queue: actorsOf(game.chatQueue),
        progressed: false,
        chatError: laneError(ctx.view(game), 'chat'),
      };
    }
    // Saying something else is how the player recovers from a failed routing call, so this
    // clears a non-retryable error rather than refusing to run.
    // Out of play for today: say so and leave the text in the box, before anything is spent on it.
    try {
      await assertTableCanPay(game.id, game.createdBy);
    } catch (error) {
      if (!(error instanceof SpendLimitError)) throw error;
      return {
        messages: await fetchMessages(game.id),
        queue: actorsOf(game.chatQueue),
        progressed: false,
        chatError: laneError(ctx.view(game), 'chat'),
        rejected: { reason: 'limit', message: error.message },
      };
    }
    const apiKeys = await getApiKeysForUser(game.createdBy);
    // Before the message is saved or reaches any provider (lib/screen/screen.ts).
    const screen = await screenHumanInput({ source: 'chat', text: trimmed, userEmail: ctx.userEmail, apiKeys, game });
    if (screen.blocked) {
      return {
        messages: await fetchMessages(game.id),
        queue: actorsOf(game.chatQueue),
        progressed: false,
        chatError: laneError(ctx.view(game), 'chat'),
        rejected: { reason: screen.reason, message: screen.message ?? 'This message can\'t be sent to the AI players.' },
      };
    }

    await clearLaneError(game, 'chat');
    await consumeRetryPlan(game, 'chat');

    await addMessageToGame(game.id, {
      recipientName: RECIPIENT_ALL,
      authorName: ctx.me,
      msg: trimmed,
      messageType: 'HUMAN_PLAYER_MESSAGE',
      handNumber: game.handNumber,
    });
    // The others read it now, not when the characters have made up their minds.
    if (isShared(game)) await writeViews(game.id).catch((error) => ctx.logger.warn('could not write the live views', { error: String(error) }));

    let messages = await fetchMessages(game.id);
    // Words count even when nobody has breath left to answer. Runs beside the routing call.
    const said = messages.findLastIndex((m) => m.messageType === 'HUMAN_PLAYER_MESSAGE');
    const hearing = hearWords(game, messages.slice(said, said + 1), messages.slice(0, said), apiKeys);
    const budget = chatBudget(game, messages);
    if (budget.remaining === 0) {
      const heard = (await hearing) ?? undefined;
      messages = await fetchMessages(game.id);
      // Out of chat budget: the message still lands (bots read it as context on their
      // next turn), the table just doesn't answer. The UI explains the silence.
      ctx.logger.info('chat budget exhausted — no responders queued', { budget });
      return { messages, queue: actorsOf(game.chatQueue), progressed: false, chatError: null, heard };
    }

    const cause: RoutingCause = { kind: 'human', author: ctx.me, text: trimmed };
    try {
      const queue = await routeAndQueue(game, chatVisible(messages), apiKeys, cause, {
        min: Math.min(GAME_CONFIG.chatRouterMinBots, budget.remaining),
        max: Math.min(GAME_CONFIG.chatRouterMaxBots, budget.remaining),
      }, 'router');
      const heard = (await hearing) ?? undefined;
      return {
        messages: await fetchMessages(game.id),
        queue: actorsOf(queue),
        progressed: true,
        chatError: null,
        heard,
      };
    } catch (error) {
      // The player's message is already saved — only the routing failed, so Retry replays
      // the routing alone rather than posting the message a second time.
      if (!isAiCallError(error)) throw error;
      const heard = (await hearing) ?? undefined;
      return {
        messages: await fetchMessages(game.id),
        queue: actorsOf(game.chatQueue),
        progressed: false,
        heard,
        chatError: await ctx.recordFailure('chat', aiFailure(error, 'sendChatMessage', game.chatQueue.length > 0)),
      };
    }
  },
);

/**
 * Nudge the table: the Pit Boss picks speakers with no new human message, for when the
 * player wants to watch the characters talk to each other.
 */
export const continueChat = gameAction(
  'continueChat',
  {},
  async (ctx: ActionContext): Promise<ChatResult> => {
    const game = ctx.game;
    if (retryPending(game)) {
      return {
        messages: await fetchMessages(game.id),
        queue: actorsOf(game.chatQueue),
        progressed: false,
        chatError: laneError(game, 'chat'),
      };
    }
    // Nudging the table is the other way out of a failed routing call.
    await clearLaneError(game, 'chat');
    await consumeRetryPlan(game, 'chat');
    const messages = await fetchMessages(game.id);
    const budget = chatBudget(game, messages);
    if (budget.remaining === 0 || game.chatQueue.length > 0) {
      return { messages, queue: actorsOf(game.chatQueue), progressed: false, chatError: null };
    }

    const apiKeys = await getApiKeysForUser(game.createdBy);
    const cause: RoutingCause = { kind: 'nudge' };
    try {
      const queue = await routeAndQueue(game, chatVisible(messages), apiKeys, cause, {
        min: Math.min(GAME_CONFIG.chatRouterMinBots, budget.remaining),
        max: Math.min(GAME_CONFIG.chatRouterMaxBots, budget.remaining),
      }, 'router');
      return {
        messages: await fetchMessages(game.id),
        queue: actorsOf(queue),
        progressed: true,
        chatError: null,
      };
    } catch (error) {
      if (!isAiCallError(error)) throw error;
      return {
        messages: await fetchMessages(game.id),
        queue: actorsOf(game.chatQueue),
        progressed: false,
        chatError: await ctx.recordFailure('chat', aiFailure(error, 'continueChat', game.chatQueue.length > 0)),
      };
    }
  },
);

/**
 * Hand the mic to specific characters — no routing call, no Pit Boss. Still budgeted:
 * a manual pick costs the same model calls as a routed one.
 */
export const selectChatSpeakers = gameAction(
  'selectChatSpeakers',
  {},
  async (ctx: ActionContext, names: string[]): Promise<ChatResult> => {
    const game = ctx.game;
    const messages = await fetchMessages(game.id);
    const budget = chatBudget(game, messages);

    const live = new Set(liveBots(game).map((b) => b.name));
    const valid = names.filter((n, i) => live.has(n) && n !== game.humanPlayerName && names.indexOf(n) === i);
    if (!valid.length) throw new Error('No valid speakers selected');

    const speakers = valid.slice(0, Math.min(GAME_CONFIG.chatRouterMaxBots, budget.remaining));
    if (!speakers.length || retryPending(game)) {
      return {
        messages,
        queue: actorsOf(game.chatQueue),
        progressed: false,
        chatError: laneError(game, 'chat'),
      };
    }

    // Handing the mic to someone by name needs no Pit Boss, so it also clears a failed
    // routing call — it is the surest way out of one.
    await clearLaneError(game, 'chat');
    const queue = await enqueueChat(
      game.id,
      speakers.map((actor) => ({ actor, kind: 'CHAT_REPLY' as const, trigger: 'manual' as const })),
    );
    return { messages, queue: actorsOf(queue), progressed: true, chatError: null };
  },
);

/** Apply the human player's betting decision, then hand control back to the pump. */
export const humanAction = gameAction(
  'humanAction',
  { expectState: [GAME_STATES.BETTING], anyPlayer: true },
  async (ctx: ActionContext, type: ActionType, amount?: number): Promise<PlayResult> => {
    const game = ctx.game;
    const hand = game.hand;
    if (!hand || hand.complete) throw new Error('No live betting round');
    if (hand.toAct !== ctx.me) throw new PlayerError('It is not your turn any more.');

    const action: BettingAction = { player: ctx.me, type, amount };
    const dealt = hand.board.length;
    readAt.set(game, stepOf(game));
    applyAction(hand, action);
    game.seats = withAway(game.seats, ctx.me, false);
    await saveGame(game, [actionMessage(game, action), ...boardMessage(game, dealt)]);
    return {
      game: ctx.view(game),
      messages: await fetchMessages(game.id),
      progressed: true,
      gameError: laneError(ctx.view(game), 'game'),
    };
  },
);

/** Time is up for a person: check or fold for them. Any page at the table may ask, the server's clock decides. */
export const passTurn = gameAction(
  'passTurn',
  { expectState: [GAME_STATES.BETTING], anyPlayer: true },
  async ({ game }: ActionContext): Promise<void> => {
    const move = clockMove(game, Date.now());
    if (!move) return;
    const dealt = game.hand!.board.length;
    readAt.set(game, stepOf(game));
    applyAction(game.hand!, move);
    game.seats = withAway(game.seats, move.player, true);
    await saveGame(game, [
      fromGm(game, 'GAME_ACTION', `${move.player} is away and ${move.type}s.`),
      ...boardMessage(game, dealt),
    ]);
  },
);

/** The host's page has stopped: this guest's page runs the table until the host is back. The server's clock decides. */
export const takeOver = gameAction('takeOver', { anyPlayer: true }, async ({ game, userEmail, me }: ActionContext): Promise<boolean> => {
  const ref = db.collection(COLLECTIONS.games).doc(game.id);
  return db.runTransaction(async (tx) => {
    const now = (await tx.get(ref)).data() as Game | undefined;
    if (!now || !canTakeOver(now, userEmail, Date.now())) return false;
    const host = seatOf(now, now.createdBy)?.name ?? 'The host';
    const { messageCounter } = writeMessages(tx, ref, now, [fromGm(now, 'GAME_ACTION', `${host} is not here. ${me} keeps the game going.`)]);
    // Known to be gone, so nobody waits a whole minute for their next move either.
    tx.update(ref, { driver: userEmail, seats: stripUndefined(withAway(now.seats, host, true)), messageCounter });
    return true;
  });
});

/**
 * The player's "Deal next hand" click: leave HAND_RESULTS for the next deal.
 * The GAME_OVER exit never waits for this — the pump takes it on its own.
 */
export const nextHand = gameAction(
  'nextHand',
  { expectState: [GAME_STATES.HAND_RESULTS], drives: true },
  async (ctx: ActionContext): Promise<PlayResult> => {
    let game = ctx.game;
    readAt.set(game, stepOf(game));
    if (nextState(game) === GAME_STATES.BETTING) {
      // What the bots said in this hand and about its result is judged once, now that it is all said.
      const messages = await fetchMessages(game.id);
      const talk = messages.filter((m) => m.handNumber === game.handNumber && ['TABLE_TALK', 'BOT_ANSWER'].includes(m.messageType));
      if (talk.length) {
        const before = messages.filter((m) => m.handNumber < game.handNumber || m.messageType === 'HUMAN_PLAYER_MESSAGE');
        await hearWords(game, talk, before, await getApiKeysForUser(game.createdBy));
      }
      try {
        await startNextHand(game);
      } catch (error) {
        if (!(error instanceof StaleStepError)) throw error;
        // A friend sat down while the talk was judged: deal them in. Or another page has dealt already.
        const fresh = (await db.collection(COLLECTIONS.games).doc(game.id).get()).data() as Game;
        if (fresh.status !== GAME_STATES.HAND_RESULTS) return waitingResult(ctx, fresh);
        game = fresh;
        readAt.set(game, stepOf(game));
        await startNextHand(game);
      }
    }
    // Otherwise it is over: leave the game untouched — the pump ends it on its next tick.
    return {
      game: ctx.view(game),
      messages: await fetchMessages(game.id),
      progressed: true,
      gameError: laneError(game, 'game'),
    };
  },
);

/**
 * Retry a stopped lane — werewolf's flow exactly: clearing the error IS the retry. The
 * lane's pump wakes up and re-runs whatever step is still pending (the queue head is
 * untouched, so a failed bot speaks again), and what the clear leaves behind is a one-shot
 * RetryPlan carrying the failure hint and, optionally, a different model for that one call.
 */
export const retryLane = gameAction(
  'retryLane',
  // A guest, too: it may be the one who has just added funds.
  { anyPlayer: true },
  async (ctx: ActionContext, lane: Lane, model?: string): Promise<GameErrorState | null> => {
    const game = ctx.game;
    const error = laneError(game, lane);
    if (!error) return null; // already cleared by another tab — nothing to do
    if (model && !isHost(game, ctx.userEmail)) throw new Error('Only the host changes models');

    if (model && error.actor) {
      // A one-shot model must still obey the tier's rules, so substitute it into the
      // seating and validate the whole table exactly as game creation would.
      const { tier } = await getTierAndKeys(ctx.userEmail);
      validateModelUsageForTier(
        tier,
        error.actor === PIT_BOSS ? model : game.gameMasterAiType,
        game.bots.map((b) => (b.name === error.actor ? model : b.aiType)),
      );
    }

    // A hint only when the model made a describable mistake (garbage instead of the requested
    // JSON) and only on a plain Retry: a different model has not made the mistake being
    // described, and a timeout or 5xx has nothing to tell the model. (werewolf's retry-hint rules)
    const hint = !model && isResponseFormatFailure(error.details) ? error.details : undefined;
    const plan: RetryPlan | null =
      error.actor && (hint || model)
        ? { actor: error.actor, ...(hint ? { hint } : {}), ...(model ? { model } : {}) }
        : null;
    await db
      .collection(COLLECTIONS.games)
      .doc(game.id)
      .update({ [ERROR_FIELD[lane]]: null, [RETRY_FIELD[lane]]: plan });
    ctx.logger.info('lane cleared for retry', { lane, actor: error.actor, model });
    return null;
  },
);

/**
 * Permanently switch a bot to another model (the seat dialog). Unlike retryLane's
 * one-shot substitution, this rewrites `bot.aiType` — every later call (decisions,
 * chat, compaction) uses the new model. The whole table re-validates against the
 * game's tier exactly as creation would, so free-tier per-game model limits hold.
 */
export const changeBotModel = gameAction(
  'changeBotModel',
  {},
  async (ctx: ActionContext, botName: string, modelId: string): Promise<Game> => {
    const game = ctx.game;
    const bot = game.bots.find((b) => b.name === botName);
    if (!bot) throw new Error(`No character named ${botName} at this table.`);
    if (bot.aiType === modelId) return ctx.view(game);

    const { tier } = await getTierAndKeys(ctx.userEmail);
    validateModelUsageForTier(
      tier,
      game.gameMasterAiType,
      game.bots.map((b) => (b.name === botName ? modelId : b.aiType)),
    );

    game.bots = (await updateBot(game.id, botName, () => ({ aiType: modelId }))) ?? game.bots;
    ctx.logger.info('bot model changed', { botName, modelId });
    return ctx.view(game);
  },
);

/** Permanently switch the Pit Boss / dealer narration to another model (the game dialog). */
export const changeGmModel = gameAction(
  'changeGmModel',
  {},
  async (ctx: ActionContext, modelId: string): Promise<Game> => {
    const game = ctx.game;
    if (game.gameMasterAiType === modelId) return ctx.view(game);

    const { tier } = await getTierAndKeys(ctx.userEmail);
    validateModelUsageForTier(
      tier,
      modelId,
      game.bots.map((b) => b.aiType),
    );

    await db.collection(COLLECTIONS.games).doc(game.id).update({ gameMasterAiType: modelId });
    game.gameMasterAiType = modelId;
    ctx.logger.info('gm model changed', { modelId });
    return ctx.view(game);
  },
);

// ---- internals ----

/** This request's copy of the game is older than the table: what it worked out is dropped. */
class StaleStepError extends Error {}

/** Where the game stands. Every step of the game pump changes it, and so does somebody who sits down. */
const stepOf = (game: Game): string =>
  [game.status, game.handNumber, game.hand?.actionLog.length ?? '-', game.hand?.complete ?? '-', ...game.seats.map((s) => s.name)].join('|');

/** The step each loaded game was at, for the check in saveGame. */
const readAt = new WeakMap<Game, string>();

/** Turn a failed model call into the state that drives the banner and the retry prompt. */
function aiFailure(
  error: AiCallError,
  failedAction: string,
  retryable: boolean,
): Omit<GameErrorState, 'timestamp'> {
  if (error.cause instanceof SpendLimitError) {
    const { message, scope, resetsAt } = error.cause;
    return { message, details: `spend limit: ${scope}`, failedAction, retryable, limit: resetsAt ? { resetsAt } : {} };
  }
  const who = error.actor === PIT_BOSS ? 'The Pit Boss' : error.actor;
  return {
    message: `${who} couldn't answer: the model call failed.`,
    details: error.details,
    failedAction,
    actor: error.actor,
    model: error.model,
    retryable,
  };
}

/** True while a stopped lane still has a queued step the player is expected to retry. */
function retryPending(game: Game): boolean {
  return laneError(game, 'chat')?.retryable === true;
}

/** Drop a non-retryable error because the player took one of the actions that recovers it. */
async function clearLaneError(game: Game, lane: Lane): Promise<void> {
  if (!laneError(game, lane)) return;
  await db.collection(COLLECTIONS.games).doc(game.id).update({ [ERROR_FIELD[lane]]: null });
}

/**
 * Spend a lane's pending retry plan: clear it in Firestore BEFORE the call runs, but keep
 * it on the in-memory game so this one attempt still gets the hint and the substituted
 * model. If it fails again the next attempt starts clean, rather than looping on a stale
 * hint or staying stuck on a model the player only meant to try once.
 */
async function consumeRetryPlan(game: Game, lane: Lane): Promise<void> {
  if (!game[RETRY_FIELD[lane]]) return;
  await db.collection(COLLECTIONS.games).doc(game.id).update({ [RETRY_FIELD[lane]]: null });
}

/**
 * Ask the Pit Boss who speaks, record the decision, and queue the replies.
 * Returns the resulting chat queue. An empty selection queues nothing and stays silent —
 * for reactions that is the common, correct outcome.
 */
async function routeAndQueue(
  game: Game,
  recentChat: GameMessage[],
  apiKeys: ApiKeyMap,
  cause: RoutingCause,
  bounds: { min: number; max: number },
  trigger: 'router' | 'reaction',
): Promise<ChatEvent[]> {
  if (bounds.max <= 0) return game.chatQueue;

  const { speakers, reasoning } = await routeChat(game, recentChat, apiKeys, cause, bounds);
  if (!speakers.length) return game.chatQueue;

  await addMessageToGame(game.id, {
    recipientName: RECIPIENT_ALL,
    authorName: PIT_BOSS,
    msg: `Pit Boss calls on ${speakers.join(', ')} — ${reasoning || 'no reason given'}`,
    messageType: 'GM_ROUTER_SELECTION',
    handNumber: game.handNumber,
  });

  return enqueueChat(
    game.id,
    speakers.map((actor) => ({
      actor,
      kind: 'CHAT_REPLY' as const,
      trigger,
      ...(cause.author && cause.text ? { cause: { author: cause.author, text: cause.text } } : {}),
    })),
  );
}

/**
 * Append to the chat queue transactionally. The chat pump shifts entries off the front of
 * this same array from another request, so a read-modify-write here would drop replies —
 * and `saveGame` deliberately refuses to touch chatQueue at all.
 */
async function enqueueChat(gameId: string, events: ChatEvent[]): Promise<ChatEvent[]> {
  const ref = db.collection(COLLECTIONS.games).doc(gameId);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const current = (snapshot.data()?.chatQueue as ChatEvent[]) ?? [];
    const queue = [...current, ...events];
    tx.update(ref, { chatQueue: queue });
    return queue;
  });
}

/**
 * Drop the head event the chat pump just played out. Transactional for the same reason as
 * enqueueChat: a plain write of `queue.slice(1)` computed from a stale read would silently
 * swallow any reply queued while the bot was talking.
 */
async function dequeueChat(gameId: string): Promise<ChatEvent[]> {
  const ref = db.collection(COLLECTIONS.games).doc(gameId);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const queue = ((snapshot.data()?.chatQueue as ChatEvent[]) ?? []).slice(1);
    tx.update(ref, { chatQueue: queue });
    return queue;
  });
}

/** One queued speaker. Returns the rest of the queue, or null when it only tidied its memory and still has to speak. */
async function playChatTurn(game: Game, bot: Bot, event: ChatEvent, check: () => Promise<void>): Promise<ChatEvent[] | null> {
  await consumeRetryPlan(game, 'chat');
  const apiKeys = await getApiKeysForUser(game.createdBy);
  const log: BotLog = { messages: await fetchMessages(game.id), turns: await fetchTurns(game.id, bot) };
  if (await tidiedMemory(game, bot, log, apiKeys, 'chat', check)) return null;

  const intro = event.kind === 'WELCOME_INTRO';
  const { text, turn } = await speak(game, bot, log, apiKeys, intro ? { intro } : { cause: event.cause });
  await check();
  // Empty = the reply held nothing speakable (a leaked JSON decision); skip silently.
  return saveSpoken(game.id, turn, text ? {
    recipientName: RECIPIENT_ALL,
    authorName: bot.name,
    msg: text,
    messageType: intro ? 'BOT_INTRO' : 'BOT_ANSWER',
    handNumber: intro ? 0 : game.handNumber,
  } : null);
}

/** One bot's turn in the betting. Returns the chat queue's length when its words drew replies. */
async function playBotTurn(game: Game, hand: HandState, bot: Bot, check: () => Promise<void>): Promise<number | undefined> {
  await consumeRetryPlan(game, 'game');
  const apiKeys = await getApiKeysForUser(game.createdBy);
  const messages = await fetchMessages(game.id);
  const log: BotLog = { messages, turns: await fetchTurns(game.id, bot) };
  if (await tidiedMemory(game, bot, log, apiKeys, 'game', check)) return undefined;
  const turn = await decideBotAction(game, bot, log, apiKeys);
  await check();
  const dealt = hand.board.length;
  applyAction(hand, turn.action);
  await saveGame(game, [
    actionMessage(game, turn.action),
    // Said while acting, so it comes before the next street's cards.
    ...(turn.tableTalk
      ? [{ recipientName: RECIPIENT_ALL, authorName: bot.name, msg: turn.tableTalk, messageType: 'TABLE_TALK' as const, handNumber: game.handNumber }]
      : []),
    ...boardMessage(game, dealt),
  ], (now) => ({ styles: wordsShow(now, bot.name, turn.action.type), relations: [] }), turn.turn);
  if (turn.tableTalk) {
    // A bot needling the table is a chat trigger of its own: ask the Pit Boss whether
    // anyone answers. Usually nobody does — see shouldRouteReaction for the gates.
    const budget = chatBudget(game, messages);
    if (shouldRouteReaction(game, budget)) {
      const talk: GameMessage = {
        recipientName: RECIPIENT_ALL,
        authorName: bot.name,
        msg: turn.tableTalk,
        messageType: 'TABLE_TALK',
        handNumber: game.handNumber,
        timestamp: Date.now(),
      };
      const before = game.chatQueue.length;
      const cause: RoutingCause = {
        kind: 'reaction',
        author: bot.name,
        text: turn.tableTalk,
      };
      game.chatQueue = await routeAndQueue(
        game,
        [...chatVisible(messages), talk],
        apiKeys,
        cause,
        { min: 0, max: Math.min(GAME_CONFIG.chatRouterMaxReactors, budget.remaining) },
        'reaction',
      );
      // Only signal the client when someone actually picked up the thread.
      if (game.chatQueue.length > before) return game.chatQueue.length;
    }
  }
  return undefined;
}

/** Somebody else is calling this bot, or just did: the client asks again and gets the news. */
async function waitingResult(ctx: ActionContext, game: Game): Promise<PlayResult> {
  const fresh = (await db.collection(COLLECTIONS.games).doc(game.id).get()).data() as Game;
  return { game: ctx.view(fresh), messages: await fetchMessages(game.id), progressed: true, gameError: laneError(fresh, 'game') };
}

/**
 * Let the bot tidy its memory if it has to. That is a model call of its own, so it takes the
 * whole step, and the call the step was for runs on the next one.
 */
async function tidiedMemory(game: Game, bot: Bot, log: BotLog, apiKeys: ApiKeyMap, lane: Lane, check: () => Promise<void>): Promise<boolean> {
  const step = memoryStep(bot, log.messages, log.turns);
  if (!step) return false;
  const memory = await tidyMemory(game, bot, log, apiKeys, step, lane);
  await check();
  await addMessageToGame(game.id, {
    recipientName: RECIPIENT_ALL,
    authorName: 'GM',
    msg: `${bot.name} takes a moment to think back.`,
    messageType: 'COMPACTION',
    handNumber: game.handNumber,
  });
  await updateBot(game.id, bot.name, () => memory);
  return true;
}

const fromGm = (game: Game, messageType: GameMessage['messageType'], msg: string): NewMessage => ({
  recipientName: RECIPIENT_ALL, authorName: 'GM', msg, messageType, handNumber: game.handNumber,
});

const actionMessage = (game: Game, action: BettingAction): NewMessage => ({
  recipientName: RECIPIENT_ALL,
  authorName: action.player,
  msg: actionText(action.player, action, !!game.hand?.players.find((p) => p.name === action.player)?.allIn),
  messageType: 'GAME_ACTION',
  handNumber: game.handNumber,
});

/** The cards that came since `dealt`, for the record: bots and players read them in the log. */
function boardMessage(game: Game, dealt: number): NewMessage[] {
  const board = game.hand?.board ?? [];
  if (board.length === dealt) return [];
  const streets: [string, string[]][] = [['Flop', board.slice(0, 3)], ['Turn', board.slice(3, 4)], ['River', board.slice(4, 5)]];
  const text = streets
    .slice(dealt === 0 ? 0 : dealt - 2)
    .filter(([, cards]) => cards.length)
    .map(([name, cards]) => `${name}: ${cards.join(' ')}.`)
    .join(' ');
  return [fromGm(game, 'BOARD', text)];
}

async function startNextHand(game: Game): Promise<void> {
  game.handNumber += 1;
  const raised = blindLevelForHand(game.handNumber) > game.blindLevel;
  game.blindLevel = blindLevelForHand(game.handNumber);
  const { smallBlind, bigBlind } = GAME_CONFIG.blindLevels[game.blindLevel];
  const { button, small, big } = nextPositions(game.seats, game.buttonSeat, game.blindSeats ?? null);
  const deadSmallBlind = !game.seats.some((s) => s.seatIndex === small && s.status === 'active');
  game.buttonSeat = button;
  game.blindSeats = { small, big };
  game.hand = startHand(game.seats, button, game.handNumber, smallBlind, bigBlind, deadSmallBlind);
  game.status = GAME_STATES.BETTING;
  await saveGame(game, [fromGm(game, 'GAME_ACTION', `Hand #${game.handNumber}: ${raised ? 'the blinds go up to' : 'blinds'} ${smallBlind}/${bigBlind}.${deadSmallBlind ? ' The small blind has left the table, so nobody posts it.' : ''}`), ...boardMessage(game, 0)]);
}

/** Pay out the pot, record the hand, and queue the winner's/loser's table reactions.
 *  Returns the chat-queue length when reactions were queued, so the client wakes the chat pump. */
async function settleAndRecord(game: Game): Promise<number | undefined> {
  const hand = game.hand!;
  const result = settleHand(hand);

  for (const seat of game.seats) {
    const delta = result.stackDeltas[seat.name];
    if (delta !== undefined) seat.stack += delta;
    if (seat.status === 'active' && seat.stack <= 0) {
      seat.status = 'eliminated';
      seat.eliminatedInHand = game.handNumber;
    }
  }

  // A showdown shows every live hand, winners and losers alike — folded pots show nothing.
  const { showdown } = result;

  const record: HandRecord = {
    handNumber: game.handNumber,
    winners: result.winners.map((w) => ({
      name: w.name,
      amountWon: w.amountWon,
      shownCards: w.shownCards ? [...w.shownCards] : undefined,
      hand: w.hand,
    })),
    potSize: result.winners.reduce((sum, w) => sum + w.amountWon, 0),
    board: [...hand.board],
    keyActions: hand.actionLog
      .map((a) => `${a.player} ${a.type}${a.amount ? ` ${a.amount}` : ''} (${a.street})`)
      .join(', '),
    eliminated: game.seats
      .filter((s) => s.eliminatedInHand === game.handNumber)
      .map((s) => s.name),
    ...(showdown ? { showdown } : {}),
    ...(result.returned ? { returned: result.returned } : {}),
  };
  game.handHistory = [...game.handHistory, record];
  game.status = GAME_STATES.HAND_RESULTS;

  const lines = result.winners.map(
    (w) =>
      `${w.name} wins ${w.amountWon.toLocaleString()}${w.hand ? ` with ${w.hand}` : ''}${
        w.shownCards ? ` (${w.shownCards.join(' ')})` : ''
      }`,
  );
  const busted = record.eliminated.length
    ? ` ${record.eliminated.join(', ')} ${record.eliminated.length > 1 ? 'are' : 'is'} out.`
    : '';
  // Losing showdown hands go on the record too — the table (and every bot's reads) sees them.
  const winnerSet = new Set(result.winners.map((w) => w.name));
  const shows = (showdown ?? [])
    .filter((s) => !winnerSet.has(s.name))
    .map((s) => `${s.name} shows ${s.hand} (${s.cards.join(' ')})`);
  const back = record.returned && showdown ? ` ${record.returned.amount.toLocaleString('en-US')} that nobody called went back to ${record.returned.name}.` : '';
  const resultText = `${lines.join('; ')}.${shows.length ? ` ${shows.join('; ')}.` : ''}${back}${busted}`;
  await saveGame(game, [fromGm(game, 'HAND_RESULT', resultText)], (now) => ({
    styles: styleChanges(now, hand, result),
    relations: relationChanges(now, hand, result),
  }));

  // The result is a chat trigger of its own: the winning bot gloats, the hardest-hit bot
  // vents (a bot that just busted still gets its parting words). No Pit Boss call — who
  // reacts to a result is deterministic. Budgeted like every other reply.
  const botNames = new Set(game.bots.map((b) => b.name));
  const winner = result.winners.map((w) => w.name).find((n) => botNames.has(n));
  const loser = Object.entries(result.stackDeltas)
    .filter(([name, delta]) => delta < 0 && botNames.has(name) && !winnerSet.has(name))
    .sort(([, a], [, b]) => a - b)[0]?.[0];
  const budget = chatBudget(game, await fetchMessages(game.id));
  const reactors = [winner, loser].filter((n): n is string => !!n).slice(0, budget.remaining);
  if (!reactors.length) return undefined;
  const queue = await enqueueChat(
    game.id,
    reactors.map((actor) => ({
      actor,
      kind: 'CHAT_REPLY' as const,
      trigger: 'result' as const,
      cause: { author: 'GM', text: resultText },
    })),
  );
  game.chatQueue = queue; // keep the in-memory copy fresh — the client mirrors it
  return queue.length;
}

function actionText(name: string, action: BettingAction, allIn: boolean): string {
  const end = allIn ? ' and is all in.' : '.';
  switch (action.type) {
    case 'fold':
      return `${name} folds.`;
    case 'check':
      return `${name} checks.`;
    case 'call':
      return `${name} calls${end}`;
    case 'bet':
      return `${name} bets ${action.amount?.toLocaleString()}${end}`;
    case 'raise':
      return `${name} raises to ${action.amount?.toLocaleString()}${end}`;
  }
}

function chatVisible(messages: GameMessage[]): GameMessage[] {
  return messages.filter((m) =>
    ['TABLE_TALK', 'HUMAN_PLAYER_MESSAGE', 'BOT_INTRO', 'BOT_ANSWER'].includes(m.messageType),
  );
}

/**
 * Persist game-pump-owned fields ONLY. `messageCounter` belongs to the message
 * transaction and `chatQueue` to the chat pump — writing either here would clobber
 * concurrent updates (that exact bug shipped once: three intros all got id 000002).
 * The per-lane errors and overrides belong to the retry machinery: the in-memory copies are
 * deliberately stale (an override is kept locally after being spent), so writing them back
 * would resurrect a consumed override or a cleared error.
 *
 * It saves only onto the step the game was read at. Two tabs run the same pump, and a late one
 * must not put an old hand back on the table. What the step says is written in the same
 * transaction, so the log is always in the order things happened.
 *
 * Play styles and relations are never written from the copy, because the chat lane moves them, too:
 * `feel` works out the changes from what is stored, and the copy gets what is stored afterwards.
 */
async function saveGame(game: Game, says: NewMessage[], feel?: (now: Game) => FeelingChanges, turn?: BotTurnRecord): Promise<void> {
  const {
    // Notes, models and costs of a bot are written one bot at a time (lib/game/bot-memory.ts).
    bots: _bots,
    leases: _leases,
    chatQueue: _chatQueue,
    messageCounter: _messageCounter,
    // Written when the host makes a link or a friend sits down, while a step may be under way.
    invite: _invite,
    guests: _guests,
    gameError: _gameError,
    chatError: _chatError,
    gameRetry: _gameRetry,
    chatRetry: _chatRetry,
    // Storage-only TTL Timestamp (lib/game/ttl.ts): the JSON round-trip below would flatten it.
    expireAt: _expireAt,
    // Written only by cost transactions and the image pipeline, which run beside this pump
    // (the chat lane, a portrait draw finishing mid-hand): a stale in-memory copy written back
    // here would erase what they committed.
    totalGameCost: _totalGameCost,
    totalImagesCost: _totalImagesCost,
    gameMasterTokenUsage: _gameMasterTokenUsage,
    noMoney: _noMoney,
    driver: _driver,
    paidBy: _paidBy,
    images: _images,
    playStyles: _playStyles,
    relations: _relations,
    ...owned
  } = game as Game & { expireAt?: unknown };
  owned.movedAt = Date.now();
  game.movedAt = owned.movedAt;
  const ref = db.collection(COLLECTIONS.games).doc(game.id);
  const feelings = await db.runTransaction(async (tx): Promise<Feelings> => {
    const stored = (await tx.get(ref)).data() as Game | undefined;
    if (!stored || stepOf(stored) !== readAt.get(game)) throw new StaleStepError('Another request moved the game on');
    const now: Game = { ...game, playStyles: stored.playStyles, relations: stored.relations };
    const moved = feel && applyFeelings(now, feel(now));
    const { messageCounter } = writeMessages(tx, ref, stored, [...says, ...(moved?.says ?? [])]);
    if (turn) writeTurn(tx, game.id, stored, turn);
    tx.update(ref, { ...(stripUndefined(owned) as { [k: string]: unknown }), ...moved?.fields, messageCounter });
    return moved?.fields ?? { playStyles: stored.playStyles, relations: stored.relations };
  });
  Object.assign(game, feelings);
  readAt.set(game, stepOf(game));
}
