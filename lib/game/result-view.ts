/** What a finished hand and a finished game say on the table. Pure. */
import { untilShown } from '@/lib/game/signs';
import { GAME_CONFIG } from '@/config/game';
import type { HandState } from '@/lib/engine/types';
import { blindLevelForHand } from '@/lib/game/flow';
import { bondText } from '@/lib/game/bond';
import { tellText } from '@/lib/game/tell';
import { unseenText, wordText } from '@/lib/game/word';
import type { PlayStyle } from '@/lib/game/play-style';
import { nameList } from '@/lib/game/name-list';
import type { Game, HandRecord } from '@/models/game';

const chips = (n: number) => n.toLocaleString('en-US');

export { nameList };

export interface ResultView {
  /** "Vex wins 3,400" */
  title: string;
  /** What won it: the hand, or that nobody called. */
  line: string;
  /** Who went home with it. */
  out: string[];
  /** Chips that went back, or blinds that go up: what would otherwise surprise. */
  notes: string[];
  /** What a wild mood threw in, and whose doing that was (lib/game/tell.ts). Or what a friend or an enemy did (lib/game/bond.ts), or whom it made scared or reckless. */
  tell?: string;
  /** Whether somebody's word about their cards was good (lib/game/word.ts). */
  word?: string;
}

/** The boards to show one after another when all bets are in and the rest comes at once. Empty when there is nothing to wait for. */
export function runOut(before: number, hand: Pick<HandState, 'board' | 'complete' | 'players'> | null): number[] {
  if (!hand?.complete || hand.players.filter((p) => !p.folded).length < 2 || hand.board.length <= before) return [];
  return [before, 3, 4, 5].filter((n, i) => (i === 0 || n > before) && n <= hand.board.length);
}

/** The last hand is paid out and lies on the table: between two hands, and when the game is over. */
export const isSettled = (game: Pick<Game, 'status'>): boolean => game.status === 'HAND_RESULTS' || game.status === 'GAME_OVER';

/** A settled hand as it looked before the payout, to show while its board still runs out: nobody has won, nobody is out yet. */
export function beforePayout(game: Game): Game {
  if (!isSettled(game) || !game.hand) return game;
  const played = new Set(game.hand.players.map((p) => p.name));
  return { ...game, status: 'BETTING', looks: untilShown(game.looks, game.handNumber), handHistory: game.handHistory.filter((h) => h.handNumber !== game.handNumber), seats: game.seats.map((s) => (played.has(s.name) ? { ...s, status: 'active' as const, eliminatedInHand: undefined } : s)) };
}

/** What a player has left in front of them. During a hand the seat still holds the chips from before it. */
export function chipsOf(game: Game, name: string): number {
  const player = isSettled(game) ? undefined : game.hand?.players.find((p) => p.name === name);
  return player ? player.startingStack - player.totalCommitted : (game.seats.find((s) => s.name === name)?.stack ?? 0);
}

/** The hand that was just settled, or null while one is being played. */
export function resultView(game: Pick<Game, 'handHistory' | 'handNumber' | 'status' | 'humanPlayerName' | 'claims' | 'playStyles' | 'seats'> & { hand?: Game['hand'] }): ResultView | null {
  const record = game.handHistory[game.handHistory.length - 1];
  if (!isSettled(game) || !record || record.handNumber !== game.handNumber) return null;
  const view = recordView(record, game.humanPlayerName, game.status === 'HAND_RESULTS');
  if (!view) return null;
  const word = unseenText(game, record, game.humanPlayerName) ?? view.word;
  const tell = view.tell ?? (word || game.status !== 'HAND_RESULTS' ? undefined : moodNews(game));
  return { ...view, ...(word ? { word } : {}), ...(tell ? { tell } : {}) };
}

/** Somebody whom this hand made scared or reckless, and what that is good for: the next hands are the time to use it. */
function moodNews(game: Pick<Game, 'handNumber' | 'playStyles' | 'seats'>): string | undefined {
  const use: Partial<Record<PlayStyle, string>> = { reckless: 'Wait for a good hand', scared: 'A good time to bluff' };
  for (const { name, status } of game.seats) {
    const state = game.playStyles?.[name];
    // What words did is in the talk already.
    if (status === 'active' && state?.since === game.handNumber && state.talk !== game.handNumber && use[state.style]) return `${name} is ${state.style} now. ${use[state.style]}.`;
  }
}

