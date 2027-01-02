import type { HandState, Street } from '@/lib/engine/types';
import type { PlayStyleState } from '@/lib/game/play-style';
import type { Relation, RelationState } from '@/lib/game/relations';
import type { SignId } from '@/lib/game/signs';

export const GAME_STATES = {
  WELCOME: 'WELCOME',
  HAND_SETUP: 'HAND_SETUP',
  BETTING: 'BETTING',
  SHOWDOWN: 'SHOWDOWN',
  HAND_RESULTS: 'HAND_RESULTS',
  /** Retired: tables saved in it before bots compacted on demand deal their next hand. */
  COMPACTION: 'COMPACTION',
  GAME_OVER: 'GAME_OVER',
} as const;

export type GameState = (typeof GAME_STATES)[keyof typeof GAME_STATES];

// ---- Queues: entries carry their meaning; never bare names ----

export type GameEventKind = 'DECIDE_ACTION'; // bot (or human) must act in the betting round

export interface GameEvent {
  actor: string; // player name; engine-only steps have no queue entry
  kind: GameEventKind;
}

export type ChatTrigger =
  | 'router' // the Pit Boss picked this speaker
  | 'manual' // the human picked this speaker directly
  | 'reaction' // the Pit Boss routed a reply to a bot's table talk
  | 'result'; // the hand just settled — winner gloats, loser vents

/** Chat events run on their own queue + pump and never block the game queue. */
export interface ChatEvent {
  actor: string;
  kind: 'CHAT_REPLY' | 'WELCOME_INTRO';
  trigger?: ChatTrigger;
  /** What this reply answers — lets the prompt say "answer Vex", not just "say something". */
  cause?: { author: string; text: string };
}

// ---- Players ----

export type SeatStatus = 'active' | 'eliminated';

export interface Seat {
  seatIndex: number;
  name: string; // names are the identifiers everywhere, like in werewolf
  /** Stored: a person sits here. In a player's view: this is their own seat (lib/game/players.ts). */
  isHuman: boolean;
  /** The account that plays here, on the server only. A table without it belongs to its host. */
  player?: string;
  /** In a player's view: another person sits here. */
  isGuest?: boolean;
  /** A person whose clock ran out, until they act again (lib/game/clock.ts). */
  away?: boolean;
  stack: number;
  status: SeatStatus;
  eliminatedInHand?: number;
}

export interface Bot {
  name: string;
  gender: string;
  story: string;
  personaId: string; // key into config/personas.ts
  aiType: string; // key into config/models.ts
  /** 1-2 sentences of appearance only — the portrait prompt for this character. */
  visualDescription?: string;
  voice?: string;
  summaries: string[]; // notes, one per compacted block (lib/ai/context/memory.ts)
  chatWatermark: number; // messageCounter bound; everything up to it is in the notes
  tokenUsage?: TokenUsageTotals;
  /** In a rematch: how the night before went for this bot, with its own notes (lib/game/rematch.ts). On the server only. */
  lastNight?: string;
}

