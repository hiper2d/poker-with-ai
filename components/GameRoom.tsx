'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { applyTheme, THEMES, useTheme } from '@/components/ThemeSwitcher';
import {
  advanceChat,
  advanceGame,
  changeBotModel,
  changeGmModel,
  continueChat,
  humanAction,
  nextHand,
  doubleOrNothing,
  passTurn,
  skipToEnd,
  takeOver,
  watchBettor,
  retryLane,
  showCards,
  selectChatSpeakers,
  sendChatMessage,
} from '@/app/actions/play-actions';
import { getModelAccess } from '@/app/actions/user-actions';
import { ensurePortraits, getGame, playAgain } from '@/app/actions/game-actions';
import ModelSelect from '@/components/ModelSelect';
import { Avatar, Button, CapsLabel, ChatBubble, Pill, PlayingCard, SeatPill, TableFelt } from '@/components/ui';
import { PlayStyleFace, RelationFace } from '@/components/ui/Faces';
import InviteDialog from '@/components/InviteDialog';
import { showOffer } from '@/lib/game/show';
import { claimOf, trustOf, TRUST_MEANS, wordOf, worthText } from '@/lib/game/word';
import { bothAlike, GOOD_MEANS, canWatch, countText, EASE, lookLine, pastLooks, signCounts, SIGNS, times } from '@/lib/game/signs';
import { duelOf, type Duel } from '@/lib/game/duel';
import { canPlayOut } from '@/lib/game/play-out';
import { watchTable } from '@/lib/watch-table';
import { turnEnds } from '@/lib/game/clock';
import { beforeRunOut, isBehind, laterLog } from '@/lib/game/live-view';
import { overdueAt } from '@/lib/game/driver';
import ShownHand from '@/components/ui/ShownHand';
import { GAME_CONFIG } from '@/config/game';
import { findModelConfig } from '@/config/models';
import { imagesInFlight, portraitOf, sceneUrlOf } from '@/lib/images/view';
import { handSoFar, legalActions } from '@/lib/engine';
import type { ActionType, Card, HandState } from '@/lib/engine/types';
import { eventFeed, isBigMoment, headline, newestBanner, withSuits, type FeedItem } from '@/lib/game/event-feed';
import { STYLE_MEANS, styleOf } from '@/lib/game/play-style';
import { feels, RELATION_MEANS, relationOf } from '@/lib/game/relations';
import { raiseSizes, withinRange } from '@/lib/game/bet-size';
import { seriesLine } from '@/lib/game/series';
import { lastWords, nightOf, type NightLine } from '@/lib/game/night';
import { newName, recordLine, type PlayerRecord } from '@/lib/game/record';
import { getMyRecord } from '@/app/actions/user-actions';
import { daresDone, daresOf, type Dare } from '@/lib/game/dares';
import { beforePayout, cardText, chipsOf, finalPlace, isSettled, lastStand, nameList, ordinal, resultView, runOut, winningHand, type ResultView } from '@/lib/game/result-view';
import { chatBudget, liveBots } from '@/lib/game/chat-router';
import { getModelPickerOptions, type ModelPickerOption } from '@/lib/model-access';
import type { Game, GameErrorState, Lane, GameMessage, TokenUsageTotals } from '@/models/game';
import { playerMessage } from '@/lib/player-error';

const AVATAR_COLORS = ['#5c8f7b', '#8d6a3f', '#a35f6d', '#4f6f8f', '#96608f', '#6f8f4f', '#8f7b4f'];
const PUMP_DELAY_MS = 600;
/** Between steps of a hand the player is out of: nothing to decide, so nothing to wait for. */
const WATCHING_DELAY_MS = 150;
/** All in: how long each board stands before the next card, the look at the open hands first. */
const RUN_OUT_MS: Record<number, number> = { 0: 1500, 3: 1500, 4: 1700, 5: 1300 };
/** Watching to the end: time to read a result. */
const AUTO_DEAL_MS = 3500;
/** The same when nobody had to show: there is little to read. */
const AUTO_DEAL_FOLDED_MS = 1200;
const BUBBLE_MS = 15_000;
const TALK_TYPES = ['TABLE_TALK', 'BOT_ANSWER', 'BOT_INTRO'];
/** What got to somebody, and why. Part of the conversation, so it shows even when events are hidden. */
const FEELING_TYPES = ['PLAY_STYLE', 'RELATION'];
/** From here on the player gets told that the table is running out of things to say. In a single hand only before the last reply: the next hand brings new ones. */
const LOW_BUDGET_WARNING = { game: 3, hand: 1 };
/** The rail shows only the tail of the log, counted in what is on the screen. Older talk has
 *  been absorbed into bot memory. */
const CHAT_FEED_LIMIT = 50;
/** How long the news of a dare stays. */
const DARE_MS = 5000;

/** Portrait draws take ~20-40 s; poll for ~3 minutes, then give up quietly (initials stay). */
const IMAGE_POLL_MS = 4_000;
const IMAGE_POLL_LIMIT = 45;

/** The pot on the felt. Once the hand is settled, what was won: uncalled chips have gone back. */
function potOf(game: Game): number {
  const settled = game.hand?.complete && game.handHistory.find((h) => h.handNumber === game.handNumber);
  if (settled) return settled.potSize;
  return game.hand?.players.reduce((sum, p) => sum + p.totalCommitted, 0) ?? 0;
}

interface OpenHand {
  cards: string[];
  hand?: string;
  won?: boolean;
}

/** The hands lying open while the board runs out: all bets are in, the pot isn't paid yet. */
function openHands(game: Game): Map<string, OpenHand> | null {
  const live = game.hand?.complete && !isSettled(game) ? game.hand.players.filter((p) => !p.folded && p.holeCards) : [];
  return live.length > 1 ? new Map(live.map((p) => [p.name, { cards: p.holeCards! }])) : null;
}

/** The hands that lie open after a hand: everybody who had to show, or the one who wanted to. */
function shownHands(game: Game): Map<string, OpenHand> | null {
  const record = game.handHistory.at(-1);
  if (!isSettled(game) || record?.handNumber !== game.handNumber) return openHands(game);
  const open = record.showdown ?? (record.shown ? [record.shown] : []);
  return new Map(open.map(({ name, cards, hand }) => [name, { cards, hand, won: record.winners.some((w) => w.name === name) }]));
}

/** Several open hands need the room that a speech bubble would take. */
const noBubbles = (shown: Map<string, OpenHand> | null): boolean => (shown?.size ?? 0) > 1;

function avatarColor(game: Game, name: string): string {
  const idx = game.bots.findIndex((b) => b.name === name);
  return idx >= 0 ? AVATAR_COLORS[idx % AVATAR_COLORS.length] : '#d8b25a';
}

const DESKTOP_QUERY = '(min-width: 1024px)';

/** Tracks the desktop breakpoint. The server snapshot says desktop, so SSR markup matches. */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(DESKTOP_QUERY);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  );
}

/**
 * Layout mode per the mobile handoff spec: below the desktop breakpoint the shell is
 * orientation-driven — portrait stacks the action panel under the felt, landscape docks
 * it as a right-hand rail. SSR snapshot says desktop; the client corrects on mount.
 */
