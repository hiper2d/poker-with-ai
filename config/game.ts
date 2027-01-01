/** Table + tournament rules. Pure data — no logic. */
import { CAN_LISTEN } from '@/config/firebase-client';
import { isLocalPlay } from '@/lib/local/mode';

export const GAME_CONFIG = {
  minPlayers: 2,
  maxPlayers: 6,
  startingStack: 10_000,

  /** Sit-n-go blind schedule: level increases every `handsPerBlindLevel` hands. */
  handsPerBlindLevel: 8,
  blindLevels: [
    { smallBlind: 50, bigBlind: 100 },
    { smallBlind: 100, bigBlind: 200 },
    { smallBlind: 150, bigBlind: 300 },
    { smallBlind: 250, bigBlind: 500 },
    { smallBlind: 400, bigBlind: 800 },
    { smallBlind: 600, bigBlind: 1_200 },
    { smallBlind: 1_000, bigBlind: 2_000 },
  ],

  /** What a bot carries in its head (lib/ai/context/memory.ts). */
  memory: {
    /** Its live block (events, its own turns) is compacted into a note above this many tokens. */
    liveTokens: 6_000,
    /** At this many notes the older ones are merged into one, and `notesKept` stay as they are. */
    notesMax: 7,
    notesKept: 3,
  },

  /** The Pit Boss picks this many bots to reply to a human message or a nudge. */
  chatRouterMinBots: 1,
  chatRouterMaxBots: 3,
  /** Reacting to a bot's own table talk: silence is a valid answer, so there is no minimum. */
  chatRouterMaxReactors: 2,

  /**
   * Chat spend guardrails. Betting decisions are inherently bounded (a hand needs N of
   * them), but conversation is not — so bot chat replies are capped per hand and per
   * game. Counted from the message log, not a stored counter. Once a cap is hit the Pit
   * Boss is not consulted either, so the routing call is saved along with the replies.
   */
  chatBudget: {
    // Talk that nobody asked for (reactions to a result or to each other) has to stay below ownShare of perGame, spread over
    // nightHands. Answers to the player count towards it, but never wait for it. lastWords of perGame are kept for whoever goes
    // out and for the winner.
    free: { perHand: 6, perGame: 60, ownShare: 0.6 },
    default: { perHand: 12, perGame: 300, ownShare: 0.8 },
    lastWords: 8,
    nightHands: 90,
  },

  gameTtlDays: 30,
} as const;

/**
 * Inviting friends to a table (docs/plan-multiplayer.md). Open where a guest's page can follow
 * the game by itself: with the public Firebase config, and in local play. Without the config nobody can invite.
 */
export const INVITES_OPEN = isLocalPlay() || CAN_LISTEN;