export interface TokenUsageTotals {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

// ---- Precise game records (never summarized) ----

export interface HandRecord {
  handNumber: number;
  winners: { name: string; amountWon: number; shownCards?: string[]; hand?: string }[];
  potSize: number;
  board: string[];
  /** compact engine-written line, e.g. "Vex raised pre, c-bet flop, Duchess folded river" */
  keyActions: string;
  eliminated: string[];
  /** The end of a bet nobody called, which went back. Not in `amountWon`. */
  returned?: { name: string; amount: number };
  /** Everyone who reached showdown and their cards — absent when the pot was folded to. */
  showdown?: { name: string; cards: string[]; hand?: string }[];
  /** Nobody called, and the winner turned their cards over anyway (lib/game/show.ts). */
  shown?: { name: string; cards: string[]; hand?: string; bluff?: boolean };
  /**
   * What a mood did in this hand (lib/game/tell.ts): a bold or reckless character put chips in with next to nothing, or a
   * cautious or scared one `folded` to the person who made them so. `by` is that person. Never says what a folded hand was.
   */
  tell?: { name: string; style: 'scared' | 'cautious' | 'bold' | 'reckless'; put: number; by?: string; folded?: true };
  /** A friend who never bet a strong hand against a person, or an enemy who paid to see them with nothing (lib/game/bond.ts). Both showed their cards. */
  bond?: { name: string; toward: string; relation: Relation; did: 'checked' | 'called' | 'paid'; put: number };
  /** Everything on one hand before the cards were dealt: the character who said yes, and its mood then (lib/game/duel.ts). */
  duel?: { name: string; style: string };
  /** What people said about their own cards in this hand, and whether it was true (lib/game/word.ts). Only for cards that were seen. */
  words?: { name: string; says: Claim['says']; words: string; kept: boolean }[];
}

/** A person said something about their own cards while they held them. What the judge heard, not whether it is true. */
export interface Claim {
  hand: number;
  by: string;
  says: 'strong' | 'weak';
  words: string;
  /** How many cards lay on the board then, and how many moves had been made in the hand. */
  board: number;
  moves: number;
}

/** A person watched the character whose bet they faced (lib/game/signs.ts). */
export interface Look {
  hand: number;
  street?: Street;
  by: string;
  bot: string;
  sign: SignId;
  /** What was behind it. In a view only when everybody has seen the cards. */
  had?: 'weak' | 'good';
  /** From an earlier night with the same people. `hand` is a number of that night. */
  before?: true;
  /** Not seen but heard, before the first hand. */
  tip?: true;
}

// ---- Message system (werewolf-style recipient targeting) ----

export const RECIPIENT_ALL = 'ALL';

/**
 * The chat router's identity: the floor supervisor who decides who gets a turn to talk.
 * Distinct from the dealer voice ('GM') that narrates hands, and from the dealer BUTTON
 * the engine rotates.
 */
export const PIT_BOSS = 'Pit Boss';

export type MessageType =
  | 'GM_COMMAND'
  | 'GAME_STORY'
  | 'BOT_ANSWER'
  | 'BOT_INTRO'
  | 'TABLE_TALK' // tableTalk attached to a betting action
  | 'GAME_ACTION' // engine-written action line ("Vex raises to 600")
  | 'HUMAN_PLAYER_MESSAGE'
  | 'HAND_RESULT'
  | 'SHOWN' // engine-written: a winner nobody called turned their cards over (lib/game/show.ts)
  | 'BOARD' // engine-written: the cards a street brought
  | 'PLAY_STYLE' // engine-written: a bot's play style moved, and why (lib/game/play-style.ts)
  | 'RELATION'
  /** Seen cards have proven somebody's word true or false. */
  | 'WORD' // engine-written: what a bot thinks of somebody moved, and why (lib/game/relations.ts)
  | 'COMPACTION' // "X files away what the table has shown" — memory events in the feed
  | 'GM_ROUTER_SELECTION' // hidden: router reasoning
  | 'SYSTEM_ERROR';

export interface GameMessage {
  id?: string; // `${counter:06d}-${author}-to-${recipient}`
  recipientName: string;
  authorName: string;
  msg: unknown; // string for human/GM, structured object for AI output
  messageType: MessageType;
  handNumber: number;
  timestamp: number;
  cost?: number;
}

// ---- The game doc ----

/**
 * The two independent lanes of work. Each has its own pump, its own queue, and its own
 * error slot: a bot failing to speak must not stop the cards, and a failed betting
 * decision must not silence the table.
 */
export type Lane = 'game' | 'chat';

/** Why the Pit Boss is being asked to route: what just happened that might draw replies. */
export type RoutingCauseKind = 'human' | 'reaction' | 'nudge';

export interface RoutingCause {
  kind: RoutingCauseKind;
  /** Who spoke, for 'human' and 'reaction'. */
  author?: string;
  text?: string;
}

/**
 * A failed step, kept on its lane until a retry succeeds. It stops that lane's pump, drives
 * the lane's error banner, and rides back into the next attempt's prompt (`retryNote`) so
 * the model is told what went wrong instead of blindly repeating the same call.
 */
export interface GameErrorState {
  /** Shown to the player, in plain language. */
  message: string;
  /** Technical cause — surfaced in the prompt on retry and in logs, not in the banner. */
  details: string;
  failedAction: string;
  /** Whose call failed: a bot name, or PIT_BOSS. */
  actor?: string;
  /** The model that failed, for the banner and for offering a different one. */
  model?: string;
  /**
   * Whether there is still a pending step to replay. False when the failure left nothing
   * queued — a routing call decides *who* speaks, so when it fails there is no bot to try
   * again. The player recovers by saying something else or nudging the table instead, and
   * the banner offers no Retry.
   */
  retryable: boolean;
  /** Set when a spending limit stopped the lane, not a broken call: no other model helps. */
  limit?: { resetsAt?: number };
  timestamp: number;
}

/**
 * What Retry leaves behind for the next attempt. Set when the player clears a lane's
 * error, consumed by the next call in that lane: the hint is appended to the prompt so the
 * model is told why the last attempt failed, and `model` (from "Retry with another model")
 * substitutes for exactly one call without changing the character's real model.
 */
export interface RetryPlan {
  /** Whose call failed — the hint and model apply to this player only. */
  actor: string;
  /**
   * Why the previous attempt failed. Only set for response-format failures — a timeout or 5xx
   * has nothing to tell the model — and never together with `model`: a different model has not
   * made the mistake being described.
   */
  hint?: string;
  model?: string;
}

export interface Game {
  id: string;
  theme: string;
  scene: string; // why these characters sat down at this table
  /** The same characters' second night is 2. Missing in the first (lib/game/rematch.ts). */
  night?: number;
  /** In a rematch: how many of the nights before each of them won, by name (lib/game/series.ts). */
  nightsWon?: Record<string, number>;
  /** In a rematch: the character who sent the host home the night before (lib/game/dares.ts). */
  rival?: string;
  /** What the characters have heard about the host, fixed when the table opens (lib/game/record.ts). */
  reputation?: string;
  status: GameState;
  createdBy: string; // the host's email; empty in a guest's view
  createdWithTier: string;
  humanPlayerName: string;
  /** When the hand last moved on. The clock for people counts from here. */
  movedAt?: number;
  /** The key in the host's invite link. Never in a guest's view. */
  invite?: string;
  /** The emails of the people who joined, for finding their tables. On the server only. */
  guests?: string[];
  /** The guest whose page runs the bots while the host is gone (lib/game/driver.ts). Server only. */
  driver?: string | null;
  /** In a guest's view: this page runs the bots now. Never stored. */
  drives?: boolean;
  /** The emails on the bill with nothing left, as the last check found them. The others pay (lib/game/bill.ts). Server only. */
  noMoney?: string[];
  /** By email, what this table has taken from each account, in USD. Server only. */
  paidBy?: Record<string, number>;
  /** In the view of a table with several people: who shares the cost, whom the others cover, and one's own sum. Never stored. */
  bill?: { pays: string[]; covered: string[]; mine: number };
  seats: Seat[];
  bots: Bot[];
  buttonSeat: number;
  /** Where the blinds were in the last hand, for the next one (lib/game/flow.ts). */
  blindSeats?: { small: number; big: number };
  blindLevel: number;
  handNumber: number;
  hand: HandState | null; // engine-owned; null between hands
  gameQueue: GameEvent[];
  chatQueue: ChatEvent[];
  messageCounter: number;
  handHistory: HandRecord[];
  /** By bot name; a bot without an entry is steady. Changed only in a transaction (lib/game/feelings.ts). */
  playStyles?: Record<string, PlayStyleState>;
  /** By bot name, then by the other player's name; no entry is neutral. Changed like playStyles. */
  relations?: Record<string, Record<string, RelationState>>;
  /** Which sign of a bot mostly means what. Dealt at the first look, on the server only (lib/game/signs.ts). */
  signs?: Record<string, { weak: SignId; good: SignId }>;
  /** Written by `watchBettor` alone. A view holds the viewer's own. */
  looks?: Look[];
  /** What people claim about their cards in this hand. Written by the judge of table talk alone. A view holds the viewer's own. */
  claims?: Claim[];
  /** What a person's word was worth on earlier nights with these characters. */
  wordBefore?: Record<string, { kept: number; lied: number }>;
  gameMasterAiType: string;
  /** GM-model usage (dealer narration + Pit Boss routing), accumulated by cost tracking. */
  gameMasterTokenUsage?: TokenUsageTotals;
  /** Model cost (pre-markup) of every AI call this game has made, in USD — images included. */
  totalGameCost?: number;
  /** The image share of totalGameCost (portrait sheets, scenes), in USD. */
  totalImagesCost?: number;
  /** Player-chosen art direction for every picture in this game (sanitized; image prompts only). */
  artStyle?: string;
  /**
   * Portraits and scenes (lib/images). Owned by the image pipeline, which runs beside the game
   * pump — so saveGame never writes it back (a pump save would clobber a finished draw).
   */
  images?: GameImages;
  /** Per-lane retry state. A set error stops that lane's pump until the player retries. */
  gameError?: GameErrorState | null;
  chatError?: GameErrorState | null;
  /** Who is calling which bot's model right now (lib/game/lease.ts). */
  leases?: Record<string, { token: string; until: number } | null>;
  gameRetry?: RetryPlan | null;
  chatRetry?: RetryPlan | null;
  createdAt: number;
  // No `expireAt` here on purpose: it is a storage-only Firestore Timestamp (lib/game/ttl.ts),
  // written at creation, never saved back by the pump and never sent to the client.
}

/** Where a portrait card was cut from its sheet and the circle inside it (library shape). */
export interface PortraitFraming {
  card: { left: number; top: number; width: number; height: number };
  circle: { x: number; y: number; d: number };
}

export interface PortraitEntry {
  framing: PortraitFraming;
  /** CSS background-size / background-position that frame the circle on the card image. */
  bg: { size: string; position: string };
}

export type ImagesStatus = 'pending' | 'generating' | 'ready' | 'failed';

export interface ImageRefusal {
  kind: 'cast' | 'scene';
  at: number;
  message: string;
}

export interface GameImages {
  status: ImagesStatus;
  /** When the current draw claimed the game — a stale 'generating' may be reclaimed. */
  claimedAt?: number;
  /** Cache-buster for the image route; changes whenever the stored images change. */
  version?: number;
  /** Portrait per image key: `p{seatIndex}` for every seat, `dealer` for the GM. */
  portraits?: Record<string, PortraitEntry>;
  /** A welcome scene is stored under the `scene-welcome` key. */
  scene?: boolean;
  /** The image model declined a draw (its safety filter) — kept for the record. */
  refusals?: ImageRefusal[];
}
