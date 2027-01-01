/**
 * What is left of all the nights: how many, how they ended, and the name a player has made for themselves.
 * Tables are deleted after a while, so this is kept with the account (`record` in poker_users). Pure.
 *
 * A night counts as soon as the player's own part is over, won or sent home. Nobody has to watch the rest for it,
 * and a table that is simply left doesn't count.
 */
import { daresOf } from '@/lib/game/dares';
import { viewGame } from '@/lib/game/players';
import { finalPlace, sentHomeBy } from '@/lib/game/result-view';
import type { Game, GameMessage } from '@/models/game';

export interface BestPot {
  won: number;
  /** What won it. Missing when nobody called. */
  hand?: string;
}

export interface NightEntry {
  /** The table's id, which also keeps a night from counting twice. */
  id: string;
  theme: string;
  night?: number;
  place: number;
  seats: number;
  sentHome: string[];
  dares: number;
  /** Bluffs the player won with and then showed. Missing before 2027. */
  bluffs?: number;
  /** The biggest pot of the night that was theirs. Missing when they won none. */
  best?: BestPot;
  at: number;
}

export interface PlayerRecord {
  nights: number;
  won: number;
  sentHome: number;
  dares: number;
  bluffs?: number;
  /** The biggest pot of all nights, and the table it was won at. */
  best?: BestPot & { theme: string };
  /** The newest first. */
  recent: NightEntry[];
}

const RECENT_MAX = 10;

/** What people call somebody, by the dares they have done. Dares and not wins: they are about the people at the table. */
const NAMES = [
  { from: 0, name: 'a stranger' },
  { from: 2, name: 'a familiar face' },
  { from: 6, name: 'a regular' },
  { from: 15, name: 'trouble' },
  { from: 30, name: 'a legend' },
] as const;

export const nameFor = (dares: number): string => NAMES.findLast((n) => dares >= n.from)!.name;

/** The next name, and how many dares are missing. Null at the top. */
export function nextName(dares: number): { name: string; missing: number } | null {
  const next = NAMES.find((n) => n.from > dares);
  return next ? { name: next.name, missing: next.from - dares } : null;
}

/** This player's night, or null while they still play or have no seat. */
export function nightEntry(game: Game, messages: GameMessage[], email: string, now: number): NightEntry | null {
  // Their own view has their own name and dares, also for a guest.
  const mine = viewGame(game, email);
  const you = mine.humanPlayerName;
  const place = you ? finalPlace(mine, you) : null;
  if (!place) return null;
  const pots = game.handHistory.flatMap((h) => h.winners.filter((w) => w.name === you).map((w) => ({ won: w.amountWon, ...(h.showdown && w.hand ? { hand: w.hand } : {}) })));
  const best = pots.sort((a, b) => b.won - a.won)[0];
  return {
    id: game.id,
    theme: game.theme,
    ...(game.night ? { night: game.night } : {}),
    place,
    seats: game.seats.length,
    sentHome: game.seats.filter((s) => s.name !== you && s.status === 'eliminated' && sentHomeBy(game, s.name) === you).map((s) => s.name),
    dares: daresOf(mine, messages).filter((d) => d.state === 'done').length,
    bluffs: game.handHistory.filter((h) => h.shown?.name === you && h.shown.bluff).length,
    ...(best ? { best } : {}),
    at: now,
  };
}

/** The record with one more night. The same record when it has that night already. */
export function withNight(record: PlayerRecord | undefined, entry: NightEntry): PlayerRecord {
  const old = record ?? { nights: 0, won: 0, sentHome: 0, dares: 0, recent: [] };
  if (old.recent.some((n) => n.id === entry.id)) return old;
  const best = entry.best && entry.best.won > (old.best?.won ?? 0) ? { ...entry.best, theme: entry.theme } : old.best;
  return {
    nights: old.nights + 1,
    won: old.won + (entry.place === 1 ? 1 : 0),
    sentHome: old.sentHome + entry.sentHome.length,
    dares: old.dares + entry.dares,
    bluffs: (old.bluffs ?? 0) + (entry.bluffs ?? 0),
    ...(best ? { best } : {}),
    recent: [entry, ...old.recent].slice(0, RECENT_MAX),
  };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "5 nights, 2 won, 6 rivals sent home, 9 dares". What has not happened yet is left out. */
export const recordLine = (r: PlayerRecord): string =>
  [count(r.nights, 'night', 'nights'), r.won && `${r.won} won`, r.sentHome && `${count(r.sentHome, 'rival', 'rivals')} sent home`, r.dares && count(r.dares, 'dare', 'dares'), r.bluffs && `${count(r.bluffs, 'bluff', 'bluffs')} shown`].filter(Boolean).join(', ');

/** The name this night has earned, when it is a new one. */
export function newName(record: PlayerRecord, gameId: string): string | null {
  const tonight = record.recent.find((n) => n.id === gameId);
  if (!tonight || record.recent[0] !== tonight) return null;
  const now = nameFor(record.dares);
  return now === nameFor(record.dares - tonight.dares) ? null : now;
}

/** For the opening of a new table, where everybody reads it. Undefined for a stranger. */
export const heardOf = (record: PlayerRecord | undefined, name: string): string | undefined =>
  record && nameFor(record.dares) !== NAMES[0].name ? `Word gets around: people call ${name} ${nameFor(record.dares)}.` : undefined;

/**
 * What the characters of a new table have heard about the host. It is part of their system prompt, so it is
 * fixed when the table opens. Only numbers: the themes of other nights are typed by players and were screened for those tables.
 */
export function reputationOf(record: PlayerRecord | undefined, name: string): string | undefined {
  if (!record?.nights) return undefined;
  const last = record.recent[0];
  return [
    `${name} has played ${count(record.nights, 'night', 'nights')} at tables like this one and won ${record.won || 'none'}.`,
    record.sentHome ? `${name} has sent ${count(record.sentHome, 'player', 'players')} home.` : '',
    last && last.place > 1 && last.place === last.seats && last.seats > 2 ? `Last time ${name} was the first to go.` : last?.place === 1 ? `${name} won the last one.` : '',
    record.bluffs ? `${name} has shown off ${count(record.bluffs, 'bluff', 'bluffs')} that somebody folded to.` : '',
    `People call ${name} ${nameFor(record.dares)}.`,
  ].filter(Boolean).join(' ');
}