/** Any settled hand. `more` when another hand follows, which may have higher blinds. */
export function recordView(record: HandRecord, you: string, more = false): ResultView | null {
  const winners = [...record.winners].sort((a, b) => b.amountWon - a.amountWon);
  if (!winners.length) return null;
  const who = (name: string) => (name === you ? 'You' : name);
  const [first, ...rest] = winners;
  const next = blindLevelForHand(record.handNumber + 1);
  const blinds = GAME_CONFIG.blindLevels[next];
  const word = wordText(record, you);
  // One line is enough: a lie or a mood says more than a feeling.
  const tell = tellText(record, you) ?? (word ? null : bondText(record, you));
  const notes = [
    // Said when the pot looked a lot bigger a moment ago. A small bet that everybody folded to surprises nobody.
    ...(record.returned && (record.showdown || record.returned.amount >= first.amountWon) ? [`${record.returned.name === you ? 'Your' : `${record.returned.name}'s`} last ${chips(record.returned.amount)} came back, uncalled`] : []),
    ...(more && next > blindLevelForHand(record.handNumber) ? [`Blinds go up to ${chips(blinds.smallBlind)} / ${chips(blinds.bigBlind)}`] : []),
  ];
  // Equal hands have equal names. Two different ones win when somebody was all in for less than the others.
  const sidePot = new Set(winners.map((w) => w.hand)).size > 1;
  const title = !rest.length
    ? `${who(first.name)} ${first.name === you ? 'win' : 'wins'} ${chips(first.amountWon)}`
    : winners.map((w) => `${who(w.name)} ${chips(w.amountWon)}`).join(' · ');
  return {
    title,
    line: record.showdown ? (!rest.length ? (first.hand ?? '') : sidePot ? 'Main pot and side pot' : 'The pot is shared') : 'Everybody else folded',
    out: record.eliminated.map(who),
    notes,
    ...(tell ? { tell } : {}),
    ...(word ? { word } : {}),
  };
}

/** 1 is the winner. Two who go out in the same hand share the better place. Null while still playing. */
export function finalPlace(game: Pick<Game, 'seats'>, name: string): number | null {
  const seat = game.seats.find((s) => s.name === name);
  const left = game.seats.filter((s) => s.status === 'active');
  if (!seat) return null;
  if (seat.status === 'active') return left.length === 1 ? 1 : null;
  return left.length + game.seats.filter((s) => (s.eliminatedInHand ?? 0) > (seat.eliminatedInHand ?? 0)).length + 1;
}

/** Who won the most in the hand that sent this player home. */
export function sentHomeBy(game: Pick<Game, 'seats' | 'handHistory'>, name: string): string | null {
  const hand = game.seats.find((s) => s.name === name)?.eliminatedInHand;
  const winners = game.handHistory.find((h) => h.handNumber === hand)?.winners ?? [];
  return [...winners].sort((a, b) => b.amountWon - a.amountWon)[0]?.name ?? null;
}

const SUITS: Record<string, string> = { h: '♥', d: '♦', c: '♣', s: '♠' };

/** "Td" as "10♦". */
export const cardText = (card: string): string => `${card[0] === 'T' ? '10' : card[0]}${SUITS[card[1]] ?? card[1]}`;

/** How a player went out, with both hands: "Silas sent you home: Two Pair, 10's & 3's against your Pair, 3's (3♠ K♦)." */
export function lastStand(game: Pick<Game, 'seats' | 'handHistory'>, name: string): string | null {
  const by = sentHomeBy(game, name);
  if (!by) return null;
  const hand = game.seats.find((s) => s.name === name)?.eliminatedInHand;
  const showdown = game.handHistory.find((h) => h.handNumber === hand)?.showdown;
  const [theirs, yours] = [by, name].map((n) => showdown?.find((s) => s.name === n));
  if (!theirs || !yours) return `${by} sent you home.`;
  return `${by} sent you home: ${theirs.hand} against your ${yours.hand} (${yours.cards.map(cardText).join(' ')}).`;
}

/** The hand that won the night: "Your last hand: Two Pair, 9's & 2's (9♠ 2♦)." Null when nobody called. */
export function winningHand(game: Pick<Game, 'handHistory'>, name: string): string | null {
  const shown = game.handHistory.at(-1)?.showdown?.find((s) => s.name === name);
  return shown ? `Your last hand: ${shown.hand} (${shown.cards.map(cardText).join(' ')}).` : null;
}

export const ordinal = (n: number): string => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