type ViewMode = 'desktop' | 'portrait' | 'landscape';
function useViewMode(): ViewMode {
  const [mode, setMode] = useState<ViewMode>('desktop');
  useEffect(() => {
    const update = () =>
      setMode(
        window.innerWidth >= 1024
          ? 'desktop'
          : window.innerHeight >= window.innerWidth
            ? 'portrait'
            : 'landscape',
      );
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return mode;
}

/**
 * Seat rings from the handoff spec (percent of the felt box; anchor c=centered,
 * l=extends right, r=extends left so side seats stay on-screen). Slot 0 is the human;
 * the 6-seat rows are the spec's, smaller tables interpolate the same shape.
 */
const RING: Record<'portrait' | 'landscape', Record<number, [number, number, 'c' | 'l' | 'r'][]>> = {
  portrait: {
    // The side seats sit below the board, which five cards make as wide as the felt.
    6: [[50, 104, 'c'], [1, 83, 'l'], [15, -4, 'c'], [50, -17, 'c'], [85, -4, 'c'], [99, 83, 'r']],
    5: [[50, 104, 'c'], [1, 83, 'l'], [25, -12, 'c'], [75, -12, 'c'], [99, 83, 'r']],
    // Beside the board there is no room for the cards they show.
    4: [[50, 104, 'c'], [4, 10, 'l'], [50, -16, 'c'], [96, 10, 'r']],
    // Far enough apart for "raise · 7,750" on both, and for the face between them.
    3: [[50, 104, 'c'], [1, -10, 'l'], [99, -10, 'r']],
    2: [[50, 104, 'c'], [50, -16, 'c']],
  },
  landscape: {
    6: [[50, 104, 'c'], [1, 52, 'l'], [20, -8, 'c'], [50, -16, 'c'], [80, -8, 'c'], [99, 52, 'r']],
    5: [[50, 104, 'c'], [1, 48, 'l'], [28, -12, 'c'], [72, -12, 'c'], [99, 48, 'r']],
    4: [[50, 104, 'c'], [1, 46, 'l'], [50, -16, 'c'], [99, 46, 'r']],
    3: [[50, 104, 'c'], [20, -8, 'l'], [80, -8, 'r']],
    2: [[50, 104, 'c'], [50, -16, 'c']],
  },
};

/** Whose seat a line about a mood belongs to. */
function feelingOf(game: Game, m: GameMessage): string {
  const text = String(m.msg);
  const about = game.bots.find((b) => text.startsWith(`${b.name} `) && m.messageType === 'RELATION') ?? game.bots.find((b) => text.includes(`: ${b.name} is `));
  return (about ?? game.bots.find((b) => text.startsWith(`${b.name} `)) ?? game.bots[0]).name;
}

/** Nothing left to play for: the game is over, or the player went out. */
function isOut(game: Game): boolean {
  // Won, a moment before the table is closed: there is no next hand to offer.
  const decided = game.status === 'HAND_RESULTS' && game.seats.filter((s) => s.status === 'active').length < 2;
  return game.status === 'GAME_OVER' || decided || game.seats.some((s) => s.isHuman && s.status === 'eliminated');
}

/** The player has folded or is out, and the others play on. */
function isWatching(game: Game): boolean {
  return !game.hand?.complete && (game.hand?.players.find((p) => p.name === game.humanPlayerName)?.folded ?? true);
}

/** What the player claims about their cards in this hand, as the table took it. */
const claimInPlay = (game: Game) =>
  game.status === 'BETTING' && !isWatching(game) ? claimOf(game, game.humanPlayerName)?.says : undefined;

/** May this page deal and let the bots play? */
const runsTable = (game: Game): boolean => !!game.createdBy || !!game.drives;

function isHumanTurn(game: Game): boolean {
  return (
    game.status === 'BETTING' &&
    !!game.hand &&
    !game.hand.complete &&
    game.hand.toAct === game.humanPlayerName
  );
}

function fmtTime(ts: number): string {
  const d = new Date(ts);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

interface HumanLegal {
  callAmount: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  pot: number;
}

function humanLegal(hand: HandState, name: string): HumanLegal | null {
  const me = hand.players.find((p) => p.name === name);
  if (!me) return null;
  const myStack = me.startingStack - me.totalCommitted;
  const callAmount = Math.min(hand.currentBet - me.streetCommitted, myStack);
  const maxRaiseTo = me.streetCommitted + myStack;
  return {
    callAmount,
    // On your turn the engine decides: no raise when nobody is left to call it.
    canRaise: hand.toAct === name ? legalActions(hand).actions.some((a) => a === 'bet' || a === 'raise') : maxRaiseTo > hand.currentBet,
    minRaiseTo: Math.min(hand.currentBet + hand.minRaise, maxRaiseTo),
    maxRaiseTo,
    pot: hand.players.reduce((sum, p) => sum + p.totalCommitted, 0),
  };
}

export default function GameRoom({
  game: initialGame,
  messages: initialMessages,
  shared = false,
}: {
  game: Game;
  messages: GameMessage[];
  /** Invites are open: other people may sit here, so the page follows what they do. */
  shared?: boolean;
}) {
  const [game, setGame] = useState(initialGame);
  /** The host deleted the table while this page was open. */
  const [gone, setGone] = useState(false);
  // The host's page drives the bots. A guest's page only plays its own seat and follows.
  const hosting = !!initialGame.createdBy;
  const canInvite = shared && hosting;
  /** This page runs the bots: the host's, or a guest's while the host is gone. */
  const driving = hosting || !!game.drives;
  const [messages, setMessages] = useState(initialMessages);
  const [error, setError] = useState<string | null>(null);
  // Per-lane failures: the cards and the table talk stop and recover independently.
  const [gameError, setGameError] = useState<GameErrorState | null>(initialGame.gameError ?? null);
  const [chatError, setChatError] = useState<GameErrorState | null>(initialGame.chatError ?? null);
  const [acting, setActing] = useState(false);
  const isDesktop = useIsDesktop();
  // null = no explicit choice yet — the rail follows the breakpoint (auto-hidden on mobile).
  const [railPref, setRailPref] = useState<boolean | null>(null);
  const railOpen = railPref ?? isDesktop;
  const [pumpTick, setPumpTick] = useState(0);
  const [chatTick, setChatTick] = useState(0);
  // Bots whom the last message would have moved if words hadn't already in this hand.
  const [heardEnough, setHeardEnough] = useState<string[]>([]);
  // And those who can't get any angrier, friendlier or more afraid.
  const [heardFull, setHeardFull] = useState<string[]>([]);
  const [heardEarly, setHeardEarly] = useState<string[]>([]);
  // What the table took the player's words about their own cards for. From the game, so a reload keeps it.
  const claimNow = claimInPlay(game);
  const [bubbles, setBubbles] = useState<Record<string, string>>({});
  // Who is queued to speak, in order — [0] is talking now. Mirrors the server's chatQueue.
  const [chatQueue, setChatQueue] = useState<string[]>(initialGame.chatQueue.map((e) => e.actor));
  // Full-text popup for a truncated "last event" banner.
  const [eventOpen, setEventOpen] = useState(false);
  // Seat dialog: the clicked bot's name — current model, spend so far, model switch.
  const [botDialog, setBotDialog] = useState<string | null>(null);
  // Game dialog (click the theme name / the mobile state chip): stats, cost, Pit Boss.
  const [gameDialog, setGameDialog] = useState(false);
  // Mobile shell state: talk sheet/panel, menu sheet, unread-talk badge.
  const mode = useViewMode();
  const [talkOpen, setTalkOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [inviting, setInviting] = useState(false);
  const talkCount = messages.filter((m) => TALK_TYPES.includes(m.messageType)).length;
  const [talkSeen, setTalkSeen] = useState(talkCount);
  if ((talkOpen || mode === 'desktop') && talkSeen !== talkCount) setTalkSeen(talkCount);
  const unread = Math.max(0, talkCount - talkSeen);
  const gameRef = useRef(game);
  const inFlightRef = useRef(false);
  const chatInFlightRef = useRef(false);
  // Pump cancellation — shared refs so a StrictMode remount can revive an in-flight loop.
  const pumpCancelledRef = useRef(false);
  const chatCancelledRef = useRef(false);
  const chatRemainingRef = useRef(initialGame.chatQueue.length);
  const bubbleSeenRef = useRef(new Set(initialMessages.map((m) => m.id)));
  const bubbleTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  gameRef.current = game;
  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  /** Put a step on the table. When everybody is all in, the rest of the board comes card by card. */
  const showingRef = useRef<Promise<void>>(Promise.resolve());
  const show = useCallback(async (next: Game, log: GameMessage[]) => {
    const before = gameRef.current.hand?.handNumber === next.handNumber ? gameRef.current.hand.board.length : 0;
    const boards = runOut(before, next.hand);
    // Who called is no secret. Without it the headline still names the bet while the cards come.
    if (boards.length) setMessages((prev) => laterLog(prev, beforeRunOut(prev, log)));
    for (const cards of boards) {
      setGame({ ...beforePayout(next), hand: { ...next.hand!, board: next.hand!.board.slice(0, cards) } });
      await new Promise((r) => setTimeout(r, RUN_OUT_MS[cards] ?? 1500));
    }
    setGame(next);
    setMessages((prev) => laterLog(prev, log));
  }, []);
  /** One after the other: news from the others must not show the result while the board still runs out. */
  const present = useCallback(
    (next: Game, log: GameMessage[]) => (showingRef.current = showingRef.current.then(() => show(next, log))),
    [show],
  );

  // Portraits are drawn beside the game (lib/images): poll until the draw lands, merging only
  // what the image pipeline owns so a poll never rolls back the hand in progress. A game still
  // `pending` on arrival means createGame's after() never ran — ask the server to start it.
  const imagesPending = imagesInFlight(game);
  useEffect(() => {
    if (!imagesPending) return;
    if (gameRef.current.images?.status === 'pending') void ensurePortraits(gameRef.current.id).catch(() => {});
    let polls = 0;
    const timer = setInterval(async () => {
      if (++polls > IMAGE_POLL_LIMIT) return clearInterval(timer);
      try {
        const fresh = await getGame(gameRef.current.id);
        if (imagesInFlight(fresh)) return;
        setGame((prev) => ({
          ...prev,
          images: fresh.images,
          totalGameCost: fresh.totalGameCost,
          totalImagesCost: fresh.totalImagesCost,
        }));
      } catch {
        // transient — the next tick retries
      }
    }, IMAGE_POLL_MS);
    return () => clearInterval(timer);
  }, [imagesPending]);

  // Seat speech bubbles: any new talk message from a bot pops up at its seat, then fades.
  useEffect(() => {
    for (const m of messages) {
      if (!m.id || bubbleSeenRef.current.has(m.id)) continue;
      bubbleSeenRef.current.add(m.id);
      if (!TALK_TYPES.includes(m.messageType) || typeof m.msg !== 'string') continue;
      const name = m.authorName;
      const text = m.msg;
      setBubbles((b) => ({ ...b, [name]: text }));
      bubbleTimersRef.current.push(
        setTimeout(
          () => setBubbles((b) => (b[name] === text ? { ...b, [name]: '' } : b)),
          BUBBLE_MS,
        ),
      );
    }
  }, [messages]);
  useEffect(() => () => bubbleTimersRef.current.forEach(clearTimeout), []);

  // Chat pump — fully independent of the game pump; drains intros/replies in parallel.
  //
  // The cancel flag is a shared ref, NOT an effect-local variable: StrictMode mounts run
  // effect → cleanup → effect synchronously, and with a local flag the first invocation's
  // in-flight loop would see itself cancelled, discard its result, and die while the second
  // invocation bails on the inFlight guard — leaving no pump at all. Re-arming the shared
  // ref revives the surviving loop; results are applied unconditionally (a setState after a
  // real unmount is a no-op).
  useEffect(() => {
    if (!driving) return;
    chatCancelledRef.current = false;
    const run = async () => {
      if (chatInFlightRef.current) return;
      chatInFlightRef.current = true;
      try {
        while (!chatCancelledRef.current && chatRemainingRef.current > 0) {
          const res = await advanceChat(gameRef.current.id);
          // Its log may already know how the hand ends whose board is still coming.
          await showingRef.current;
          chatRemainingRef.current = res.queue.length;
          setChatQueue(res.queue);
          setMessages((prev) => laterLog(prev, res.messages));
          setChatError(res.chatError);
          if (!res.progressed) break;
          await new Promise((r) => setTimeout(r, 400));
        }
      } catch {
        // chat failures never block the game — it will retry on the next send/mount
      } finally {
        chatInFlightRef.current = false;
      }
    };
    void run();
    return () => {
      chatCancelledRef.current = true;
    };
  }, [chatTick, driving]);

  const onSendChat = useCallback(async (text: string): Promise<string | void> => {
    // Optimistic echo: the server persists the message before the Pit Boss routing call,
    // so it's safe to show immediately instead of waiting out an LLM round-trip. The
    // authoritative list from the action replaces it; a failed send takes it back.
    const echo: GameMessage = {
      id: `local-${Date.now()}`,
      recipientName: 'ALL',
      authorName: gameRef.current.humanPlayerName,
      msg: text,
      messageType: 'HUMAN_PLAYER_MESSAGE',
      handNumber: gameRef.current.handNumber,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, echo]);
    try {
      const res = await sendChatMessage(gameRef.current.id, text);
      if (res.rejected) {
        // The content screen refused it: nothing was saved, so drop the echo and hand the
        // reason back to the composer, which keeps the draft for rephrasing.
        setMessages((prev) => prev.filter((m) => m.id !== echo.id));
        return res.rejected.message;
      }
      chatRemainingRef.current = res.queue.length;
      setChatQueue(res.queue);
      setMessages((prev) => laterLog(prev, res.messages));
      setChatError(res.chatError);
      if (res.heard) setGame((g) => ({ ...g, ...res.heard!.feelings, ...(res.heard!.claim ? { claims: [res.heard!.claim] } : {}) }));
      setHeardEnough(res.heard?.enough ?? []);
      setHeardFull(res.heard?.full ?? []);
      setHeardEarly(res.heard?.early ?? []);
      setChatTick((t) => t + 1);
    } catch (e) {
      setMessages((prev) => prev.filter((m) => m.id !== echo.id));
      throw e; // submit() restores the draft
    }
  }, []);

  const onNudge = useCallback(async () => {
    const res = await continueChat(gameRef.current.id);
    chatRemainingRef.current = res.queue.length;
    setChatQueue(res.queue);
    setMessages((prev) => laterLog(prev, res.messages));
    setChatError(res.chatError);
    setChatTick((t) => t + 1);
  }, []);

  const onPickSpeaker = useCallback(async (name: string) => {
    const res = await selectChatSpeakers(gameRef.current.id, [name]);
    chatRemainingRef.current = res.queue.length;
    setChatQueue(res.queue);
    setMessages((prev) => laterLog(prev, res.messages));
    setChatError(res.chatError);
    setChatTick((t) => t + 1);
  }, []);

  // Game pump — one server step at a time until it's the human's turn, the between-hands
  // break (HAND_RESULTS waits for "Deal next hand"), or game over.
  // Shared cancel ref for the same StrictMode reason as the chat pump above.
  useEffect(() => {
    if (!driving) return;
    pumpCancelledRef.current = false;
    const run = async () => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        while (!pumpCancelledRef.current) {
          const g = gameRef.current;
          // A result waits for the player's click, unless it decided the game.
          const lingering = g.status === 'HAND_RESULTS' && g.seats.filter((s) => s.status === 'active').length > 1;
          if (isHumanTurn(g) || lingering || g.status === 'GAME_OVER') break;
          const res = await advanceGame(g.id);
          await present(res.game, res.messages);
          setChatQueue(res.game.chatQueue.map((e) => e.actor));
          setGameError(res.gameError);
          // A bot's table talk drew replies — wake the chat pump to play them out.
          if (res.chatQueued) {
            chatRemainingRef.current = res.chatQueued;
            setChatTick((t) => t + 1);
          }
          if (!res.progressed) break;
          await new Promise((r) => setTimeout(r, isWatching(res.game) ? WATCHING_DELAY_MS : PUMP_DELAY_MS));
        }
      } catch (e) {
        setError(playerMessage(e));
      } finally {
        inFlightRef.current = false;
      }
    };
    void run();
    return () => {
      pumpCancelledRef.current = true;
    };
  }, [pumpTick, present, driving]);

  // A person who lets the others wait too long is passed over. The server checks the time again.
  const clockEnds = shared ? turnEnds(game) : null;
  useEffect(() => {
    if (clockEnds === null) return;
    // Asked again until it works: this computer's clock may be ahead of the server's.
    const timer = setInterval(() => {
      if (Date.now() > clockEnds + 1000) void passTurn(gameRef.current.id).catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [clockEnds]);

  // The host's page is gone: a guest's takes over. Asked again, because a model may still be at work.
  const overdue = shared && !driving ? overdueAt(game) : null;
  useEffect(() => {
    if (overdue === null) return;
    const timer = setInterval(() => {
      if (Date.now() > overdue + 1000) void takeOver(gameRef.current.id).catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [overdue]);

  // What the others do. Never over a step of this page's own that is still on its way.
  const actingRef = useRef(false);
  const offeredRef = useRef<Game | null>(null);
  useEffect(() => {
    if (!shared) return;
    return watchTable(gameRef.current.id, () => messagesRef.current, (now) => {
      if (actingRef.current || inFlightRef.current) return false;
      if (isBehind(now.game, { game: gameRef.current, messages: messagesRef.current })) return true;
      if (chatInFlightRef.current) {
        // The cards don't wait for the talk. The queue does: this view comes again when the talk is done.
        if (offeredRef.current !== now.game) {
          offeredRef.current = now.game;
          void present(now.game, now.messages);
          setGameError(now.game.gameError ?? null);
          setPumpTick((t) => t + 1);
        }
        return false;
      }
      void present(now.game, now.messages);
      setChatQueue(now.game.chatQueue.map((e) => e.actor));
      setGameError(now.game.gameError ?? null);
      setChatError(now.game.chatError ?? null);
      // Somebody's move or words may have left work for the bots.
      chatRemainingRef.current = now.game.chatQueue.length;
      setChatTick((t) => t + 1);
      setPumpTick((t) => t + 1);
      return true;
    }, () => setGone(true));
  }, [shared, present]);

  /**
   * Retry a stopped lane: clearing the error IS the retry. The server swaps it for a
   * one-shot hint (plus a model, if the player picked one), and waking that lane's pump
   * re-runs whatever step is still pending — the queue head is untouched, so a bot that
   * failed to speak speaks again.
   */
  const onRetry = useCallback(async (lane: Lane, model?: string) => {
    setError(null);
    await retryLane(gameRef.current.id, lane, model);
    if (lane === 'game') {
      setGameError(null);
      setPumpTick((t) => t + 1);
    } else {
      setChatError(null);
      setChatTick((t) => t + 1);
    }
  }, []);

  const onHumanAction = useCallback(async (type: ActionType, amount?: number) => {
    setActing(true);
    actingRef.current = true;
    setError(null);
    try {
      const res = await humanAction(gameRef.current.id, type, amount);
      await present(res.game, res.messages);
      setPumpTick((t) => t + 1);
    } catch (e) {
      setError(playerMessage(e));
    } finally {
      actingRef.current = false;
      setActing(false);
    }
  }, []);

  const [autoDeal, setAutoDeal] = useState(false);
  const onNextHand = useCallback(async () => {
    setActing(true);
    setError(null);
    try {
      const res = await nextHand(gameRef.current.id);
      setHeardEnough([]);
      setHeardFull([]);
      setHeardEarly([]);
      setGame(res.game);
      setMessages((prev) => laterLog(prev, res.messages));
      setPumpTick((t) => t + 1);
    } catch {
      // stale click (another tab already dealt) — resync via the pump. Watching stops, or it would ask for ever.
      setAutoDeal(false);
      setPumpTick((t) => t + 1);
    } finally {
      setActing(false);
    }
  }, []);

  const onDuel = useCallback(async () => {
    setActing(true);
    actingRef.current = true;
    setError(null);
    try {
      const res = await doubleOrNothing(gameRef.current.id);
      setHeardEnough([]);
      setHeardFull([]);
      setHeardEarly([]);
      await present(res.game, res.messages);
      setPumpTick((t) => t + 1);
    } catch (e) {
      setError(playerMessage(e));
    } finally {
      actingRef.current = false;
      setActing(false);
    }
  }, [present]);

  const onShow = useCallback(async () => {
    setActing(true);
    actingRef.current = true;
    setError(null);
    try {
      const res = await showCards(gameRef.current.id);
      setGame(res.game);
      setMessages((prev) => laterLog(prev, res.messages));
      setChatQueue(res.game.chatQueue.map((e) => e.actor));
      if (res.chatQueued) {
        chatRemainingRef.current = res.chatQueued;
        setChatTick((t) => t + 1);
      }
    } catch (e) {
      setError(playerMessage(e));
    } finally {
      actingRef.current = false;
      setActing(false);
    }
  }, []);

  const onLook = useCallback(async () => {
    setActing(true);
    actingRef.current = true;
    setError(null);
    try {
      setGame(await watchBettor(gameRef.current.id));
    } catch (e) {
      setError(playerMessage(e));
    } finally {
      actingRef.current = false;
      setActing(false);
    }
  }, []);

  const onSkip = useCallback(async () => {
    setActing(true);
    actingRef.current = true;
    setError(null);
    setAutoDeal(false);
    try {
      const res = await skipToEnd(gameRef.current.id);
      setHeardEnough([]);
      setHeardFull([]);
      setHeardEarly([]);
      await present(res.game, res.messages);
      setGameError(res.gameError);
      setChatQueue(res.game.chatQueue.map((e) => e.actor));
      if (res.chatQueued) {
        chatRemainingRef.current = res.chatQueued;
        setChatTick((t) => t + 1);
      }
    } catch (e) {
      setError(playerMessage(e));
    } finally {
      actingRef.current = false;
      setActing(false);
    }
  }, [present]);

  /** The first hand comes at once, or the button looks dead. */
  const onWatch = useCallback((on: boolean) => {
    setAutoDeal(on);
    if (on && gameRef.current.status === 'HAND_RESULTS') void onNextHand();
  }, [onNextHand]);

  // Out, and watching the others to the end: the next hand comes by itself. It stops when the page closes.
  const autoDue = autoDeal && !acting && isOut(game) && game.status === 'HAND_RESULTS';
  useEffect(() => {
    if (!autoDue) return;
    const timer = setTimeout(() => void onNextHand(), gameRef.current.handHistory.at(-1)?.showdown ? AUTO_DEAL_MS : AUTO_DEAL_FOLDED_MS);
    return () => clearTimeout(timer);
  }, [autoDue, game.handNumber, onNextHand]);

  const myTurn = isHumanTurn(game);
  // Stopped by an error or a limit: nobody is thinking, and the seats must not say so.
  const paused = !myTurn && !!(gameError || error);
  const newest = newestBanner(messages);
  // Another night with the same people opens with who won the last one, not with the blinds.
  const opening = (game.night ?? 1) > 1 && (!newest || String(newest.msg).startsWith('Hand #1:'));
  const lastEvent = (opening && messages.find((m) => m.messageType === 'GAME_STORY')) || newest;
  // Before the first deal, show the level the next hand will be played at instead of 0 · 0.
  const { smallBlind, bigBlind } =
    game.hand ?? GAME_CONFIG.blindLevels[game.blindLevel] ?? GAME_CONFIG.blindLevels[0];

  const dares = useMemo(() => daresOf(game, messages), [game, messages]);
  const [daresOpen, setDaresOpen] = useState(false);
  // The pill asks for a look until it got one, in the first hands of a night, and whenever a dare is one step away.
  const [daresSeen, setDaresSeen] = useState(false);
  const nearDare = dares.some((d) => d.near);
  const newDares = !daresSeen && game.handNumber <= 3 && dares.every((d) => d.state === 'open');
  const openDares = () => {
    setDaresOpen(true);
    setDaresSeen(true);
  };

  // Dialogs are shared between the desktop and mobile shells.
  const dialogs = (
    <>
      {gone && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-md">
          <div role="alertdialog" aria-label="This table is closed" className="r-md w-full max-w-sm border border-line bg-panel p-5 shadow-theme">
            <h2 className="font-serif text-2xl leading-tight text-cream">This table is closed</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-sage">The host has deleted it, so the game ends here.</p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              <Link href="/games/new" className="btn-gold inline-flex min-h-[46px] items-center px-5 text-[13px]">Host a table</Link>
              <Link href="/games" className="btn-moss inline-flex min-h-[46px] items-center px-5 text-[13px]">Your tables</Link>
            </div>
          </div>
        </div>
      )}
      {daresOpen && <DareDialog dares={dares} onClose={() => setDaresOpen(false)} />}
      <DareToast dares={dares} between={game.status === 'HAND_RESULTS'} onOpen={openDares} />
      {inviting && <InviteDialog gameId={game.id} onClose={() => setInviting(false)} />}
      {eventOpen && lastEvent && typeof lastEvent.msg === 'string' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-md"
          onClick={() => setEventOpen(false)}
        >
          <div
            className="w-full max-w-lg r-md border border-line bg-panel p-5 shadow-theme"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <div className="label-caps">Last event</div>
              <div className="text-[11px] tracking-[0.1em] text-sage">
                {fmtTime(lastEvent.timestamp)}
              </div>
            </div>
            <p className="font-serif text-xl leading-relaxed text-cream">{lastEvent.messageType === 'BOARD' ? headline(game, lastEvent) : withSuits(lastEvent.msg)}</p>
            <div className="mt-4 flex justify-end">
              <button
                onClick={() => setEventOpen(false)}
                className="r-sm border border-line px-4 py-2 text-[13px] text-sage transition hover:border-gold hover:text-cream"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {botDialog && !game.bots.some((b) => b.name === botDialog) && <PersonDialog game={game} name={botDialog} onClose={() => setBotDialog(null)} />}
      {botDialog && game.bots.some((b) => b.name === botDialog) && (
        <BotModelDialog
          game={game}
          botName={botDialog}
          onClose={() => setBotDialog(null)}
          onChanged={setGame}
        />
      )}
      {gameDialog && (
        <GameInfoDialog
          game={game}
          dares={dares}
          onDares={() => { setGameDialog(false); openDares(); }}
          onClose={() => setGameDialog(false)}
          onChanged={setGame}
          onSelectBot={(name) => {
            setGameDialog(false);
            setBotDialog(name);
          }}
        />
      )}
    </>
  );

  if (mode !== 'desktop') {
    const portrait = mode === 'portrait';
    const openTalk = () => {
      setTalkOpen((o) => !o);
      setMenuOpen(false);
      setGameDialog(false);
    };
    const table = (
      <MobileTable
        game={game}
        bubbles={bubbles}
        onDismissBubble={(name) => setBubbles((b) => ({ ...b, [name]: '' }))}
        onBotClick={(name) => setBotDialog(name)}
        orientation={mode}
        paused={paused}
      />
    );
    const chatProps = {
      game,
      messages,
      queue: chatQueue,
      onSend: onSendChat,
      onNudge,
      onPickSpeaker,
      chatError,
      onRetry,
      heardEnough,
      heardFull,
      heardEarly,
      heardClaim: claimNow,
      onFeeling: setBotDialog,
      open: true,
      overlay: false,
      onToggle: () => setTalkOpen(false),
    };
    return (
      <div className="fixed inset-0 z-30 flex flex-col overflow-hidden bg-page">
        <MobileTopBar
          game={game}
          lastEvent={isSettled(game) ? undefined : lastEvent}
          stateOpen={gameDialog}
          talkOpen={talkOpen}
          unread={unread}
          onMenu={() => {
            setMenuOpen(true);
            setTalkOpen(false);
            setGameDialog(false);
          }}
          onState={() => {
            setGameDialog(true);
            setMenuOpen(false);
            setTalkOpen(false);
          }}
          onTalk={openTalk}
          onEvent={() => setEventOpen(true)}
          // Upright, they are on the talk's strip under the felt, which goes when the night is over.
          dares={(!portrait || isOut(game)) && dares.length > 0 && <Pill className={`flex-none ${nearDare ? '!border-gold !text-gold-pale' : ''}`} selected={newDares && !nearDare} onClick={openDares}>{dareCount(dares)}</Pill>}
        />
        {(gameError || error) && (
          <FailureBanner lane="game" failure={gameError} fallbackMessage={error} onRetry={onRetry} compact />
        )}
        {portrait ? (
          <>
            {table}
            {/* At the end the last hand and the night's story need the room. The talk is behind its button. */}
            {/* The end of a night needs the room. The talk is behind its button then. */}
            {!talkOpen && !isOut(game) && <TalkPreview game={game} messages={messages} onOpen={openTalk} dares={dares} newDares={newDares || nearDare} onDares={openDares} />}
            <ActionPanel
              game={game}
              messages={messages}
              myTurn={myTurn}
              acting={acting}
              onAction={onHumanAction}
              onNextHand={onNextHand}
              onShow={onShow} onDuel={onDuel} onLook={onLook}
              onSkip={onSkip}
              autoDeal={autoDeal}
              onAutoDeal={onWatch}
              rail={false}
            />
            {talkOpen && (
              <>
                <div className="fixed inset-0 z-40 bg-black/60" onClick={() => setTalkOpen(false)} />
                <Rail variant="sheet" {...chatProps} />
              </>
            )}
          </>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1">
            {table}
            {talkOpen ? (
              <Rail variant="panel" {...chatProps} />
            ) : (
              <ActionPanel
                game={game}
                messages={messages}
                myTurn={myTurn}
                acting={acting}
                onAction={onHumanAction}
                onNextHand={onNextHand}
                onShow={onShow} onDuel={onDuel} onLook={onLook}
                onSkip={onSkip}
                autoDeal={autoDeal}
                onAutoDeal={onWatch}
                rail
              />
            )}
          </div>
        )}
        {menuOpen && (
          <MenuSheet
            game={game}
            onClose={() => setMenuOpen(false)}
            onInvite={canInvite ? () => { setMenuOpen(false); setInviting(true); } : undefined}
          />
        )}
        {dialogs}
      </div>
    );
  }

  return (
    // Pinned to the viewport edges instead of height-calc'd: every viewport unit fails
    // some mobile browser (dvh re-creates page scroll when the URL bar collapses, svh
    // leaves a dead strip when browser chrome is hidden). Fixed under the nav bar
    // (h-12/h-14 + 1px border), the document has no scrollable overflow at all.
    <div className="fixed inset-x-0 bottom-0 top-[calc(3rem+1px)] flex overflow-hidden sm:top-[calc(3.5rem+1px)]">
      <div className="flex min-w-0 flex-1 flex-col">
        {/* top bar — a single line on phones: "Hand" and the blinds give way first,
            then the theme name and the thinking notice truncate */}
        <div className="flex flex-none items-center gap-2.5 border-b border-line px-3 py-2 sm:gap-4 sm:px-6 sm:py-3 [@media(max-height:800px)]:!py-1.5">
          <button
            type="button"
            onClick={() => setGameDialog(true)}
            title={`${game.theme}: cost and Pit Boss model`}
            className="min-w-0 truncate text-left font-serif text-lg tracking-[0.01em] text-cream transition hover:text-gold-pale sm:text-xl"
          >
            {game.theme}
          </button>
          <div className="h-4 w-px flex-none bg-line" />
          <div className="flex flex-none items-center gap-2.5 text-xs uppercase tracking-[0.08em] text-sage">
            <span>
              <span className="hidden sm:inline">Hand </span>#{game.handNumber}
            </span>
            <span className="hidden text-sage opacity-50 sm:inline">/</span>
            <span className="hidden sm:inline">
              Blinds {smallBlind.toLocaleString()} · {bigBlind.toLocaleString()}
            </span>
            <span className="text-sage opacity-50">/</span>
            <span className="text-gold">
              {game.status === 'BETTING' && game.hand && !game.hand.complete
                ? game.hand.street
                : game.status.replaceAll('_', ' ').toLowerCase()}
            </span>
          </div>
          <div className="flex-1" />
          {/* Between hands the line below says so already, and while the player is in the hand so does the one beside their buttons. */}
          {!myTurn && (paused || (!isSettled(game) && (isWatching(game) || !game.hand?.toAct))) && (
            <span className="min-w-0 truncate text-[11px] uppercase tracking-[0.08em] text-gold-pale">
              {paused
                ? 'paused'
                : game.hand && !game.hand.complete && game.hand.toAct
                ? `${game.hand.toAct} is thinking…`
                : 'dealing…'}
            </span>
          )}
          {dares.length > 0 && (
            <Pill className={`flex-none ${nearDare ? '!border-gold !text-gold-pale' : ''}`} selected={newDares && !nearDare} onClick={openDares} title="Three dares for tonight">
              {dareCount(dares)}
            </Pill>
          )}
          {canInvite && game.status !== 'GAME_OVER' && (
            <Pill className="flex-none" onClick={() => setInviting(true)}>
              Invite
            </Pill>
          )}
          <Pill
            selected={railOpen}
            className="flex-none !px-2.5"
            onClick={() => setRailPref(!railOpen)}
            title={railOpen ? 'Hide table talk' : 'Show table talk'}
            aria-label={railOpen ? 'Hide table talk' : 'Show table talk'}
          >
            <span className="flex items-center gap-1">
              <svg
                width="15"
                height="15"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 8.5a1.5 1.5 0 0 1-1.5 1.5H6l-3 2.5V10h-.5A1.5 1.5 0 0 1 1 8.5v-4A1.5 1.5 0 0 1 2.5 3h8A1.5 1.5 0 0 1 12 4.5z" />
              </svg>
              <svg
                className={`transition-transform ${railOpen ? '' : 'rotate-180'}`}
                width="11"
                height="11"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 3.5L8.5 7L5 10.5" />
              </svg>
            </span>
          </Pill>
        </div>

        {/* last event banner: a short headline; click for the full text */}
        {lastEvent && typeof lastEvent.msg === 'string' && (
          <div className="flex-none px-3 pt-2 sm:px-6 sm:pt-3 [@media(max-height:800px)]:!pt-2">
            <button
              key={lastEvent.id}
              onClick={() => setEventOpen(true)}
              title="Show the full event"
              className={`event-banner row-in flex w-full items-center gap-3.5 rounded-2xl border bg-panel px-3.5 py-2 text-left shadow-theme transition hover:border-gold-dark sm:px-4.5 sm:py-3 [@media(max-height:800px)]:!py-1.5 ${isBigMoment(lastEvent) || lastEvent.messageType === 'PLAY_STYLE' ? 'border-gold' : 'border-line'}`}
            >
              <span className="h-2 w-2 flex-none rounded-full bg-gold shadow-[0_0_12px_2px_color-mix(in_srgb,var(--t-acc)_50%,transparent)]" />
              <div className="flex min-w-0 flex-col">
                <div className="text-[10px] uppercase tracking-[0.2em] text-sage [@media(max-height:800px)]:hidden">Last event</div>
                <div className={`truncate font-serif text-lg leading-tight text-cream sm:text-xl ${isBigMoment(lastEvent) || lastEvent.messageType === 'PLAY_STYLE' ? '!text-gold-pale' : ''}`}>{headline(game, lastEvent)}</div>
              </div>
              <div className="flex-1" />
              <div className="flex-none text-[11px] tracking-[0.1em] text-sage">
                {fmtTime(lastEvent.timestamp)}
              </div>
              <svg
                className="flex-none text-sage"
                width="13"
                height="13"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8.5 2h3.5v3.5M12 2L7.75 6.25M5.5 12H2V8.5M2 12l4.25-4.25" />
              </svg>
            </button>
          </div>
        )}
        {(gameError || error) && (
          <FailureBanner lane="game" failure={gameError} fallbackMessage={error} onRetry={onRetry} />
        )}

        {/* table */}
        {/* pt clears the top seat's overhang (half a pill + the ACTING badge) */}
        <div className="flex min-h-0 flex-1 px-3 pb-1 pt-4 sm:px-10 sm:pb-2 sm:pt-8 xl:px-24">
          <div className="felt-room">
            <PokerTable
              game={game}
              bubbles={bubbles}
              onDismissBubble={(name) => setBubbles((b) => ({ ...b, [name]: '' }))}
              onBotClick={(name) => setBotDialog(name)}
              paused={paused}
            />
          </div>
        </div>

        {dialogs}

        <HeroBar game={game} messages={messages} paused={paused} myTurn={myTurn} acting={acting} onAction={onHumanAction} onNextHand={onNextHand} onShow={onShow} onDuel={onDuel} onLook={onLook} onSkip={onSkip} autoDeal={autoDeal} onAutoDeal={onWatch} />
      </div>

      <Rail
        game={game}
        messages={messages}
        open={railOpen}
        overlay={!isDesktop}
        queue={chatQueue}
        onToggle={() => setRailPref(!railOpen)}
        onSend={onSendChat}
        onNudge={onNudge}
        onPickSpeaker={onPickSpeaker}
        chatError={chatError}
        onRetry={onRetry}
        heardEnough={heardEnough}
        heardFull={heardFull}
        heardEarly={heardEarly}
        heardClaim={claimNow}
        onFeeling={setBotDialog}
      />
    </div>
  );
}

/**
 * A failed model call, and the two ways out of it: retry the same model (the retried
 * prompt tells it what went wrong), or spend one call on a different model without
 * changing the character's real one. There is deliberately no third option that quietly
 * carries on — a broken key or a failing model should be visible.
 */
function FailureBanner({
  lane,
  failure,
  fallbackMessage,
  onRetry,
  compact = false,
}: {
  lane: Lane;
  failure: GameErrorState | null;
  fallbackMessage: string | null;
  onRetry: (lane: Lane, model?: string) => Promise<void>;
  compact?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const [options, setOptions] = useState<ModelPickerOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);

  useEffect(() => {
    if (!picking || options) return;
    getModelAccess()
      .then((access) => setOptions(getModelPickerOptions(access.tier)))
      .catch(() => setPickError('Could not load the model list.'));
  }, [picking, options]);

  const model = failure?.model ? findModelConfig(failure.model) : undefined;
  const limit = failure?.limit;
  // A guest's view names no model: changing it is the host's business.
  const switchable = !!failure?.actor && !!failure.model;

  const run = async (attempt: () => Promise<void>) => {
    setBusy(true);
    setPickError(null);
    try {
      await attempt();
      setPicking(false);
    } catch (e) {
      setPickError(playerMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const stopped = lane === 'chat' ? 'Table talk is paused.' : 'The game is paused.';
  // Nothing queued to replay (a routing call decides who speaks, so a failed one leaves no
  // speaker): the way forward is another message or a nudge, not a retry of nothing.
  const retryable = failure ? failure.retryable : true;

  return (
    <div
      className={`panel-opaque relative z-40 flex-none rounded-xl border border-loss ${
        compact ? 'mx-4 mb-2 px-3 py-2.5' : 'mx-6 mt-3 px-4 py-3'
      }`}
    >
      <div className={`flex flex-wrap items-start ${compact ? 'gap-2' : 'gap-3'}`}>
        {/* On a phone the buttons go below the text, or they leave it one word per line. */}
        <div className={compact ? 'w-full' : 'min-w-0 flex-1'}>
          <div className={`text-loss ${compact ? 'text-[12px]' : 'text-sm'}`}>
            {failure?.message ?? fallbackMessage ?? 'Something went wrong.'}
          </div>
          <div className="mt-1 text-[12px] leading-snug text-sage">
            {model ? `${model.displayName} didn't come back with a usable answer. ` : ''}
            {limit ? (
              limit.resetsAt ? (
                `Your table is saved. Play goes on from ${new Date(limit.resetsAt).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}, your time.`
              ) : (
                <Link href="/profile" className="text-gold underline">Go to your profile</Link>
              )
            ) : retryable ? (
              <>
                {stopped} {switchable ? `Try again, or let another model take over for ${failure!.actor} just this once.` : 'Try again.'}
              </>
            ) : (
              'Nobody was picked to speak, so there is nothing to retry. Say something else, or nudge the table, to try again.'
            )}
          </div>
          {failure?.details && !limit && !compact && (
            <div className="mt-1 truncate text-[11px] text-sage opacity-60" title={failure.details}>
              {failure.details}
            </div>
          )}
        </div>
        {retryable && (
          <div className="flex flex-none items-center gap-2">
            <Pill onClick={() => void run(() => onRetry(lane))}>{limit ? 'Play on' : 'Try again'}</Pill>
            {switchable && (
              <Pill selected={picking} onClick={() => setPicking((p) => !p)}>
                Use another model
              </Pill>
            )}
          </div>
        )}
      </div>

      {picking && (
        <div className="mt-3 border-t border-line pt-3">
          {pickError && <div className="mb-2 text-[12px] text-loss">{pickError}</div>}
          {options ? (
            <div className={busy ? 'pointer-events-none opacity-50' : ''}>
              <ModelSelect
                options={options}
                selected={[]}
                onChange={(ids) => ids[0] && void run(() => onRetry(lane, ids[0]))}
                mode="single"
                placeholder="Pick a model for this one call…"
              />
            </div>
          ) : (
            !pickError && <div className="text-[12px] text-sage">Loading models…</div>
          )}
        </div>
      )}
    </div>
  );
}

interface ChipFlight {
  id: number;
  from: { left: number; top: number };
  to: { left: number; top: number };
}

/** One chip animating between two points on the felt (bet → stack, stack → pot). */
function FlyingChip({ flight }: { flight: ChipFlight }) {
  const [pos, setPos] = useState(flight.from);
  const [fading, setFading] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setPos(flight.to));
    const fade = setTimeout(() => setFading(true), 460);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(fade);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      className="chip-coin -translate-x-1/2 -translate-y-1/2"
      style={{
        left: `${pos.left}%`,
        top: `${pos.top}%`,
        opacity: fading ? 0 : 1,
        transition: 'left 480ms cubic-bezier(0.4,0.85,0.3,1), top 480ms cubic-bezier(0.4,0.85,0.3,1), opacity 200ms ease-out',
      }}
    />
  );
}

function fmtUsd(cost: number): string {
  return `$${cost.toFixed(cost > 0 && cost < 0.1 ? 4 : 2)}`;
}

/** "Spent" row shared by the seat and game dialogs. */
function SpendRow({ label, usage }: { label: string; usage: TokenUsageTotals | undefined }) {
  return (
    <div className="mt-4 flex items-baseline justify-between gap-3 rounded-xl border border-line px-3.5 py-2.5">
      <CapsLabel>{label}</CapsLabel>
      {usage ? (
        <div className="text-right">
          <div className="font-serif text-lg tabular-nums text-gold-pale">{fmtUsd(usage.costUsd)}</div>
          <div className="text-[11px] tabular-nums text-sage">
            {usage.inputTokens.toLocaleString()} in · {usage.outputTokens.toLocaleString()} out
          </div>
        </div>
      ) : (
        <span className="text-[12px] text-sage">nothing yet</span>
      )}
    </div>
  );
}

/**
 * Tier-aware model switch shared by the seat and game dialogs: loads the options for
 * the player's tier, shows the current model selected, applies on pick. The server
 * re-validates, so a rejection (free-tier limits) surfaces here as the error text.
 */
function ModelSwitcher({
  current,
  onPick,
  note,
}: {
  current: string;
  onPick: (modelId: string) => Promise<void>;
  note: string;
}) {
  const [options, setOptions] = useState<ModelPickerOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getModelAccess()
      .then((access) => setOptions(getModelPickerOptions(access.tier)))
      .catch(() => setError('Could not load the model list.'));
  }, []);

  const pick = async (modelId: string) => {
    if (busy || modelId === current) return;
    setBusy(true);
    setError(null);
    try {
      await onPick(modelId);
    } catch (e) {
      setError(playerMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4">
      <CapsLabel className="mb-2">Change model</CapsLabel>
      {error && <div className="mb-2 text-[12px] text-loss">{error}</div>}
      {options ? (
        <div className={busy ? 'pointer-events-none opacity-50' : ''}>
          <ModelSelect
            options={options}
            selected={[current]}
            onChange={(ids) => ids[0] && void pick(ids[0])}
            mode="single"
            placeholder="Pick a new model…"
          />
        </div>
      ) : (
        !error && <div className="text-[12px] text-sage">Loading models…</div>
      )}
      <p className="mt-2 text-[11px] leading-snug text-sage opacity-70">{note}</p>
    </div>
  );
}

/** One line of the relations in a dialog: a face, what they feel, and why. */
function RelationRow({ game, from, toward }: { game: Game; from: string; toward: string }) {
  const relation = relationOf(game, from, toward);
  const you = toward === game.humanPlayerName;
  const out = game.seats.some((s) => s.status === 'eliminated' && (s.name === from || s.name === toward));
  const reason = game.relations?.[from]?.[toward]?.reason;
  return (
    <div className={`flex items-center gap-3 py-1.5 ${out ? 'opacity-45' : ''}`}>
      <RelationFace relation={relation} size={24} />
      <div className="min-w-0">
        <div className="text-[13px] leading-tight text-cream">
          {from} {feels(relation, you ? 'you' : toward)}
        </div>
        {you && relation !== 'neutral' && <div className="text-[12px] leading-snug text-parchment">{RELATION_MEANS[relation]}</div>}
        {reason && <div className="text-[12px] leading-snug text-sage">{reason}</div>}
      </div>
    </div>
  );
}

/** A person's seat, your own or another's: what the characters think of them. */
function PersonDialog({ game, name, onClose }: { game: Game; name: string; onClose: () => void }) {
  const own = name === game.humanPlayerName;
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-md" onClick={onClose}>
      <div className="max-h-full w-full max-w-lg overflow-y-auto r-md border border-line bg-panel p-5 shadow-theme" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-serif text-xl leading-tight text-cream">What they think of {own ? 'you' : name}</div>
            <div className="text-[12px] text-sage">{own ? 'What you say and do at the table changes it.' : `${name} is a person, not one of the characters.`}</div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="r-sm flex-none border border-line px-3 py-1.5 text-[13px] text-sage transition hover:border-gold hover:text-cream"
          >
            Close
          </button>
        </div>
        <div className="mt-3">
          {game.bots.map((b) => (
            <RelationRow key={b.name} game={game} from={b.name} toward={name} />
          ))}
        </div>
        {own && (
          <div className="mt-3 border-t border-line pt-3">
            <div className="text-[13px] text-cream">Your word: {worthText(wordOf(game, name))}</div>
            <div className="text-[12px] leading-snug text-sage">{TRUST_MEANS[trustOf(wordOf(game, name))]}</div>
          </div>
        )}
        {own && game.bill && (
          <div className="mt-3 border-t border-line pt-3 text-[13px] text-sage">
            What this table has cost you so far: <span className="tabular-nums text-gold-pale">{fmtUsd(game.bill.mine)}</span>
            <BillLines bill={game.bill} me={name} />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The seat dialog: who this character runs on, what they've spent, and a switch to
 * another model. The switch is permanent (unlike the failure banner's one-shot retry)
 * and re-validates the whole table against the game's tier server-side.
 */
function BotModelDialog({
  game,
  botName,
  onClose,
  onChanged,
}: {
  game: Game;
  botName: string;
  onClose: () => void;
  onChanged: (game: Game) => void;
}) {
  const bot = game.bots.find((b) => b.name === botName);
  useEscape(onClose);
  if (!bot) return null;
  const model = findModelConfig(bot.aiType);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-md" onClick={onClose}>
      <div
        className="max-h-full w-full max-w-lg overflow-y-auto r-md border border-line bg-panel p-5 shadow-theme"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          {(() => {
            const portrait = portraitOf(game, bot.name);
            return <Avatar name={bot.name} size={portrait ? 'lg' : 'sm'} portrait={portrait} />;
          })()}
          <div className="min-w-0 flex-1">
            <div className="font-serif text-xl leading-tight text-cream">{bot.name}</div>
            <div className="text-[12px] text-sage">{model?.displayName ?? bot.aiType}</div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="r-sm flex-none border border-line px-3 py-1.5 text-[13px] text-sage transition hover:border-gold hover:text-cream"
          >
            Close
          </button>
        </div>
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-line px-3.5 py-2.5">
          <PlayStyleFace style={styleOf(game, bot.name)} size={28} />
          <div>
            <div className="text-[13px] text-cream">Playing {styleOf(game, bot.name)}</div>
            <div className="text-[12px] text-parchment">{STYLE_MEANS[styleOf(game, bot.name)]}</div>
            <div className="text-[12px] text-sage">
              {game.playStyles?.[bot.name]?.reason ?? 'Nothing has got to them yet.'}
            </div>
          </div>
        </div>
        <div className="mt-3 rounded-xl border border-line px-3.5 py-1.5">
          {[...game.seats]
            .sort((a, b) => Number(b.isHuman) - Number(a.isHuman))
            // You always, the others only when there is something to say.
            .filter((s) => s.name !== bot.name && (s.isHuman || game.relations?.[bot.name]?.[s.name]))
            .map((s) => (
              <RelationRow key={s.name} game={game} from={bot.name} toward={s.name} />
            ))}
        </div>
        {game.humanPlayerName && <SignList game={game} name={bot.name} />}
        {game.createdBy && (
          <>
            <SpendRow label="Spent this game" usage={bot.tokenUsage} />
            <ModelSwitcher
              current={bot.aiType}
              onPick={async (modelId) => {
                onChanged(await changeBotModel(game.id, botName, modelId));
                onClose();
              }}
              note={`From ${bot.name}'s next turn. Their memory and style stay.`}
            />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The game dialog (click the theme name): what the whole table has cost so far, and
 * the Pit Boss — the GM model that narrates, routes chat, and referees — with the
 * same permanent model switch as the seats.
 */
function GameInfoDialog({
  game,
  dares,
  onDares,
  onClose,
  onChanged,
  onSelectBot,
}: {
  game: Game;
  dares: Dare[];
  onDares: () => void;
  onClose: () => void;
  onChanged: (game: Game) => void;
  /** Roster row tap — closes this dialog and opens that character's seat dialog. */
  onSelectBot?: (name: string) => void;
}) {
  const gmModel = findModelConfig(game.gameMasterAiType);
  const hosting = !!game.createdBy;
  const botsCost = game.bots.reduce((sum, b) => sum + (b.tokenUsage?.costUsd ?? 0), 0);
  // Pictures, checks of what was typed, and characters whose place a friend has taken.
  const otherCost = (game.totalGameCost ?? 0) - botsCost - (game.gameMasterTokenUsage?.costUsd ?? 0);
  const hand = game.hand;
  const pot = potOf(game);
  const { smallBlind, bigBlind } =
    hand ?? GAME_CONFIG.blindLevels[game.blindLevel] ?? GAME_CONFIG.blindLevels[0];
  const legal = hand && !hand.complete ? humanLegal(hand, game.humanPlayerName) : null;
  const rosterSeats = [...game.seats].sort((a, b) => a.seatIndex - b.seatIndex);
  const lastActionOf = (name: string) => {
    const log = hand?.actionLog ?? [];
    for (let i = log.length - 1; i >= 0; i--) {
      if (log[i].player === name && log[i].street === hand?.street) {
        const a = log[i];
        return a.type + (a.amount ? ` ${a.amount.toLocaleString()}` : '');
      }
    }
    return '';
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-md" onClick={onClose}>
      <div
        className="max-h-full w-full max-w-lg overflow-y-auto r-md border border-line bg-panel p-5 shadow-theme"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-serif text-xl leading-tight text-cream">{game.theme}</div>
            <div className="text-[12px] text-sage">
              Hand #{game.handNumber} · Pit Boss on {gmModel?.displayName ?? game.gameMasterAiType}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="r-sm flex-none border border-line px-3 py-1.5 text-[13px] text-sage transition hover:border-gold hover:text-cream"
          >
            Close
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5">
          {(
            [
              ['Pot', pot.toLocaleString()],
              ['Blinds', `${smallBlind.toLocaleString()} · ${bigBlind.toLocaleString()}`],
              ['To call', legal && legal.callAmount > 0 ? legal.callAmount.toLocaleString() : '—'],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <div className="text-[9px] uppercase tracking-[0.18em] text-sage">{label}</div>
              <div className="font-serif text-xl leading-tight tabular-nums text-parchment">{value}</div>
            </div>
          ))}
        </div>

        {dares.length > 0 && (
          <button type="button" onClick={onDares} className="mt-3 flex w-full items-center justify-between border-t border-line pt-2.5 text-left text-[13px] text-cream transition hover:text-gold-pale">
            <span>Dares for tonight</span>
            <span className="text-sage">{dares.filter((d) => d.state === 'done').length} of {dares.length} done ›</span>
          </button>
        )}

        <div className="mt-3 flex flex-col gap-1 border-t border-line pt-2.5">
          {rosterSeats.map((seat) => {
            const bot = game.bots.find((b) => b.name === seat.name);
            const model = bot && findModelConfig(bot.aiType);
            const player = hand?.players.find((p) => p.name === seat.name);
            const behind = chipsOf(game, seat.name);
            const folded = player?.folded || seat.status === 'eliminated';
            const acting = !hand?.complete && hand?.toAct === seat.name;
            const row = (
              <>
                <span
                  className="h-[7px] w-[7px] flex-none rounded-full"
                  style={{
                    background: acting ? 'var(--t-acc)' : folded ? 'var(--t-line)' : avatarColor(game, seat.name),
                  }}
                />
                <span className="flex-none font-serif text-base text-cream">{seat.name}</span>
                <span className="min-w-0 flex-1 truncate text-[10px] text-sage">
                  {seat.isHuman ? 'you' : (model?.displayName ?? bot?.aiType)}
                </span>
                <span
                  className={`flex-none text-[9px] uppercase tracking-[0.14em] ${folded ? 'text-loss' : 'text-sage'}`}
                >
                  {folded ? 'folded' : lastActionOf(seat.name)}
                </span>
                <span className="flex-none text-[13px] tabular-nums text-gold">{behind.toLocaleString()}</span>
              </>
            );
            const rowClass = `flex min-h-8 w-full items-center gap-2 ${folded ? 'opacity-45' : ''}`;
            return seat.isHuman || !onSelectBot ? (
              <div key={seat.name} className={rowClass}>
                {row}
              </div>
            ) : (
              <button key={seat.name} type="button" onClick={() => onSelectBot(seat.name)} className={`${rowClass} text-left`}>
                {row}
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex items-baseline justify-between gap-3 rounded-xl border border-line px-3.5 py-2.5">
          <CapsLabel>{hosting ? 'Game cost so far' : 'Your share so far'}</CapsLabel>
          <div className="text-right">
            <div className="font-serif text-lg tabular-nums text-gold-pale">
              {fmtUsd((hosting ? game.totalGameCost : game.bill?.mine) ?? 0)}
            </div>
            {hosting && (
              <div className="text-[11px] tabular-nums text-sage">
                characters {fmtUsd(botsCost)} · pit boss {fmtUsd(game.gameMasterTokenUsage?.costUsd ?? 0)}
                {otherCost > 0.00005 && ` · other ${fmtUsd(otherCost)}`}
              </div>
            )}
          </div>
        </div>
        {game.bill && <BillLines bill={game.bill} me={game.humanPlayerName} hosting={hosting} />}
        {hosting && (
          <>
            <SpendRow label="Pit Boss spend" usage={game.gameMasterTokenUsage} />
            <ModelSwitcher
              current={game.gameMasterAiType}
              onPick={async (modelId) => {
                onChanged(await changeGmModel(game.id, modelId));
                onClose();
              }}
              note="The Pit Boss decides who speaks. A faster model here means less waiting."
            />
          </>
        )}
      </div>
    </div>
  );
}

/** Who pays for a table with several people. */
function BillLines({ bill, me, hosting = false }: { bill: NonNullable<Game['bill']>; me: string; hosting?: boolean }) {
  const list = (names: string[]) => names.map((n) => (n === me ? 'you' : n)).join(', ').replace(/, ([^,]*)$/, ' and $1');
  const { pays, covered } = bill;
  return (
    <p className="mt-2 px-1 text-[13px] leading-snug text-sage">
      {pays.length > 1 ? `Shared equally by ${list(pays)}${hosting ? ' since a friend sat down' : ''}.` : pays.length === 1 ? `Paid by ${list(pays)} at the moment.` : 'Nobody here can pay at the moment.'}
      {covered.length > 0 && pays.length > 0 && ` Nothing left: ${list(covered)}. The others cover it.`}
      {hosting && ` Your share so far: ${fmtUsd(bill.mine)}.`}
    </p>
  );
}

const outText = (out: string[]) => `${nameList(out)} ${out.length > 1 || out[0] === 'You' ? 'are' : 'is'} out`;

/** Where the pot was: who won the hand, with what, and who went home. */
function HandOutcome({ result, size, compact = false, crowded = false }: { result: ResultView; size: number; /** Below shown cards, which name the hand already. */ compact?: boolean; /** Many shown hands: on a low screen there is room for the result only. */ crowded?: boolean }) {
  // Several winners: a longer line, and why there are several is news also beside the shown cards.
  const several = result.title.includes(' · ');
  // Three kinds of news at once lie on the cards of a low screen. The talk has all of it.
  const full = crowded || [several, result.out.length, result.word, result.tell].filter(Boolean).length > 2;
  return (
    <div className={`chip-rise text-center ${compact ? (several ? 'mt-10' : 'mt-6') : ''}`}>
      <div className="font-serif leading-tight tabular-nums text-gold-pale" style={{ fontSize: compact && several ? size * 0.8 : size }}>
        {result.title}
      </div>
      {result.line && (!compact || several) && <div className="text-[13px] leading-snug text-parchment">{result.line}</div>}
      {result.out.length > 0 && (
        <div className="mt-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-loss">
          {outText(result.out)}
        </div>
      )}
      {result.word && !(compact && (several || result.out.length)) && <div className={`mx-auto ${compact ? 'max-w-[190px]' : 'max-w-[24em]'} text-[12px] leading-snug text-gold-pale ${full ? '[@media(max-height:800px)]:hidden' : ''}`}>{result.word}</div>}
      {result.tell && !(compact && result.word) && !(compact && (several || result.out.length)) && <div className={`mx-auto ${compact ? 'max-w-[190px]' : 'max-w-[24em]'} text-balance text-[12px] leading-snug text-gold-pale ${full ? '[@media(max-height:800px)]:hidden' : ''}`}>{result.tell}</div>}
      {/* No room for them under somebody's end. The table talk has them, too. */}
      {!(compact && (several || result.out.length || result.tell || result.word)) && result.notes.map((note) => (
        <div key={note} className="text-[11px] leading-snug text-sage">
          {note}
        </div>
      ))}
    </div>
  );
}

interface EndProps {
  acting: boolean;
  /** Play the rest out at once, without the models. */
  onSkip: () => void;
  /** The next hands come by themselves. */
  autoDeal: boolean;
  onAutoDeal: (on: boolean) => void;
}

/**
 * The player's own end: won, or sent home. After going out they can skip to the end, watch the others play it
 * out, or leave. It is their choice, because every hand they watch costs model calls.
 */
function EndPanel({ game, messages, acting, autoDeal, onSkip, onAutoDeal, className, narrow = false }: { game: Game; messages: GameMessage[]; className: string; /** The rail of a phone on its side: only the buttons fit. */ narrow?: boolean } & EndProps) {
  const place = finalPlace(game, game.humanPlayerName);
  const how = lastStand(game, game.humanPlayerName);
  // Decided with the last hand, a moment before the table is closed.
  const standing = game.seats.filter((s) => s.status === 'active');
  const champion = standing.length === 1 ? standing[0] : undefined;
  const won = champion?.isHuman;
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const canSkip = runsTable(game) && canPlayOut(game);
  const canRepeat = game.status === 'GAME_OVER' && !!game.createdBy && game.bots.length > 0;
  const again = async () => {
    setOpening(true);
    setProblem(null);
    try {
      const answer = await playAgain(game.id);
      if (answer.ok) return router.push(`/games/${answer.value}`);
      setProblem(answer.message);
    } catch {
      setProblem('The table could not be opened. Try again in a moment.');
    }
    setOpening(false);
  };
  const [record, setRecord] = useState<PlayerRecord | null>(null);
  useEffect(() => {
    let here = true;
    // Written with the player's last hand, so it is there by now. Without it the line is missing, nothing else.
    getMyRecord().then((r) => { if (here) setRecord(r); }, () => {});
    return () => { here = false; };
  }, []);
  const called = record && newName(record, game.id);
  const score = seriesLine(game, game.humanPlayerName);
  const dares = daresOf(game, messages);
  const daring = daresDone(dares);
  // After the pots and before the people: short screens show the first lines only.
  const story = narrow ? [] : nightOf(game, messages);
  if (daring && !narrow) story.splice(1, 0, { label: `${dares.filter((d) => d.state === 'done').length} of ${dares.length} dares`, text: daring });
  return (
    // On a computer the story stands beside the end, so that the felt keeps its height.
    <div className={`${className} text-center ${story.length ? 'lg:grid lg:grid-cols-[5fr_7fr] lg:items-center lg:gap-8' : ''}`}>
      <div>
        <div className="font-serif text-2xl leading-tight text-gold-pale">
          {won ? 'You take it all' : champion ? `${champion.name} takes it all` : `You are out in ${ordinal(place ?? game.seats.length)} place`}
        </div>
        <div className="mt-0.5 text-[13px] text-sage">
          {won
            ? `You outlasted ${game.seats.length === 2 ? 'your rival' : `all ${game.seats.length - 1} rivals`} in ${game.handNumber} ${game.handNumber === 1 ? 'hand' : 'hands'}. ${winningHand(game, game.humanPlayerName) ?? ''}`
            : `${champion ? `You came in ${ordinal(place ?? game.seats.length)}. ` : ''}${how ?? ''}`}
        </div>
        {(score || record) && !narrow && (
          <div className="mt-1.5 text-[12px] text-sage">
            {/* Against these people, then against everybody. */}
            {score && <div className="text-parchment">{score}</div>}
            {called && <span className="text-gold">They call you {called} now. </span>}
            {record && `So far: ${recordLine(record)}.`}
          </div>
        )}
        {/* A short phone gets the first three lines and a computer two rows, or nothing is left of the felt. */}
        {story.length > 0 && <NightStory lines={story} className="mt-3 grid lg:hidden [@media(max-height:900px)]:[&>div:nth-child(n+6)]:hidden [@media(max-height:800px)]:[&>div:nth-child(n+4)]:hidden" />}
        {problem && <div className="mt-2 text-[13px] text-loss">{problem}</div>}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
          {canRepeat && (
            <Button variant="gold" size="lg" onClick={again} disabled={opening}>
              {opening ? 'Opening the table...' : 'Play them again'}
            </Button>
          )}
          {canSkip && (
            <Button variant="gold" size="lg" onClick={onSkip} disabled={acting}>
              {acting && !autoDeal ? 'Playing it out...' : 'Skip to the end'}
            </Button>
          )}
          {runsTable(game) && !champion && (
            <Button variant="dark" size="lg" onClick={() => onAutoDeal(!autoDeal)}>
              {autoDeal ? 'Stop after this hand' : 'Watch'}
            </Button>
          )}
          <Link
            href="/games/new"
            className={`${canRepeat || canSkip ? 'r-sm border border-line text-parchment transition hover:border-gold' : 'btn-gold'} inline-flex min-h-[46px] items-center px-5 text-[13px]`}
          >
            New table
          </Link>
        </div>
        {!narrow && !champion && !canSkip && !runsTable(game) && <div className="end-hint mt-2 text-[12px] text-sage">The others play on. Stay and watch, if you like.</div>}
        {!narrow && (canRepeat || canSkip) && (
          <div className="end-hint mt-2 text-[12px] text-sage">{canRepeat ? 'They remember tonight.' : 'Skipping plays the other hands out at once, without the talk.'}</div>
        )}
      </div>
      {story.length > 0 && <NightStory lines={story} className="hidden border-l border-line pl-8 lg:grid [&>div:nth-child(n+5)]:hidden [@media(max-height:800px)]:[&>div:nth-child(n+3)]:hidden" />}
    </div>
  );
}

const DARE_MARK: Record<Dare['state'], { mark: string; look: string; says: string }> = {
  open: { mark: '', look: 'border-line', says: 'open' },
  done: { mark: '✓', look: 'border-gold bg-gold text-ink', says: 'done' },
  missed: { mark: '×', look: 'border-line text-sage-dim', says: 'missed' },
};

/** The dares of the night, with what it takes. */
function DareList({ dares }: { dares: Dare[] }) {
  return (
    <ul className="grid gap-3">
      {dares.map((d) => (
        <li key={d.id} className="flex items-start gap-3">
          <span aria-label={DARE_MARK[d.state].says} className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full border text-[12px] leading-none ${DARE_MARK[d.state].look}`}>
            {DARE_MARK[d.state].mark}
          </span>
          <div className="min-w-0">
            <div className={`text-[14px] leading-snug ${d.state === 'missed' ? 'text-sage line-through' : 'text-cream'}`}>{d.text}</div>
            {d.state !== 'done' && <div className="text-[12px] leading-snug text-sage">{d.state === 'open' ? d.hint : d.why}</div>}
            {d.state === 'open' && d.now && <div className="text-[12px] leading-snug text-parchment">{d.now}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Escape closes a dialog. */
function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

function DareDialog({ dares, onClose }: { dares: Dare[]; onClose: () => void }) {
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-md" onClick={onClose}>
      <div role="dialog" aria-label="Dares for tonight" className="r-md max-h-full w-full max-w-sm overflow-y-auto border border-line bg-panel p-5 shadow-theme" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-serif text-2xl leading-tight text-cream">Dares for tonight</h2>
        <p className="mb-4 mt-1 text-[13px] text-sage">Three things to go for besides winning.</p>
        <DareList dares={dares} />
        <div className="mt-5 flex justify-end">
          <button onClick={onClose} className="r-sm border border-line px-4 py-2 text-[13px] text-sage transition hover:border-gold hover:text-cream">Close</button>
        </div>
      </div>
    </div>
  );
}

/** Two are left, and one of them is a character: the offer to settle it with one hand (lib/game/duel.ts). */
function DuelButton({ game, acting, onDuel, className = '' }: { game: Game; acting: boolean; onDuel: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const duel = duelOf(game, game.humanPlayerName);
  if (!duel) return null;
  return (
    <>
      <Button variant="dark" size="lg" onClick={() => setOpen(true)} disabled={acting} title={duel.answer} /* gold when the answer would be yes, dim when it is no, so nobody has to ask after every hand */ className={`uppercase tracking-[0.08em] ${duel.accepts ? '!border-gold !text-gold-pale' : 'opacity-60'} ${className}`}>Double or nothing</Button>
      {/* In the body: the bar around the buttons scrolls, and would cut it off. */}
      {open && createPortal(<DuelDialog duel={duel} onClose={() => setOpen(false)} onDuel={() => { setOpen(false); onDuel(); }} />, document.body)}
    </>
  );
}

function DuelDialog({ duel, onClose, onDuel }: { duel: Duel; onClose: () => void; onDuel: () => void }) {
  useEscape(onClose);
  const { rival, stake, left, rivalLeft, accepts, answer, hint } = duel;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-md" onClick={onClose}>
      <div role="dialog" aria-label="Double or nothing" className="r-md max-h-full w-full max-w-sm overflow-y-auto border border-line bg-panel p-5 shadow-theme" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-serif text-2xl leading-tight text-cream">Double or nothing</h2>
        <p className="mt-2 text-[14px] leading-snug text-parchment">
          You and {rival} each put in {stake.toLocaleString('en-US')} before the cards are dealt. Nobody can fold, and the chances are even.
        </p>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px] leading-snug">
          <dt className="text-sage">If you win</dt>
          <dd className="text-cream">{rivalLeft ? `${rival} has ${rivalLeft.toLocaleString('en-US')} left` : 'the night is yours'}</dd>
          <dt className="text-sage">If you lose</dt>
          <dd className="text-cream">{left ? `you have ${left.toLocaleString('en-US')} left` : `${rival} takes the night`}</dd>
        </dl>
        <p className="mt-4 text-[14px] leading-snug text-gold-pale">{answer}</p>
        {hint && <p className="mt-1 text-[13px] leading-snug text-sage">{hint}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="dark" onClick={onClose}>{accepts ? 'Not now' : 'Close'}</Button>
          {accepts && <Button variant="gold" onClick={onDuel}>Put in {stake.toLocaleString('en-US')}</Button>}
        </div>
      </div>
    </div>
  );
}

const dareCount = (dares: Dare[]): string => `Dares ${dares.filter((d) => d.state === 'done').length}/${dares.length}`;

/**
 * Says so for a few seconds when a dare is done, or is one step away: that one once a night and only between two hands, because a stranger
 * was disturbed by it while they had a raise to answer. The pill is gold all the time. What was so before the page opened is no news.
 */
function DareToast({ dares, between, onOpen }: { dares: Dare[]; between: boolean; onOpen: () => void }) {
  const marks = dares.filter((d) => d.state === 'done' || (d.near && between)).map((d) => `${d.id}:${d.near ? 'near' : 'done'}`);
  const [told, setTold] = useState(marks);
  const [news, setNews] = useState<Dare | null>(null);
  const fresh = marks.filter((m) => !told.includes(m));
  if (fresh.length) {
    setTold([...told, ...fresh]);
    // A dare that is done is the bigger news.
    const first = fresh.find((m) => m.endsWith(':done')) ?? fresh[0];
    setNews(dares.find((d) => first.startsWith(`${d.id}:`)) ?? null);
  }
  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => setNews(null), DARE_MS);
    return () => clearTimeout(timer);
  }, [news]);
  if (!news) return null;
  const done = news.state === 'done';
  return (
    <button
      type="button"
      role="status"
      onClick={() => { setNews(null); onOpen(); }}
      // A dare within reach is no more than a hint, so it keeps off the seats: in the felt's corner on a computer, on the talk on an upright phone, in the lower corner of one that lies.
      className={`r-md fixed z-[45] w-max border bg-panel text-center shadow-theme backdrop-blur-xl ${done
        ? 'inset-x-0 top-[68px] mx-auto max-w-[88vw] border-gold px-5 py-2.5 lg:inset-x-auto lg:left-6 lg:top-[212px] lg:[@media(max-height:800px)]:top-[168px] lg:mx-0 lg:max-w-[250px]'
        : 'inset-x-0 mx-auto max-w-[88vw] border-gold/60 px-4 py-2 max-lg:portrait:bottom-[176px] max-lg:landscape:inset-x-auto max-lg:landscape:bottom-2 max-lg:landscape:left-2 max-lg:landscape:mx-0 max-lg:landscape:max-w-[230px] lg:inset-x-auto lg:left-6 lg:top-[212px] lg:[@media(max-height:800px)]:top-[168px] lg:mx-0 lg:max-w-[250px] text-balance'}`}
    >
      <span className="block text-[10px] uppercase tracking-[0.2em] text-gold">{done ? 'Dare done' : 'A dare within reach'}</span>
      <span className="block font-serif text-lg leading-tight text-gold-pale">{done ? `You ${news.did}` : news.text}</span>
      {!done && <span className="block text-[13px] leading-snug text-parchment">{news.now}</span>}
    </button>
  );
}

/** What there is to tell about the night: the big pots, who went home, who will remember it. */
function NightStory({ lines, className }: { lines: NightLine[]; className: string }) {
  return (
    <dl className={`grid-cols-1 gap-x-6 gap-y-1.5 text-left text-[13px] leading-snug sm:grid-cols-2 ${className}`}>
      {lines.map((line) => (
        <div key={line.label} className="flex items-start gap-2">
          {line.relation && <RelationFace relation={line.relation} size={20} />}
          <div className="min-w-0">
            <dt className="text-[10px] uppercase tracking-[0.14em] text-sage">{line.label}</dt>
            <dd className="text-parchment">{line.text}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}

/**
 * One seat's table-talk popup. Lives on the felt itself (not inside the seat wrapper):
 * its left edge is clamped to the container, so no pill width or transform can push it
 * off-screen. Draggable — grab anywhere on the bubble to move it off the action; a new
 * message from the same seat remounts it (keyed by text) back at its anchor.
 *
 * The pop-in animation sits on the inner div: it animates `transform`, which would
 * otherwise fight the outer div's drag translate (and Tailwind translate utilities —
 * the `translate` property — compose with animated `transform` instead of replacing
 * it, which is what used to shift centered bubbles half a width off their seat).
 */
function SeatBubble({
  author,
  authorColor,
  left,
  top,
  bet,
  text,
  onDismiss,
}: {
  author: string;
  authorColor: string;
  /** seat-center percentages within the felt */
  left: number;
  top: number;
  /** Where this seat's bet lies, from the left. The bubble stays beside it, towards the edge of the table. */
  bet?: number;
  text: string;
  onDismiss: () => void;
}) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const below = top <= 60; // top rows speak below their seat, bottom rows above
  return (
    <div
      className="absolute z-[35] w-56 max-w-[62vw] cursor-grab touch-none select-none active:cursor-grabbing"
      style={{
        // 14rem is the bubble, 2.25rem half a pile of chips. The outer seats have some room beside the felt.
        left:
          bet === undefined
            ? `clamp(0%, calc(${left}% - 7rem), calc(100% - min(14rem, 62vw)))`
            : left < 50
              ? `max(-4rem, min(${left}% - 7rem, ${bet}% - 16.25rem))`
              : `min(100% - 10rem, max(${left}% - 7rem, ${bet}% + 2.25rem))`,
        ...(below ? { top: `calc(${top}% + 2rem)` } : { bottom: `calc(${100 - top}% + 2rem)` }),
        transform: `translate(${offset.x}px, ${offset.y}px)`,
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return; // let the ✕ be a click
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { px: e.clientX, py: e.clientY, ox: offset.x, oy: offset.y };
      }}
      onPointerMove={(e) => {
        const d = dragRef.current;
        if (d) setOffset({ x: d.ox + e.clientX - d.px, y: d.oy + e.clientY - d.py });
      }}
      onPointerUp={() => (dragRef.current = null)}
      onPointerCancel={() => (dragRef.current = null)}
    >
      <div className="bubble-pop-edge relative w-fit max-w-full">
        <ChatBubble author={author} authorColor={authorColor}>
          {text}
        </ChatBubble>
        <button
          onClick={onDismiss}
          title="Dismiss"
          aria-label={`Dismiss ${author}'s message`}
          className="absolute -right-1.5 -top-1.5 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-line bg-panel text-[10px] leading-none text-sage shadow-theme transition hover:border-gold hover:text-cream"
        >
          ×
        </button>
      </div>
    </div>
  );
}

/**
 * The phone table (handoff spec "Table geometry"): the felt box is measured from the
 * area — never viewport-unit-derived — and the seat ring is placed in percent of that
 * box with edge-anchored side seats and a uniform scale factor. Bubbles reuse the
 * clamped SeatBubble layer.
 */
function MobileTable({
  game,
  bubbles,
  onDismissBubble,
  onBotClick,
  orientation,
  paused,
}: {
  game: Game;
  bubbles: Record<string, string>;
  onDismissBubble: (name: string) => void;
  onBotClick: (name: string) => void;
  orientation: 'portrait' | 'landscape';
  paused: boolean;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const nightOver = game.status === 'GAME_OVER';
  const [box, setBox] = useState({ tw: 320, th: 198, mt: 10, below: 0, beside: 0 });
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    // OVER_TOP=.20, OVER_BOT=.08, PILL_PAD=30 (see the handoff README). The felt takes the shape of the room: rounder on
    // a tall phone, flatter on a low one, so that the seats have space for letters one can read.
    const measure = () => {
      const w = el.clientWidth - 16;
      const h = el.clientHeight;
      const hFit = Math.max(110, (h - 60) / 1.28);
      const tw = Math.round(Math.max(200, Math.min(w, hFit * 2.1)));
      // At the end of the night the last cards lie under the player's seat and need 90 pixels there.
      const tallest = nightOver ? Math.max(tw / 1.62, h * 0.94 - 180) : tw / 1.2;
      const th = Math.round(Math.min(hFit, tallest));
      const mt = Math.round(th * 0.06);
      setBox({ tw, th, mt, below: (h - th - mt) / 2, beside: Math.min(56, (w - tw) / 2) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [nightOver]);

  const seats = [...game.seats].sort((a, b) => a.seatIndex - b.seatIndex);
  const n = seats.length;
  const humanIdx = Math.max(0, seats.findIndex((s) => s.isHuman));
  const ring = RING[orientation][Math.min(6, Math.max(2, n))] ?? RING[orientation][6];
  const slotFor = (i: number) => ring[(i - humanIdx + n) % n] ?? ring[0];
  /** A small phone, or the panel at the end of a night: no room for more than small seats. */
  const low = orientation === 'portrait' && box.th < 200;
  // Six seats have three in the top row, which share the width of the felt.
  const k = low ? 0.74 : Math.min(0.95, Math.max(0.72, box.tw / (orientation === 'landscape' ? 560 : n > 5 ? 420 : 380)));
  const cardK = Math.min(0.92, Math.max(orientation === 'portrait' ? 0.72 : 0.52, box.tw / 620));
  /** Pixels as a share of the felt's height. */
  const px = (v: number) => (v / box.th) * 100;
  const pot = potOf(game);
  const result = resultView(game);
  // A long number stays clear of the bets that the side seats put beside it.
  const potPx = Math.round(Math.min(44, Math.max(26, box.tw / 8), (box.tw * 0.56) / pot.toLocaleString().length));
  const boardScale = Math.min(low && n > 4 ? 0.64 : orientation === 'portrait' ? 0.84 : 0.8, Math.max(0.6, (box.tw - 40) / 320));

  const handPlayers = game.hand && !game.hand.complete ? game.hand.players : null;
  const { small: sbName, big: bbName } = (handPlayers && game.hand?.posted) || {};
  const lastActionOf = (name: string) => {
    const log = game.hand?.actionLog ?? [];
    for (let i = log.length - 1; i >= 0; i--) {
      if (log[i].player === name && log[i].street === game.hand?.street) {
        const a = log[i];
        return a.type + (a.amount ? ` ${a.amount.toLocaleString()}` : '');
      }
    }
    return '';
  };
  const showdownCards = shownHands(game);
  const ownShown = isSettled(game) && !!game.humanPlayerName && game.handHistory.at(-1)?.shown?.name === game.humanPlayerName;
  // Cards somebody shows because they want to have to be seen. On a low felt the board leaves no room for them.
  const willing = ownShown && box.th >= 200;
  // A low area makes the felt narrower than the screen. The side seats move out into that room, away from the board.
  const outward = (i: number) => {
    const [x, , a] = slotFor(i);
    return x < 10 && a === 'l' ? -box.beside : x > 90 && a === 'r' ? box.beside : 0;
  };
  // Shown hands hang under their seat: the middle of a phone's felt is full. The player's own cards are
  // at the bottom of the screen already, so only their worth is said. When the night is over the panel
  // there has no cards any more: then they lie under the seat, too, if the felt leaves the room.
  const ownCards = nightOver && box.below >= 90;
  const shownPos = (i: number) => {
    const [x, y, a] = slotFor(i);
    if (seats[i].isHuman) return { left: x, top: ownCards ? y + px(54) : y - px(40) };
    return { left: a === 'l' ? Math.max(x, 12) : a === 'r' ? Math.min(x, 88) : x, top: y + px(Math.min(64, Math.max(47, box.th * 0.27))) };
  };
  // bet chips sit between seat and pot, closer to the seat than on desktop
  const stackPos = (i: number) => {
    const [x, y] = slotFor(i);
    // The player's own chips: between the board and the seat where there is room, otherwise beside the seat's corner, below the cards.
    if (seats[i].isHuman) return orientation === 'portrait' && !low ? { left: 50, top: y - px(50) } : { left: 33, top: 88 };
    // The side seats below the board: above the seat and close to the edge, beside the last card.
    if (orientation === 'portrait' && y > 50) return { left: x < 50 ? 11 : 87, top: y - px(low ? 30 : 38) };
    return { left: x + (50 - x) * 0.45, top: y + (50 - y) * 0.5 };
  };

  return (
    <div ref={areaRef} className="relative min-h-0 min-w-0 flex-1">
      <div className="flex h-full w-full items-center justify-center">
        <div className="phone-felt relative" style={{ width: box.tw, height: box.th, marginTop: box.mt }}>
          <TableFelt
            seats={
              <>
                {game.hand &&
                  !game.hand.complete &&
                  game.hand.players.map((p) => {
                    const i = seats.findIndex((s) => s.name === p.name);
                    if (i < 0 || p.folded || p.streetCommitted <= 0) return null;
                    const pos = stackPos(i);
                    return (
                      <div
                        key={`${p.name}-${p.streetCommitted}`}
                        // z below the board cards: on a phone felt the interpolated pill
                        // spots can brush the board row — sliding under reads better
                        className="chip-pop absolute z-[5] flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-line bg-panel py-0.5 pl-1 pr-1.5"
                        style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
                      >
                        <span className="flex items-center">
                          {[0, 1].map((c) => (
                            <span
                              key={c}
                              className={`h-2.5 w-2.5 rounded-full border border-black/50 ${c > 0 ? '-ml-1' : ''}`}
                              style={{ background: 'var(--t-chip)' }}
                            />
                          ))}
                        </span>
                        <span className="text-[10px] tabular-nums text-cream">
                          {p.streetCommitted.toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                {showdownCards &&
                  seats.map((seat, i) => {
                    const shown = showdownCards.get(seat.name);
                    // Out, and the panel below names the player's last hand. Here it would lie on the board.
                    if (!shown || (seat.isHuman && box.th < 260 && !ownCards && isOut(game))) return null;
                    const pos = shownPos(i);
                    return (
                      <div
                        key={`show-${seat.name}`}
                        className="absolute z-[21]"
                        style={{ left: `calc(${pos.left}% + ${outward(i)}px)`, top: `${pos.top}%`, transform: `translate(-50%,-50%) scale(${cardK})` }}
                      >
                        {seat.isHuman && willing ? (
                          <div className="origin-center scale-[0.62]"><ShownHand {...shown} beside /></div>
                        ) : (
                          <ShownHand {...shown} cards={seat.isHuman && !ownCards ? [] : shown.cards} />
                        )}
                      </div>
                    );
                  })}
                {seats.map((seat, i) => {
                  const [x, y, a] = slotFor(i);
                  const player = game.hand?.players.find((p) => p.name === seat.name);
                  const behind = chipsOf(game, seat.name);
                  const acting = !game.hand?.complete && game.hand?.toAct === seat.name;
                  const tx = a === 'c' ? '-50%' : a === 'l' ? '0%' : '-100%';
                  const origin = a === 'c' ? 'center' : a === 'l' ? 'left center' : 'right center';
                  const pill = (
                    <SeatPill
                      compact
                      name={seat.name}
                      stack={behind}
                      avatarColor={avatarColor(game, seat.name)}
                      portrait={portraitOf(game, seat.name)}
                      isHuman={seat.isHuman}
                      playStyle={seat.isHuman || seat.isGuest || seat.status === 'eliminated' ? undefined : styleOf(game, seat.name)}
                      lastAction={isSettled(game) ? undefined : player?.allIn && !player.folded ? 'all in' : lastActionOf(seat.name)}
                      folded={player?.folded}
                      active={acting && !paused}
                      speaking={orientation === 'portrait' && !!bubbles[seat.name]}
                      dimmed={seat.status === 'eliminated' || player?.folded}
                      out={seat.status === 'eliminated'}
                      dealer={game.buttonSeat === seat.seatIndex}
                      blind={seat.name === sbName ? 'SB' : seat.name === bbName ? 'BB' : undefined}
                    />
                  );
                  return (
                    <div
                      key={seat.seatIndex}
                      className="absolute z-20"
                      style={{
                        left: `calc(${x}% + ${outward(i)}px)`,
                        top: `${y}%`,
                        transform: `translate(${tx}, -50%) scale(${k})`,
                        transformOrigin: origin,
                      }}
                    >
                      {acting && (
                        <ActingBadge paused={paused} ends={turnEnds(game)} />
                      )}
                      <button type="button" onClick={() => onBotClick(seat.name)} className="block text-left">
                        {pill}
                      </button>
                    </div>
                  );
                })}
                {seats.map((seat, i) => {
                  // Portrait shows the talk in its own strip under the felt: there a mark on the seat is enough.
                  const bubble = orientation === 'landscape' && !noBubbles(showdownCards) && !showdownCards?.has(seat.name) && bubbles[seat.name];
                  if (!bubble) return null;
                  const [x, y] = slotFor(i);
                  return (
                    <SeatBubble
                      key={`${seat.seatIndex}:${bubble}`}
                      author={seat.name}
                      authorColor={avatarColor(game, seat.name)}
                      left={x}
                      top={y}
                      text={bubble}
                      onDismiss={() => onDismissBubble(seat.name)}
                    />
                  );
                })}
              </>
            }
          >
            {result && (nightOver || isOut(game)) && low && showdownCards?.size ? null : result ? ( // the panel says who won, and the cards need the room
              <HandOutcome result={result} size={showdownCards?.size ? 20 : 26} compact={!!showdownCards?.size && !ownShown} crowded={(showdownCards?.size ?? 0) > 4} />
            ) : (
              <div className="text-center">
                <div className="text-[9px] uppercase tracking-[0.24em] text-sage">Pot</div>
                <div key={pot} className="pot-pulse font-serif leading-none tabular-nums text-parchment" style={{ fontSize: potPx }}>
                  {pot.toLocaleString()}
                </div>
              </div>
            )}
            <div
              className="relative z-10 flex min-h-0 items-center gap-1.5"
              style={{ transform: `scale(${boardScale})`, transformOrigin: 'center top' }}
            >
              {(game.hand?.board ?? []).map((card) => (
                <PlayingCard key={card} card={card} />
              ))}
              {!game.hand && (
                <span className="text-[10px] uppercase tracking-[0.2em] text-sage-dim">
                  {game.status === 'GAME_OVER' ? 'Game over' : 'Shuffling up…'}
                </span>
              )}
            </div>
          </TableFelt>
        </div>
      </div>
    </div>
  );
}

/** One-row in-game chrome (mobile): menu, state chip, inline last event, talk toggle. */
function MobileTopBar({
  game,
  lastEvent,
  stateOpen,
  talkOpen,
  unread,
  onMenu,
  onState,
  onTalk,
  onEvent,
  dares,
}: {
  game: Game;
  lastEvent: GameMessage | undefined;
  stateOpen: boolean;
  talkOpen: boolean;
  unread: number;
  onMenu: () => void;
  onState: () => void;
  onTalk: () => void;
  onEvent: () => void;
  dares?: ReactNode;
}) {
  const street =
    game.status === 'BETTING' && game.hand && !game.hand.complete
      ? game.hand.street
      : game.status.replaceAll('_', ' ').toLowerCase();
  return (
    <div className="flex flex-none items-center gap-2 border-b border-line px-3 pb-2 pt-[max(8px,env(safe-area-inset-top))]">
      <button
        onClick={onMenu}
        aria-label="Menu"
        className="flex h-11 w-11 flex-none items-center justify-center rounded-[13px] border border-line bg-[rgba(216,178,90,0.08)]"
      >
        <span className="flex flex-col gap-[3px]">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-[1.5px] w-3.5 rounded bg-gold-pale" />
          ))}
        </span>
      </button>
      <button
        onClick={onState}
        className={`flex h-11 flex-none items-center gap-1.5 rounded-full border px-3.5 ${
          stateOpen ? 'border-gold bg-[rgba(216,178,90,0.14)]' : 'border-line'
        }`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-gold shadow-[0_0_8px_2px_rgba(216,178,90,0.45)]" />
        <span className="text-[10px] uppercase tracking-[0.14em] text-gold">{street}</span>
        <span className="text-[10px] uppercase tracking-[0.1em] text-sage">#{game.handNumber}</span>
      </button>
      {lastEvent && typeof lastEvent.msg === 'string' ? (
        <button
          key={lastEvent.id}
          onClick={onEvent}
          className={`row-in min-w-0 flex-1 text-left font-serif leading-tight ${headline(game, lastEvent).length > 16 ? 'line-clamp-2 text-[15px]' : 'truncate text-[17px]'} ${lastEvent.messageType === 'PLAY_STYLE' || lastEvent.messageType === 'GAME_STORY' || isBigMoment(lastEvent) ? 'text-gold-pale' : 'text-cream'}`}
        >
          {/* The cause doesn't fit here, and was cut in the middle. The talk below has the whole sentence. */}
          {lastEvent.messageType === 'PLAY_STYLE' ? headline(game, lastEvent).replace(/, because .*/, '.') : headline(game, lastEvent)}
        </button>
      ) : (
        <div className="flex-1" />
      )}
      {dares}
      <button
        onClick={onTalk}
        aria-label="Table talk"
        title="Table talk"
        className={`relative flex h-11 w-11 flex-none items-center justify-center rounded-full border ${
          talkOpen ? 'border-gold bg-[rgba(216,178,90,0.14)] text-gold-pale' : 'border-line text-sage'
        }`}
      >
        <svg width="16" height="16" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 8.5a1.5 1.5 0 0 1-1.5 1.5H6l-3 2.5V10h-.5A1.5 1.5 0 0 1 1 8.5v-4A1.5 1.5 0 0 1 2.5 3h8A1.5 1.5 0 0 1 12 4.5z" />
        </svg>
        {unread > 0 && !talkOpen && (
          <span className="absolute right-2 top-2 h-[7px] w-[7px] rounded-full bg-gold shadow-[0_0_8px_2px_rgba(216,178,90,0.5)]" />
        )}
      </button>
    </div>
  );
}

/** In-game menu sheet: the nav links, theme picker, and tier badge live here on phones. */
function MenuSheet({ game, onClose, onInvite }: { game: Game; onClose: () => void; onInvite?: () => void }) {
  const theme = useTheme();
  const links: [string, string][] = [
    ['Tables', '/games'],
    ['Host a table', '/games/new'],
    ['Models', '/models'],
    ['Rules', '/rules'],
    ['Profile', '/profile'],
  ];
  return (
    <div className="fixed inset-0 z-50 bg-black/60" onClick={onClose}>
      <div
        className="absolute left-3 top-[max(10px,env(safe-area-inset-top))] flex max-h-[calc(100dvh-40px)] w-[min(300px,calc(100vw-24px))] flex-col overflow-y-auto rounded-[18px] border border-line bg-panel p-4 shadow-theme"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pb-2">
          <span className="min-w-0 truncate font-serif text-xl text-cream">{game.theme}</span>
          <span className="flex-none rounded-full bg-gold px-2 py-0.5 text-[9px] uppercase tracking-[0.16em] text-[color:var(--t-acc-ink)]">
            {game.createdWithTier}
          </span>
        </div>
        {onInvite && (
          <button type="button" onClick={onInvite} className="flex min-h-12 flex-none items-center border-b border-line px-1 text-left font-serif text-[19px] text-gold-pale">
            Invite a friend
          </button>
        )}
        {links.map(([label, href], i) => (
          <Link
            key={href}
            href={href}
            className={`flex min-h-12 items-center px-1 font-serif text-[19px] text-cream ${i > 0 ? 'border-t border-line' : ''}`}
          >
            {label}
          </Link>
        ))}
        <Link
          href="/games"
          className="flex min-h-12 items-center border-t border-line px-1 font-serif text-[19px] text-loss"
        >
          Leave table
        </Link>
        <div className="border-t border-line pt-3">
          <CapsLabel className="mb-2">Theme</CapsLabel>
          <div className="flex flex-wrap gap-1.5">
            {THEMES.map((t) => (
              <Pill key={t} selected={theme === t} onClick={() => applyTheme(t)} className="capitalize">
                {t}
              </Pill>
            ))}
          </div>
        </div>
        <button
          onClick={onClose}
          className="mt-4 min-h-12 w-full rounded-full border border-line text-[11px] uppercase tracking-[0.14em] text-sage"
        >
          Back to table
        </button>
      </div>
    </div>
  );
}

/** Portrait-only strip under the felt: the last few lines of talk, tap to open the sheet. */
function TalkPreview({
  game,
  messages,
  onOpen,
  dares,
  newDares,
  onDares,
}: {
  game: Game;
  messages: GameMessage[];
  onOpen: () => void;
  dares: Dare[];
  newDares: boolean;
  onDares: () => void;
}) {
  const parting = new Set(lastWords(game, messages).values());
  const talk = messages
    .filter((m) => [...TALK_TYPES, ...FEELING_TYPES, 'HUMAN_PLAYER_MESSAGE'].includes(m.messageType))
    .slice(-3);
  return (
    <div className="relative h-[152px] flex-none">
    <button onClick={onOpen} className="flex h-full w-full flex-col overflow-hidden px-3 text-left">
      <div className="flex w-full flex-none items-center justify-between border-b border-line pb-1">
        <span className="text-[9px] uppercase tracking-[0.18em] text-sage">Table talk</span>
        <span className="text-[9px] uppercase tracking-[0.1em] text-sage-dim">Tap to open</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden pt-1.5">
        {talk.map((m) =>
          FEELING_TYPES.includes(m.messageType) ? (
            <div key={m.id} className="border-l-2 border-gold py-0.5 pl-2.5 text-[12px] leading-snug text-gold-pale">
              {String(m.msg)}
            </div>
          ) : (
            <ChatBubble
              key={m.id}
              author={m.authorName}
              authorColor={avatarColor(game, m.authorName)}
              mine={m.authorName === game.humanPlayerName}
              note={parting.has(m) ? 'last words' : undefined}
            >
              {typeof m.msg === 'string' ? m.msg : ''}
            </ChatBubble>
          ),
        )}
        {talk.length === 0 && <span className="pb-2 text-[12px] text-sage-dim">Quiet table, for now.</span>}
      </div>
    </button>
    {dares.length > 0 && (
      // On the line of the strip, but tall enough for a thumb.
      <button type="button" onClick={onDares} className="absolute -top-3.5 left-1/2 flex h-10 -translate-x-1/2 items-center px-2">
        <span className={`rounded-full border px-2.5 py-0.5 text-[10px] uppercase tracking-[0.12em] ${newDares ? 'border-gold bg-panel text-gold-pale' : 'border-line bg-panel text-sage'}`}>{dareCount(dares)}</span>
      </button>
    )}
    </div>
  );
}

/**
 * The hand + actions unit (handoff spec): a bottom panel in portrait, a 168px right
 * rail in landscape. Same legality/sizer logic as the desktop HeroBar.
 */
function ActionPanel({
  game,
  messages,
  myTurn,
  acting,
  onAction,
  onNextHand,
  onShow,
  onDuel,
  onLook,
  onSkip,
  autoDeal,
  onAutoDeal,
  rail,
}: {
  game: Game;
  /** For the end of the night, which quotes the player. */
  messages: GameMessage[];
  myTurn: boolean;
  acting: boolean;
  autoDeal: boolean;
  onSkip: () => void;
  onAutoDeal: (on: boolean) => void;
  onAction: (type: ActionType, amount?: number) => void;
  onNextHand: () => void;
  onShow: () => void;
  onDuel: () => void;
  onLook: () => void;
  rail: boolean;
}) {
  const hand = game.hand;
  const me = hand?.players.find((p) => p.name === game.humanPlayerName);
  const legal = hand && !hand.complete ? humanLegal(hand, game.humanPlayerName) : null;
  const [raiseTo, setRaiseTo] = useState(0);
  const [sizerOpen, setSizerOpen] = useState(false);
  useEffect(() => {
    // Always from the smallest one: an amount left over from an earlier hand is a trap.
    if (legal) setRaiseTo(legal.minRaiseTo);
    if (!myTurn) setSizerOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hand?.street, hand?.currentBet, myTurn]);

  const shell = rail
    ? 'flex w-[168px] flex-none flex-col justify-center gap-3 overflow-y-auto border-l border-line py-2 pl-3.5 pr-3'
    : 'flex flex-none flex-col gap-2.5 border-t border-line px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2';

  if (isOut(game)) return <EndPanel game={game} messages={messages} acting={acting} autoDeal={autoDeal} onSkip={onSkip} onAutoDeal={onAutoDeal} className={shell} narrow={rail} />;
  if (justSat(game)) return <JustSat game={game} acting={acting} onNextHand={onNextHand} className={shell} />;
  if (!hand || !me) return <div className={rail ? 'w-[168px] flex-none border-l border-line' : 'h-3 flex-none'} />;
  const behind = chipsOf(game, me.name);
  const offer = showOffer(game, me.name);
  const presets = legal ? raiseSizes(hand.currentBet, legal) : [];
  const size = legal ? withinRange(raiseTo, legal) : 0;

  return (
    <div className={shell}>
      <div className={rail ? 'flex flex-col items-start gap-1.5' : 'flex items-center gap-2.5'}>
        <div>
          <CapsLabel className="text-[9px]">Your hand</CapsLabel>
          <div className="mt-0.5 flex origin-top-left scale-[0.92] gap-1.5">
            {(me.holeCards ?? []).map((card) => (
              <PlayingCard key={card} card={card} />
            ))}
          </div>
        </div>
        {offer?.hint
          ? <div className={`text-[12px] leading-tight text-sage ${rail ? '' : 'min-w-0 flex-1 pt-3'}`}>{offer.hint}</div>
          : (
            <div className={rail ? '' : 'min-w-0 flex-1 pt-3'}>
              <HandName hand={hand} cards={me.holeCards} folded={me.folded} />
              {/* The talk, which says it on a computer, is closed here most of the time. */}
              {claimInPlay(game) && <div className="text-[12px] leading-tight text-sage">You claim a {claimInPlay(game)} hand</div>}
              <Watching game={game} acting={acting} onLook={onLook} />
              {duelOf(game, me.name)?.call && <div className="text-[12px] leading-tight text-gold-pale">{duelOf(game, me.name)!.call}</div>}
            </div>
          )}
        <div className={rail ? '' : 'text-right'}>
          <CapsLabel className="text-[9px]">Stack</CapsLabel>
          <div className="font-serif text-[17px] leading-tight tabular-nums text-parchment">
            {behind.toLocaleString()}
          </div>
        </div>
      </div>

      {myTurn && legal && legal.canRaise && sizerOpen && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <AmountInput value={raiseTo} size={size} onChange={setRaiseTo} className="text-lg" />
            <div className="flex flex-wrap gap-1">
              {presets.map(([label, v]) => (
                <Pill key={label} className="!min-h-8 !px-2.5 text-[11px]" onClick={() => setRaiseTo(v)}>
                  {label}
                </Pill>
              ))}
            </div>
          </div>
          <input
            type="range"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            step={hand.bigBlind / 2}
            value={raiseTo}
            onChange={(e) => setRaiseTo(Number(e.target.value))}
            className="accent-gold"
          />
        </div>
      )}

      {game.status === 'HAND_RESULTS' ? (
        // With the last two there can be three buttons here.
        <div className={`flex gap-2 ${rail ? 'flex-col' : ''} ${!offer || !duelOf(game, me.name) ? '' : rail ? '[&>button]:!min-h-0 [&>button]:!h-9 [&>button]:!px-1 [&>button]:!text-[11px] [&>button]:!tracking-normal' : '[&>button]:!px-2 [&>button]:!text-[12px]'}`}>
          {offer && <Button variant="dark" size="lg" onClick={onShow} disabled={acting} className="w-full uppercase tracking-[0.08em]">{offer.label}</Button>}
          <DuelButton game={game} acting={acting} onDuel={onDuel} className="w-full" />
          <Button variant="gold" size="lg" onClick={onNextHand} disabled={acting || !runsTable(game)} className="w-full uppercase tracking-[0.08em]">
            {!runsTable(game) ? <DealsNext game={game} /> : acting ? 'One moment…' : 'Deal next hand'}
          </Button>
        </div>
      ) : legal && me.allIn ? (
        <span className="text-[10px] uppercase tracking-[0.14em] text-gold-pale">You are all in. The others decide</span>
      ) : legal && !me.folded ? (
        <div className={rail ? 'flex flex-col gap-2' : 'flex gap-2'}>
          <FoldButton key={foldKey(hand, myTurn)} free={!legal.callAmount} disabled={acting || !myTurn} onFold={() => onAction('fold')} className="w-full" />
          <Button
            variant="moss"
            size="lg"
            disabled={acting || !myTurn}
            onClick={() => onAction(legal.callAmount ? 'call' : 'check')}
            className="w-full uppercase tracking-[0.08em]"
          >
            {legal.callAmount ? `Call ${legal.callAmount.toLocaleString()}` : 'Check'}
          </Button>
          {legal.canRaise && (
            <Button
              variant="gold"
              size="lg"
              disabled={acting || !myTurn}
              onClick={() => {
                if (!sizerOpen) setSizerOpen(true);
                else onAction(hand.currentBet === 0 ? 'bet' : 'raise', size);
              }}
              className="w-full uppercase tracking-[0.08em]"
            >
              {sizerOpen
                ? size >= legal.maxRaiseTo ? 'All in' : `${hand.currentBet === 0 ? 'Bet' : 'Raise'} ${size.toLocaleString()}`
                : `${hand.currentBet === 0 ? 'Bet' : 'Raise'}…`}
            </Button>
          )}
        </div>
      ) : legal && me.folded ? (
        <span className="text-[10px] uppercase tracking-[0.14em] text-sage-dim">
          You folded. Watching the hand
        </span>
      ) : null}
    </div>
  );
}

function PokerTable({
  game,
  bubbles,
  onDismissBubble,
  onBotClick,
  paused,
}: {
  game: Game;
  bubbles: Record<string, string>;
  onDismissBubble: (name: string) => void;
  onBotClick: (name: string) => void;
  paused: boolean;
}) {
  const seats = [...game.seats].sort((a, b) => a.seatIndex - b.seatIndex);
  const n = seats.length;
  const humanIdx = seats.findIndex((s) => s.isHuman);
  const pot = potOf(game);
  const result = resultView(game);
  const [flights, setFlights] = useState<ChipFlight[]>([]);
  const flightIdRef = useRef(0);
  const prevRef = useRef<{ street: string | null; committed: Record<string, number> }>({
    street: null,
    committed: {},
  });

  const seatPos = (i: number) => {
    const angle = ((i - humanIdx) / n) * 2 * Math.PI;
    // Rounded: the browser shortens long decimals, and React then sees another style than
    // the server wrote.
    const round = (value: number) => Math.round(value * 100) / 100;
    return { left: round(50 + 49 * Math.sin(angle)), top: round(50 + 50 * Math.cos(angle)) };
  };
  // chip stack sits between the seat and the pot
  const stackPos = (i: number) => {
    const p = seatPos(i);
    // Level with their bet, a seat with a long name would cover it.
    const level = Math.abs(p.top - 50) < 8;
    return { left: p.left + (50 - p.left) * (level ? 0.52 : 0.42), top: p.top + (50 - p.top) * 0.4 };
  };

  // Shown hands lie right in front of their seat, clear of the middle, where the result is.
  const shownPos = (i: number) => {
    const { left, top } = seatPos(i);
    if (Math.abs(left - 50) < 35) return { left, top: top + (50 - top) * (top > 55 ? 0.38 : 0.42) };
    // With four seats two of them sit level with the board and the result: their cards go above the seat.
    if (Math.abs(top - 50) < 8) return { left: left + (50 - left) * 0.34, top: top - 20 };
    // Beside the lower seats the board is near, so those stay closer to the seat.
    return top > 55 ? { left: left + (50 - left) * 0.42, top: top + 2 } : { left: left + (50 - left) * 0.53, top: top - 5 };
  };

  // Detect bets (chips fly seat → stack) and street changes (stacks sweep → pot).
  useEffect(() => {
    const hand = game.hand;
    const prev = prevRef.current;
    const spawned: ChipFlight[] = [];
    if (hand) {
      const sameStreet = prev.street === `${hand.handNumber}:${hand.street}`;
      for (const p of hand.players) {
        const i = seats.findIndex((s) => s.name === p.name);
        if (i < 0) continue;
        const before = sameStreet ? (prev.committed[p.name] ?? 0) : 0;
        if (sameStreet && p.streetCommitted > before) {
          spawned.push({ id: flightIdRef.current++, from: seatPos(i), to: stackPos(i) });
        }
        if (!sameStreet && (prev.committed[p.name] ?? 0) > 0) {
          spawned.push({
            id: flightIdRef.current++,
            from: stackPos(i),
            to: { left: 50, top: 52 },
          });
        }
      }
      prevRef.current = {
        street: `${hand.handNumber}:${hand.street}`,
        committed: Object.fromEntries(hand.players.map((p) => [p.name, p.streetCommitted])),
      };
    } else {
      prevRef.current = { street: null, committed: {} };
    }
    if (spawned.length) {
      setFlights((f) => [...f, ...spawned]);
      const ids = new Set(spawned.map((s) => s.id));
      setTimeout(() => setFlights((f) => f.filter((x) => !ids.has(x.id))), 800);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.hand?.street, game.hand?.handNumber, game.hand?.players]);

  const lastActionOf = (name: string) => {
    const log = game.hand?.actionLog ?? [];
    for (let i = log.length - 1; i >= 0; i--) {
      if (log[i].player === name && log[i].street === game.hand?.street) {
        const a = log[i];
        return a.type + (a.amount ? ` ${a.amount.toLocaleString()}` : '');
      }
    }
    return '';
  };

  const handPlayers = game.hand && !game.hand.complete ? game.hand.players : null;
  const { small: sbName, big: bbName } = (handPlayers && game.hand?.posted) || {};

  // During the between-hands pause, everyone who reached showdown has their cards on the felt.
  const showdownCards = shownHands(game);

  return (
    <TableFelt
      seats={
        <>
          {/* committed-bet chip stacks */}
          {game.hand &&
            !game.hand.complete &&
            game.hand.players.map((p) => {
              const i = seats.findIndex((s) => s.name === p.name);
              if (i < 0 || p.folded || p.streetCommitted <= 0) return null;
              const pos = stackPos(i);
              return (
                <div
                  key={`${p.name}-${p.streetCommitted}`}
                  className="chip-pop absolute z-[12] flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-panel py-0.5 pl-1 pr-2"
                  style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
                >
                  <span className="flex items-center">
                    {[0, 1, 2].map((c) => (
                      <span
                        key={c}
                        className={`h-3 w-3 rounded-full border border-black/50 shadow-sm ${c > 0 ? '-ml-1.5' : ''}`}
                        style={{ background: 'var(--t-chip)' }}
                      />
                    ))}
                  </span>
                  <span className="text-[11px] tabular-nums tracking-[0.02em] text-cream">
                    {p.streetCommitted.toLocaleString()}
                  </span>
                </div>
              );
            })}
          {flights.map((f) => (
            <FlyingChip key={f.id} flight={f} />
          ))}
          {/* showdown reveal — cards fan out where each player's chips sat */}
          {showdownCards &&
            seats.map((seat, i) => {
              const shown = showdownCards.get(seat.name);
              if (!shown) return null;
              const pos = shownPos(i);
              return (
                <div
                  key={`show-${seat.name}`}
                  className="absolute z-[13] -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
                >
                  <ShownHand {...shown} />
                </div>
              );
            })}
          {seats.map((seat, i) => {
            const { left, top } = seatPos(i);
            const bot = game.bots.find((b) => b.name === seat.name);
            const model = bot && findModelConfig(bot.aiType);
            const player = game.hand?.players.find((p) => p.name === seat.name);
            const behind = chipsOf(game, seat.name);
            const acting = !game.hand?.complete && game.hand?.toAct === seat.name;
            return (
              <div
                key={seat.seatIndex}
                className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
                // left is clamped so edge seats stay on-screen: on narrow containers the
                // ellipse would put seat centers ~30px from the edge, hanging half the
                // pill outside the viewport.
                style={{
                  left: `clamp(3.5rem, ${left}%, calc(100% - 3.5rem))`,
                  top: `${top}%`,
                }}
              >
                {acting && (
                  <ActingBadge paused={paused} ends={turnEnds(game)} />
                )}
                {(() => {
                  const pill = (
                    <SeatPill
                      name={seat.name}
                      stack={behind}
                      avatarColor={avatarColor(game, seat.name)}
                      portrait={portraitOf(game, seat.name)}
                      isHuman={seat.isHuman}
                      playStyle={seat.isHuman || seat.isGuest || seat.status === 'eliminated' ? undefined : styleOf(game, seat.name)}
                      tag={model?.displayName}
                      lastAction={isSettled(game) ? undefined : player?.allIn && !player.folded ? 'all in' : lastActionOf(seat.name)}
                      folded={player?.folded}
                      active={acting && !paused}
                      dimmed={seat.status === 'eliminated' || player?.folded}
                      out={seat.status === 'eliminated'}
                      dealer={game.buttonSeat === seat.seatIndex}
                      blind={seat.name === sbName ? 'SB' : seat.name === bbName ? 'BB' : undefined}
                    />
                  );
                  return (
                    <button
                      type="button"
                      onClick={() => onBotClick(seat.name)}
                      title={seat.isHuman ? 'What they think of you' : seat.isGuest ? `What they think of ${seat.name}` : `${seat.name}: mood, relations, model`}
                      className="block text-left"
                    >
                      {pill}
                    </button>
                  );
                })()}
              </div>
            );
          })}
          {/* speech bubbles — their own felt-level layer, clamped to the container so
              they can never leave the screen, and draggable out of the way */}
          {seats.map((seat, i) => {
            // The cards on the felt matter more than the gloating, which is in the talk, too.
            const bubble = !noBubbles(showdownCards) && !showdownCards?.has(seat.name) && bubbles[seat.name];
            if (!bubble) return null;
            const { left, top } = seatPos(i);
            return (
              <SeatBubble
                key={`${seat.seatIndex}:${bubble}`}
                author={seat.name}
                authorColor={avatarColor(game, seat.name)}
                left={left}
                top={top}
                bet={stackPos(i).left}
                text={bubble}
                onDismiss={() => onDismissBubble(seat.name)}
              />
            );
          })}
        </>
      }
    >
      {result ? (
        <HandOutcome result={result} size={28} crowded={(showdownCards?.size ?? 0) > 4} />
      ) : (
        <div className="pot-block text-center">
          <div className="pot-label text-[10px] uppercase tracking-[0.24em] text-sage">Pot</div>
          <div
            key={pot}
            className="pot-amount pot-pulse font-serif text-4xl leading-none tabular-nums text-parchment"
          >
            {pot.toLocaleString()}
          </div>
        </div>
      )}
      <div className="flex min-h-[76px] items-center gap-2">
        {(game.hand?.board ?? []).map((card) => (
          <PlayingCard key={card} card={card} />
        ))}
        {!game.hand && (
          <span className="text-[11px] uppercase tracking-[0.2em] text-sage-dim">
            {game.status === 'GAME_OVER' ? 'Game over' : 'Shuffling up…'}
          </span>
        )}
      </div>
    </TableFelt>
  );
}

function HeroBar({
  game,
  messages,
  paused,
  myTurn,
  acting,
  onAction,
  onNextHand,
  onShow,
  onDuel,
  onLook,
  onSkip,
  autoDeal,
  onAutoDeal,
}: {
  game: Game;
  /** For the end of the night, which quotes the player. */
  messages: GameMessage[];
  paused: boolean;
  myTurn: boolean;
  acting: boolean;
  autoDeal: boolean;
  onSkip: () => void;
  onAutoDeal: (on: boolean) => void;
  onAction: (type: ActionType, amount?: number) => void;
  onNextHand: () => void;
  onShow: () => void;
  onDuel: () => void;
  onLook: () => void;
}) {
  const hand = game.hand;
  const me = hand?.players.find((p) => p.name === game.humanPlayerName);
  const legal = hand && !hand.complete ? humanLegal(hand, game.humanPlayerName) : null;
  const [raiseTo, setRaiseTo] = useState(0);
  const [sizerOpen, setSizerOpen] = useState(false);

  useEffect(() => {
    // Always from the smallest one: an amount left over from an earlier hand is a trap.
    if (legal) setRaiseTo(legal.minRaiseTo);
    if (!myTurn) setSizerOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hand?.street, hand?.currentBet, myTurn]);

  if (isOut(game)) {
    return <EndPanel game={game} messages={messages} acting={acting} autoDeal={autoDeal} onSkip={onSkip} onAutoDeal={onAutoDeal} /* the top margin is for the bottom seat, which hangs below the felt */ className="mx-6 mb-3 mt-8 flex-none r-md shadow-theme border border-line bg-panel px-4 py-3 [@media(max-height:800px)]:mb-2 [@media(max-height:800px)]:py-2 [@media(max-height:800px)]:[&_.end-hint]:hidden" />;
  }
  if (justSat(game)) return <JustSat game={game} acting={acting} onNextHand={onNextHand} className="flex flex-none items-center gap-4 px-3 pb-2.5 sm:px-6 sm:pb-5" />;
  if (!hand || !me) return <div className="h-5 flex-none" />;

  const presets = legal ? raiseSizes(hand.currentBet, legal) : [];
  const size = legal ? withinRange(raiseTo, legal) : 0;
  const offer = showOffer(game, me.name);

  return (
    // z-40: the bottom seats hang below the felt (z-20/z-35 with theme tilts) and would
    // otherwise paint over the raise sizer and swallow clicks on its preset pills.
    <div className="relative z-40 flex-none px-3 pb-2.5 sm:px-6 sm:pb-5">
      {myTurn && legal && legal.canRaise && sizerOpen && (
        <div className="mb-3 mt-7 flex flex-col gap-2.5 r-md shadow-theme border border-line bg-panel p-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <CapsLabel>Bet size</CapsLabel>
            <AmountInput value={raiseTo} size={size} onChange={setRaiseTo} className="text-xl" />
            <div className="ml-auto flex flex-wrap gap-1.5">
              {presets.map(([label, v]) => (
                <Pill key={label} onClick={() => setRaiseTo(v)}>
                  {label}
                </Pill>
              ))}
            </div>
          </div>
          <input
            type="range"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            step={hand.bigBlind / 2}
            value={raiseTo}
            onChange={(e) => setRaiseTo(Number(e.target.value))}
            className="accent-gold"
          />
        </div>
      )}
      {/* narrow screens: the stack rides above so cards and buttons share one row */}
      <div className="mb-1 text-sm tabular-nums text-gold sm:hidden">
        {chipsOf(game, me.name).toLocaleString()}
      </div>
      {/* overflow-x-auto: worst-case (big call amounts on a tiny screen) scrolls, never wraps */}
      <div className="flex flex-nowrap items-center gap-2.5 overflow-x-auto sm:gap-3.5">
        <div className="flex items-center gap-2.5">
          <CapsLabel className="hidden sm:block lg:max-xl:hidden">Your hand</CapsLabel>
          <div className="flex gap-2">
            {(me.holeCards ?? []).map((card) => (
              <PlayingCard key={card} card={card} />
            ))}
          </div>
          <div className="ml-1 hidden sm:block">
            {/* Your seat says both, and a small laptop needs the room for "Watch Mara". */}
            <div className="lg:max-xl:hidden">
              <div className="font-serif text-lg leading-tight text-cream">{game.humanPlayerName}</div>
              <div className="text-sm tabular-nums text-gold">
                {chipsOf(game, me.name).toLocaleString()}
              </div>
            </div>
            <HandName hand={hand} cards={me.holeCards} folded={me.folded} />
          </div>
        </div>
        {/* The bottom seat hangs down to here on a low screen. */}
        <div className="min-w-0 flex-1 pl-3 pt-1.5 text-right">
          {!offer && <Watching game={game} acting={acting} onLook={onLook} wide />}
          {!offer && duelOf(game, me.name)?.call && <div role="status" className="text-[13px] leading-tight text-gold-pale">{duelOf(game, me.name)!.call}</div>}
        </div>
        {/* Between hands the table lingers on the result until the player deals. */}
        {offer && (
          <>
            {offer.hint && <span className="hidden text-[13px] text-sage sm:inline">{offer.hint}</span>}
            <Button variant="dark" size="lg" onClick={onShow} disabled={acting} className="whitespace-nowrap uppercase tracking-[0.08em]">{offer.label}</Button>
          </>
        )}
        {game.status === 'HAND_RESULTS' && <DuelButton game={game} acting={acting} onDuel={onDuel} className="whitespace-nowrap" />}
        {game.status === 'HAND_RESULTS' && (
          <Button
            variant="gold"
            size="lg"
            onClick={onNextHand}
            disabled={acting || !runsTable(game)}
            className="whitespace-nowrap uppercase tracking-[0.08em]"
          >
            {!runsTable(game) ? <DealsNext game={game} /> : acting ? 'One moment…' : 'Deal next hand'}
          </Button>
        )}
        {/* Always visible while a hand runs — disabled until it's your turn, so the game
            controls have a fixed home and the wait state is spelled out next to them. */}
        {legal && me.allIn && <span className="text-[11px] uppercase tracking-[0.18em] text-gold-pale">You are all in. The others decide</span>}
        {legal && !me.folded && !me.allIn && (
          <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2.5">
            {/* narrow screens rely on the top bar's "X is thinking…" instead */}
            {!myTurn && (
              <span className="mr-1 hidden text-[11px] uppercase tracking-[0.18em] text-sage sm:inline">
                {paused ? 'The game is paused' : hand.toAct ? `Waiting for ${hand.toAct}…` : 'dealing…'}
              </span>
            )}
            <FoldButton key={foldKey(hand, myTurn)} free={!legal.callAmount} disabled={acting || !myTurn} onFold={() => onAction('fold')} />
            <Button
              variant="moss"
              size="lg"
              disabled={acting || !myTurn}
              onClick={() => onAction(legal.callAmount ? 'call' : 'check')}
              className="uppercase tracking-[0.08em]"
            >
              {legal.callAmount ? `Call ${legal.callAmount.toLocaleString()}` : 'Check'}
            </Button>
            {legal.canRaise && (
              <Button
                variant="gold"
                size="lg"
                disabled={acting || !myTurn}
                onClick={() => {
                  if (!sizerOpen) setSizerOpen(true);
                  else onAction(hand.currentBet === 0 ? 'bet' : 'raise', size);
                }}
                className="uppercase tracking-[0.08em]"
              >
                {sizerOpen
                  ? size >= legal.maxRaiseTo ? 'All in' : `${hand.currentBet === 0 ? 'Bet' : 'Raise'} ${size.toLocaleString()}`
                  : `${hand.currentBet === 0 ? 'Bet' : 'Raise'}…`}
              </Button>
            )}
          </div>
        )}
        {legal && me.folded && (
          <span className="text-[11px] uppercase tracking-[0.18em] text-sage-dim">
            You folded. Watching the hand play out
          </span>
        )}
      </div>
    </div>
  );
}

/** A look at the character whose bet you face, or what it showed (lib/game/signs.ts). Empty most of the time. */
function Watching({ game, acting, onLook, wide = false }: { game: Game; acting: boolean; onLook: () => void; /** On a computer, beside the buttons. */ wide?: boolean }) {
  const bot = canWatch(game, game.humanPlayerName);
  if (bot) {
    const style = styleOf(game, bot);
    const ease = `${style[0].toUpperCase()}${style.slice(1)}: ${EASE[style]}`;
    return (
      <div className={wide ? 'flex items-center justify-end gap-2.5' : 'mt-1'}>
        {wide && <span className="hidden text-[12px] leading-tight text-sage xl:inline">{ease}</span>}
        <Pill className={wide ? 'flex-none' : '!min-h-9 max-w-full truncate'} onClick={onLook} disabled={acting} title={ease}>Watch {bot}</Pill>
      </div>
    );
  }
  const look = lookLine(game, game.humanPlayerName);
  if (!look) return null;
  return (
    <div role="status" className={`leading-tight ${look.old ? 'opacity-60' : ''} ${wide ? 'text-[13px]' : 'mt-1 text-[12px]'}`}>
      <div className="text-gold-pale">{look.what}</div>
      <div className="text-sage">{look.means}</div>
    </div>
  );
}

/** What you have found out about a character's signs, in the seat dialog. */
function SignList({ game, name }: { game: Game; name: string }) {
  const counts = signCounts(pastLooks(game), name);
  return (
    <div className="mt-3 rounded-xl border border-line px-3.5 py-2.5">
      <div className="text-[13px] text-cream">What gives {name} away</div>
      {counts.map((c) => (
        <div key={c.sign} className="mt-1 text-[12px] leading-snug text-parchment">
          {name} {SIGNS[c.sign][1]}: {[countText(c), c.unknown && `cards never seen ${times(c.unknown)}`].filter(Boolean).join(', ')}
        </div>
      ))}
      {bothAlike(counts) && <div className="mt-1 text-[12px] leading-snug text-gold-pale">Both can&apos;t mean the same: one of them has misled you. See more cards.</div>}
      <div className="mt-1 text-[12px] leading-snug text-sage">
        {counts.length
          ? `While ${name} is ${styleOf(game, name)}, ${EASE[styleOf(game, name)]}. Good means ${GOOD_MEANS}.`
          : `There are two signs: one mostly comes with a good hand (${GOOD_MEANS}), the other with a weaker one. When you have to answer a bet by ${name}, watch, and then see the cards.`}
      </div>
    </div>
  );
}

/** The amount of a bet, to read or to type. While typing it may be too small; the button beside it names what counts. */
function AmountInput({ value, size, onChange, className }: { value: number; size: number; onChange: (n: number) => void; className: string }) {
  return (
    <input
      inputMode="numeric"
      aria-label="Bet amount"
      value={value ? value.toLocaleString('en-US') : ''}
      onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '').slice(0, 7)))}
      onFocus={(e) => e.target.select()}
      onBlur={() => onChange(size)}
      className={`w-[92px] border-b border-line bg-transparent font-serif tabular-nums text-parchment outline-none focus:border-gold ${className}`}
    />
  );
}

/** A new decision asks again. */
const foldKey = (hand: HandState, myTurn: boolean) => `${hand.street}-${hand.currentBet}-${myTurn}`;

/** Folding when a check costs nothing is allowed and almost always a slip, so it takes a second press. */
function FoldButton({ free, disabled, onFold, className = '' }: { free: boolean; disabled: boolean; onFold: () => void; className?: string }) {
  const [asked, setAsked] = useState(false);
  return (
    <Button
      variant="dark"
      size="lg"
      disabled={disabled}
      title={free ? 'Checking costs nothing' : undefined}
      onClick={() => (free && !asked ? setAsked(true) : onFold())}
      className={`uppercase tracking-[0.08em] ${className}`}
    >
      {asked ? 'Fold anyway?' : 'Fold'}
    </Button>
  );
}

/** What your cards are worth so far. After the hand the shown cards say it. */
function HandName({ hand, cards, folded, className = '' }: { hand: HandState; cards: Card[] | null; folded: boolean; className?: string }) {
  const name = cards && !folded && !hand.complete ? handSoFar(cards, hand.board) : null;
  return <div className={`text-[13px] leading-tight text-parchment ${className}`}>{name}</div>;
}

/** Took a character's place after a hand, so there are no cards of theirs on the table yet. */
const justSat = (game: Game): boolean =>
  game.status === 'HAND_RESULTS' && !!game.humanPlayerName && !game.hand?.players.some((p) => p.name === game.humanPlayerName);

function JustSat({ game, acting, onNextHand, className }: { game: Game; acting: boolean; onNextHand: () => void; className: string }) {
  return (
    <div className={className}>
      <div className="flex-1">
        <div className="font-serif text-lg leading-tight text-cream">You have a seat</div>
        <div className="text-[13px] text-sage">Your first cards come with the next hand. You start with {chipsOf(game, game.humanPlayerName).toLocaleString()} chips.</div>
      </div>
      <Button variant="gold" size="lg" onClick={onNextHand} disabled={acting || !runsTable(game)} className="uppercase tracking-[0.08em]">
        {!runsTable(game) ? <DealsNext game={game} /> : acting ? 'Dealing…' : 'Deal next hand'}
      </Button>
    </div>
  );
}

/** A guest's button between hands: whom everybody waits for, and when this page may deal instead. */
function DealsNext({ game }: { game: Game }) {
  const left = useSecondsLeft(overdueAt(game));
  return <>{left === null || left > 45 ? 'The host deals next' : left > 0 ? `You can deal in ${left}` : 'One moment...'}</>;
}

/** Seconds until a moment, for a countdown. */
function useSecondsLeft(ends: number | null): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (ends === null) return;
    const timer = setInterval(() => setLeft(Math.max(Math.ceil((ends - Date.now()) / 1000), 0)), 500);
    return () => {
      clearInterval(timer);
      setLeft(null);
    };
  }, [ends]);
  return left;
}

function ActingBadge({ paused, ends }: { paused: boolean; /** The clock of a person others wait for. */ ends: number | null }) {
  const left = useSecondsLeft(ends);
  return (
    <div
      className={`absolute -top-[13px] left-1/2 z-[2] -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[8px] uppercase tracking-[0.22em] ${
        paused ? 'border border-line bg-panel text-sage' : 'bg-gold text-[color:var(--t-acc-ink)]'
      }`}
    >
      {paused ? 'Paused' : left !== null && left <= 30 ? `${left} seconds` : 'Acting'}
    </div>
  );
}

/** One entry of the events in the talk: quiet for the moves, loud for what decides a game. */
function EventItem({ item }: { item: Exclude<FeedItem, { kind: 'message' }> }) {
  switch (item.kind) {
    case 'deal':
      return (
        <div className="row-in mt-2 flex items-center gap-2.5 text-[11px] text-sage">
          <span className="h-px flex-1 bg-line" />
          <span className="max-w-[80%] text-center leading-snug">
            <span className="text-cream">Hand {item.hand}</span>{' '}
            <span className={item.raised ? 'font-semibold text-gold' : ''}>{item.text}</span>
          </span>
          <span className="h-px flex-1 bg-line" />
        </div>
      );
    case 'moves':
      return <p className="row-in text-[12px] leading-snug text-sage">{item.text}</p>;
    case 'allIn':
    case 'shown':
      return <p className="row-in font-serif text-[16px] leading-tight text-cream">{item.text}</p>;
    case 'board':
      return (
        <p className="row-in flex flex-wrap gap-x-3 text-[13px] leading-snug text-sage">
          {item.streets.map(({ name, cards }) => (
            <span key={name}>
              {name}{' '}
              {cards.map((card) => (
                <span key={card} className={`mr-1 font-semibold tabular-nums ${/[hd]$/.test(card) ? 'text-loss' : 'text-cream'}`}>
                  {cardText(card)}
                </span>
              ))}
            </span>
          ))}
        </p>
      );
    case 'result':
      return (
        <div className="row-in r-sm border border-line bg-panel px-3 py-2">
          <div className="font-serif text-[17px] leading-tight text-gold-pale">{item.result.title}</div>
          {item.result.line && <div className="text-[12px] leading-snug text-parchment">{item.result.line}</div>}
          {item.result.out.length > 0 && <div className="text-[12px] font-semibold leading-snug text-loss">{outText(item.result.out)}</div>}
          {item.result.word && <div className="text-[12px] leading-snug text-gold-pale">{item.result.word}</div>}
          {item.result.tell && <div className="text-[12px] leading-snug text-gold-pale">{item.result.tell}</div>}
          {item.result.notes.map((note) => (
            <div key={note} className="text-[12px] leading-snug text-sage">{note}</div>
          ))}
        </div>
      );
  }
}

function Rail({
  game,
  messages,
  open,
  overlay,
  queue,
  onToggle,
  onSend,
  onNudge,
  onPickSpeaker,
  chatError,
  onRetry,
  heardEnough,
  heardFull,
  heardEarly,
  heardClaim,
  onFeeling,
  variant = 'desktop',
}: {
  /** Named under the composer: words count once per hand. */
  heardEnough: string[];
  heardFull: string[];
  heardEarly: string[];
  heardClaim?: 'strong' | 'weak';
  /** A line about somebody's mood was tapped. */
  onFeeling: (name: string) => void;
  game: Game;
  messages: GameMessage[];
  open: boolean;
  /** Narrow screens: float over the table instead of squeezing it, and vanish when closed. */
  overlay: boolean;
  /** desktop = collapsible side rail; sheet = portrait bottom sheet; panel = landscape right panel. */
  variant?: 'desktop' | 'sheet' | 'panel';
  /** Speakers still queued, in order — [0] is talking now. */
  queue: string[];
  onToggle: () => void;
  /** Resolves to a notice when the message was refused (the draft is kept). */
  onSend: (text: string) => Promise<string | void>;
  onNudge: () => Promise<void>;
  onPickSpeaker: (name: string) => Promise<void>;
  chatError: GameErrorState | null;
  onRetry: (lane: Lane, model?: string) => Promise<void>;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [eventsShown, setEventsShown] = useState(true);
  const [prodding, setProdding] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);

  // While speakers are queued, the mic is theirs: no new message or nudge until it drains.
  const queueBusy = queue.length > 0;

  // Same budget the server enforces, computed from the same message log.
  const budget = chatBudget(game, messages);
  /** The night itself is running out of replies, not only this hand. */
  const lowGame = budget.gameLimit - budget.gameUsed <= budget.remaining;
  const spent = budget.remaining === 0;
  const speakers = liveBots(game);

  // A failure with nothing queued leaves these controls live — they are the way out of it.
  const chatStalled = chatError?.retryable === true;

  const prod = async (run: () => Promise<void>) => {
    if (prodding || spent || chatStalled || queueBusy) return;
    setProdding(true);
    try {
      await run();
    } finally {
      setProdding(false);
    }
  };

  const parting = new Set(lastWords(game, messages).values());
  const feed = eventFeed(
    game,
    messages.filter((m) => m.recipientName === 'ALL' || m.recipientName === game.humanPlayerName),
    eventsShown,
  ).slice(-CHAT_FEED_LIMIT);

  // Keyed on the last id, not length — a capped feed keeps a constant length.
  // Opening the rail jumps straight to the newest message (the feed remounts at the
  // top when closed); the smooth glide is only for new talk while it's already open.
  // The last paragraph of moves grows without a new id.
  const last = feed[feed.length - 1];
  const lastFeedId = last?.kind === 'moves' ? last.id + last.text : last?.id;
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    endRef.current?.scrollIntoView({
      behavior: wasOpenRef.current ? 'smooth' : 'instant',
      block: 'nearest',
    });
    wasOpenRef.current = true;
  }, [lastFeedId, open]);

  const submit = async () => {
    const text = draft.trim();
    if (text && queueBusy && !chatStalled) setNotice(`${queue[0]} is talking. Send it in a moment.`);
    if (!text || sending || chatStalled || queueBusy) return;
    setSending(true);
    setDraft('');
    setNotice(null);
    try {
      const refused = await onSend(text);
      if (refused) {
        setDraft(text);
        setNotice(refused);
      }
    } catch {
      setDraft(text);
    } finally {
      setSending(false);
    }
  };

  // Sheets are pinned by insets, never sized by an entrance transform (handoff note).
  const shellClass =
    variant === 'sheet'
      ? 'fixed inset-x-0 bottom-0 top-[32%] z-40 flex flex-col overflow-hidden rounded-t-[18px] border-t border-line bg-page shadow-theme'
      : variant === 'panel'
        ? 'flex h-full w-[330px] max-w-[88vw] flex-none flex-col overflow-hidden border-l border-line bg-page'
        : `flex-none overflow-hidden border-l border-line bg-page transition-[width] duration-300 ${
            overlay ? 'absolute inset-y-0 right-0 z-40 shadow-theme' : ''
          }`;
  return (
    <aside
      className={shellClass}
      style={variant === 'desktop' ? { width: open ? 'min(320px, 88vw)' : overlay ? 0 : 52 } : undefined}
    >
      {open ? (
        <div className={`flex h-full flex-col ${variant === 'desktop' ? 'w-[min(320px,88vw)]' : 'w-full'}`}>
          <div className="flex flex-none items-center justify-between px-4.5 pb-2.5 pt-4">
            <CapsLabel>Table talk</CapsLabel>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setEventsShown((e) => !e)}
                className={`rounded-full border px-2.5 py-1 text-[11px] ${
                  eventsShown
                    ? 'border-gold bg-[rgba(216,178,90,0.14)] text-cream'
                    : 'border-line text-sage hover:border-gold-dark hover:text-gold-pale'
                }`}
              >
                Events
              </button>
              <button
                onClick={onToggle}
                className="rounded-full border border-line px-2.5 py-1 text-[11px] text-sage hover:border-gold-dark hover:text-gold-pale"
              >
                Hide ›
              </button>
            </div>
          </div>
          {/* who has the mic — click for the whole line */}
          {queueBusy && (
            <div className="flex-none px-4.5 pb-2.5">
              <button
                onClick={() => setQueueOpen((o) => !o)}
                className="flex w-full items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-left transition hover:border-gold-dark"
              >
                <span className={`h-2 w-2 flex-none rounded-full ${chatStalled ? 'bg-sage' : 'animate-pulse bg-gold'}`} />
                <span className="min-w-0 truncate text-[12px] text-cream">
                  {chatStalled ? `${queue[0]}'s reply is waiting` : `${queue[0]} is talking…`}
                </span>
                <span className="flex-1" />
                {queue.length > 1 && (
                  <span className="flex-none text-[11px] tabular-nums text-sage">
                    +{queue.length - 1} in line
                  </span>
                )}
                <svg
                  className={`flex-none text-sage transition-transform ${queueOpen ? 'rotate-180' : ''}`}
                  width="12"
                  height="12"
                  viewBox="0 0 14 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                >
                  <path d="M3.5 5.25L7 8.75L10.5 5.25" />
                </svg>
              </button>
              {queueOpen && (
                <ol className="mt-1.5 flex flex-col gap-1.5 rounded-xl border border-line bg-panel px-3 py-2.5">
                  {queue.map((name, i) => (
                    <li key={`${name}-${i}`} className="flex items-center gap-2 text-[12px]">
                      <span className="w-4 flex-none text-right tabular-nums text-sage opacity-60">
                        {i + 1}.
                      </span>
                      <span
                        className="h-1.5 w-1.5 flex-none rounded-full"
                        style={{ background: avatarColor(game, name) }}
                      />
                      <span className={i === 0 ? 'text-cream' : 'text-sage'}>{name}</span>
                      {i === 0 && (
                        <span className="text-[9px] uppercase tracking-[0.2em] text-gold">
                          {chatStalled ? 'waiting' : 'talking'}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4.5 pb-3">
            {feed.map((item) => {
              if (item.kind !== 'message') return <EventItem key={item.id} item={item} />;
              const m = item.message;
              if (FEELING_TYPES.includes(m.messageType)) {
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onFeeling(feelingOf(game, m))}
                    className="row-in border-l-2 border-gold py-0.5 pl-2.5 text-left text-[12px] leading-snug text-gold-pale hover:text-cream"
                  >
                    {typeof m.msg === 'string' ? m.msg : ''}
                  </button>
                );
              }
              const isSystem = m.messageType === 'GAME_STORY';
              const mine = m.authorName === game.humanPlayerName && !isSystem;
              const scene = isSystem && m.handNumber === 0 ? sceneUrlOf(game) : undefined;
              return (
                <ChatBubble
                  key={m.id}
                  author={m.authorName}
                  authorColor={avatarColor(game, m.authorName)}
                  mine={mine}
                  note={parting.has(m) ? 'last words' : undefined}
                  system={isSystem ? 'plain' : undefined}
                >
                  {scene && (
                    // eslint-disable-next-line @next/next/no-img-element -- authed, immutable route; no optimizer
                    <img src={scene} alt="The table tonight" className="r-sm mb-2 block w-full border border-line not-italic" />
                  )}
                  {typeof m.msg === 'string' ? m.msg : JSON.stringify(m.msg)}
                </ChatBubble>
              );
            })}
            {feed.length === 0 && <p className="text-sm text-olive">Quiet table, for now.</p>}
            <div ref={endRef} />
          </div>
          {chatError && (
            <FailureBanner
              lane="chat"
              failure={chatError}
              fallbackMessage={null}
              onRetry={onRetry}
              compact
            />
          )}
          {/* hand the mic: nudge the whole table, or call on one character */}
          <div className="flex flex-none flex-wrap items-center gap-1.5 border-t border-line px-4 pt-2.5">
            {chatStalled || !game.createdBy ? null : spent ? (
              <span className="text-[11px] leading-snug text-sage opacity-70">
                {budget.gameExhausted
                  ? 'The table has talked itself out for this game.'
                  : 'The table has said its piece this hand. Deal on.'}
              </span>
            ) : (
              <>
                <span className="text-[10px] uppercase tracking-[0.14em] text-sage">Nudge</span>
                <button
                  onClick={() => void prod(onNudge)}
                  disabled={prodding || queueBusy}
                  className="rounded-full border border-line px-2.5 py-1 text-[11px] text-sage hover:border-gold-dark hover:text-gold-pale disabled:opacity-40 disabled:hover:border-line disabled:hover:text-sage"
                >
                  Everybody
                </button>
                {speakers.map((b) => (
                  <button
                    key={b.name}
                    onClick={() => void prod(() => onPickSpeaker(b.name))}
                    disabled={prodding || queueBusy}
                    title={queueBusy ? 'The table is talking…' : `Get ${b.name} to say something`}
                    className="flex items-center gap-1.5 rounded-full border border-line px-2 py-1 text-[11px] text-sage hover:border-gold-dark hover:text-gold-pale disabled:opacity-40 disabled:hover:border-line disabled:hover:text-sage"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: avatarColor(game, b.name) }}
                    />
                    {b.name}
                  </button>
                ))}
                {budget.remaining <= (lowGame ? LOW_BUDGET_WARNING.game : LOW_BUDGET_WARNING.hand) && (
                  <span className="text-[10px] uppercase tracking-[0.14em] text-sage opacity-60">
                    {budget.remaining} {budget.remaining === 1 ? 'reply' : 'replies'} left {lowGame ? 'in this game' : 'this hand'}
                  </span>
                )}
              </>
            )}
          </div>
          {heardEnough.length > 0 && (
            <p className="flex-none px-4 pt-2 text-[12px] leading-snug text-sage">
              {heardEnough.join(' and ')} heard you, but words move somebody only once in a hand. Try again in the next.
            </p>
          )}
          {heardClaim && (
            <p className="flex-none px-4 pt-2 text-[12px] leading-snug text-sage">
              They heard you claim a {heardClaim} hand. If your cards are seen, they will know whether it was true.
            </p>
          )}
          {heardEarly.length > 0 && (
            <p className="flex-none px-4 pt-2 text-[12px] leading-snug text-sage">
              {nameList(heardEarly)} liked that. A close friendship takes a few more hands.
            </p>
          )}
          {heardFull.length > 0 && (
            <p className="flex-none px-4 pt-2 text-[12px] leading-snug text-sage">
              {nameList(heardFull)} heard you, but words like that can&apos;t push {heardFull.length > 1 ? 'them any further' : `${heardFull[0]} any further: ${heardFull[0]} is ${styleOf(game, heardFull[0])} and ${feels(relationOf(game, heardFull[0], game.humanPlayerName), 'you')}`}.
            </p>
          )}
          {notice && (
            <p role="alert" className="flex-none px-4 pt-2 text-[11px] leading-snug text-loss">
              {notice}
            </p>
          )}
          <div className="flex flex-none items-center gap-2 px-4 pb-[max(10px,env(safe-area-inset-bottom))] pt-2">
            <input
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setNotice(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && void submit()}
              placeholder={
                chatStalled
                  ? 'Retry the stalled reply first…'
                  : queueBusy
                    ? `${queue[0]} is talking…`
                    : spent
                      ? 'The table is done talking…'
                      : 'Say something…'
              }
              className="min-w-0 flex-1 rounded-full border border-line bg-transparent px-3.5 py-2 text-[13px] text-cream outline-none placeholder:text-sage focus:border-gold disabled:opacity-50"
            />
            <button
              onClick={() => void submit()}
              aria-label="Send"
              disabled={sending || chatStalled || queueBusy || !draft.trim()}
              className="h-[34px] w-[34px] flex-none rounded-full border border-[#3f4a35] bg-[rgba(216,178,90,0.14)] text-sm text-cream hover:border-gold disabled:opacity-50"
            >
              ›
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={onToggle}
          className="flex h-full w-full flex-col items-center gap-3.5 pt-4 text-sage hover:text-gold-pale"
        >
          <span className="text-sm">‹</span>
          <span className="text-[11px] uppercase tracking-[0.2em] [writing-mode:vertical-rl]">
            Table talk
          </span>
          <span className="h-1.5 w-1.5 rounded-full bg-gold" />
        </button>
      )}
    </aside>
  );
}
