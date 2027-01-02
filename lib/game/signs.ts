/**
 * What a character gives away. Each has two small signs: one mostly comes with a good hand, the other with
 * a weak one, and nobody says which is which. A person may watch the character whose bet they face, each once in a street. What a
 * sign meant is known when the cards are seen, so calling teaches something, and a stirred up character is easier to read.
 *
 * Code decides it all, no model is asked and no bot knows of it. Which sign is which (`game.signs`) and what a look hid
 * (`had`) stay on the server until the cards were shown: `seenLooks` is what a view may hold. Pure.
 */
import { Hand } from 'pokersolver';
import type { HandState } from '@/lib/engine/types';
import { styleOf, type PlayStyle } from '@/lib/game/play-style';
import type { Game, HandRecord, Look } from '@/models/game';

/** Now, and afterwards. None of them may sound like good or bad cards: that is for the player to find out. */
export const SIGNS = {
  taps: ['taps the table twice', 'tapped the table twice'],
  again: ['checks the cards again', 'checked the cards again'],
  still: ['goes very still', 'went very still'],
  stacks: ['straightens a stack of chips', 'straightened a stack of chips'],
  eyes: ['looks you in the eye', 'looked you in the eye'],
  away: ['looks past you', 'looked past you'],
  smiles: ['smiles for a moment', 'smiled for a moment'],
  rolls: ['rolls a chip between two fingers', 'rolled a chip between two fingers'],
  breathes: ['breathes out slowly', 'breathed out slowly'],
  leans: ['leans back', 'leaned back'],
  hums: ['hums a few notes', 'hummed a few notes'],
  tilts: ['tilts the head', 'tilted the head'],
} as const satisfies Record<string, readonly [string, string]>;

export type SignId = keyof typeof SIGNS;
export type Had = Look['had'] & string;

/** How often the sign is the true one. Half would say nothing at all. */
export const TRUE_SIGN: Record<PlayStyle, number> = { scared: 0.95, cautious: 0.85, steady: 0.75, bold: 0.85, reckless: 0.95 };

/** In words, for the button and the seat dialog. */
export const EASE: Record<PlayStyle, string> = {
  scared: 'the sign is right 19 times in 20', cautious: 'the sign is right 6 times in 7', steady: 'the sign is right 3 times in 4', bold: 'the sign is right 6 times in 7', reckless: 'the sign is right 19 times in 20',
};

type Table = Pick<Game, 'status' | 'handNumber' | 'hand' | 'looks' | 'playStyles'> & { bots: Pick<Game['bots'][number], 'name'>[] };

/** Whom this person may watch now: the character whose bet on this street they have to answer. Each once in a street: the next card may change what they have. */
export function canWatch(game: Table, me: string): string | null {
  const { hand } = game;
  if (game.status !== 'BETTING' || !hand || hand.complete || hand.toAct !== me) return null;
  const bet = hand.actionLog.findLast((a) => a.street === hand.street && (a.type === 'bet' || a.type === 'raise'));
  if (!bet || !game.bots.some((b) => b.name === bet.player)) return null;
  return game.looks?.some((l) => l.by === me && l.bot === bet.player && l.hand === game.handNumber && l.street === hand.street && !l.before) ? null : bet.player;
}

const RANKS = '23456789TJQKA';
const rank = (card: string): number => RANKS.indexOf(card[0]);
/** As pokersolver ranks them: 3 is two pair, 4 is three of a kind. */
const TWO_PAIR = 3;

/**
 * Would a sensible player bet these cards for what they are? The line is the top pair, because that is what somebody who faces a
 * bet wants to know. Real bluffs alone would be too rare to learn anything from. What lies on the board is nobody's own.
 */
export function isGood(cards: string[], board: string[]): boolean {
  const [a, b] = cards.map(rank);
  const ten = RANKS.indexOf('T');
  if (!board.length) return a === b || (a >= ten && b >= ten) || Math.max(a, b) === RANKS.length - 1;
  const mine = Hand.solve([...cards, ...board]).rank;
  if (mine <= Hand.solve([...board]).rank) return false;
  const ranks = board.map(rank);
  const paired = a === b ? [a] : [a, b].filter((r) => ranks.includes(r));
  return mine > TWO_PAIR || (a !== b && paired.length === 2) || paired.some((r) => r >= Math.max(...ranks));
}

/** Two signs for everybody who has none yet, no two characters with the same one. */
function dealSigns(game: Pick<Game, 'signs'> & Pick<Table, 'bots'>, random: () => number): NonNullable<Game['signs']> {
  const signs = { ...game.signs };
  const taken = new Set(Object.values(signs).flatMap((s) => [s.weak, s.good]));
  const free = (Object.keys(SIGNS) as SignId[]).filter((id) => !taken.has(id));
  const draw = () => free.splice(Math.floor(random() * free.length), 1)[0];
  for (const { name } of game.bots) signs[name] ??= { weak: draw(), good: draw() };
  return signs;
}

/** For a new table: what somebody has whispered to the host about one of the characters, so that the first look can already pay. */
export function firstTip(bots: Pick<Game['bots'][number], 'name'>[], me: string, random: () => number = Math.random): { signs: NonNullable<Game['signs']>; looks: Look[] } {
  const signs = dealSigns({ bots }, random);
  const bot = bots[Math.floor(random() * bots.length)].name;
  return { signs, looks: [{ hand: 0, by: me, bot, sign: signs[bot].weak, had: 'weak', before: true, tip: true }] };
}

/** One look: what the stored game gets. Null when there is nobody to watch. */
export function watch(
  game: Table & Pick<Game, 'signs'>, me: string, random: () => number = Math.random,
): { signs: NonNullable<Game['signs']>; looks: Look[] } | null {
  const bot = canWatch(game, me);
  const hand = game.hand as HandState;
  const cards = bot && hand.players.find((p) => p.name === bot)?.holeCards;
  if (!bot || !cards) return null;
  const signs = dealSigns(game, random);
  const had: Had = isGood(cards, hand.board) ? 'good' : 'weak';
  const honest = random() < TRUE_SIGN[styleOf(game, bot)];
  const sign = signs[bot][honest ? had : had === 'good' ? 'weak' : 'good'];
  return { signs, looks: [...(game.looks ?? []), { hand: game.handNumber, street: hand.street, by: me, bot, sign, had }] };
}

const wasShown = (records: HandRecord[], look: Look): boolean =>
  !!look.before || records.some((r) => r.handNumber === look.hand && (r.shown?.name === look.bot || !!r.showdown?.some((s) => s.name === look.bot)));

/** The looks one person may know of: their own, and what was behind them only once everybody has seen the cards. */
export const seenLooks = (game: Pick<Game, 'looks' | 'handHistory'>, me: string): Look[] | undefined =>
  game.looks?.filter((l) => l.by === me).map(({ had, ...look }) => (wasShown(game.handHistory, look) ? { ...look, had } : look));

/** For a rematch: what somebody has found out stays true. The rest of the old looks would only be in the way. */
export const learnedLooks = (game: Pick<Game, 'looks' | 'handHistory'>, me: string): Look[] =>
  (seenLooks(game, me) ?? []).filter((l) => l.had).map((l) => ({ ...l, before: true }));

export interface SignCount { sign: SignId; weak: number; good: number; unknown: number; /** What they were told, and have not seen for themselves. */ tip?: true }

/** What a person has found out about one character, from their view. */
export function signCounts(looks: Look[] | undefined, bot: string): SignCount[] {
  const counts = new Map<SignId, SignCount>();
  for (const l of looks ?? []) {
    if (l.bot !== bot) continue;
    const c = counts.get(l.sign) ?? { sign: l.sign, weak: 0, good: 0, unknown: 0 };
    if (l.tip) c.tip = true;
    else c[l.had ?? 'unknown']++;
    counts.set(l.sign, c);
  }
  return [...counts.values()];
}

export const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** "a weak hand twice, a good one once" */
export const countText = ({ weak, good, tip }: Pick<SignCount, 'weak' | 'good' | 'tip'>): string =>
  [tip && 'you heard it means a weak hand', [weak && `a weak hand ${times(weak)}`, good && `a good ${weak ? 'one' : 'hand'} ${times(good)}`].filter(Boolean).join(', ')].filter(Boolean).join(', and saw ');

/** What a sign seems to mean so far. What was seen counts more than what was said. Null when it is even. */
const leaning = ({ weak, good, tip }: SignCount): Had | null => (weak === good ? (tip && !weak ? 'weak' : null) : weak > good ? 'weak' : 'good');

/** When both signs of a character seem to mean the same, one of them has lied, and that needs saying. */
export const bothAlike = (counts: SignCount[]): boolean => counts.length === 2 && !!leaning(counts[0]) && leaning(counts[0]) === leaning(counts[1]);

/** What counts as a good hand. Before the flop there is no pair to have on the board. */
export const GOOD_MEANS = 'top pair or better, before the flop a pair, an ace or two cards from ten up';

const WHEN: Record<string, string> = { preflop: ' before the flop', flop: ' on the flop', turn: ' on the turn', river: ' on the river' };

/** Where the line between good and weak was. "Weak" alone made a stranger call with much less. */
const whatItIs = (had: Had, street?: string): string =>
  street === 'preflop' ? (had === 'good' ? 'a pair, an ace or two high cards' : 'no pair, no ace, no two high cards') : had === 'good' ? 'top pair or better' : 'less than top pair';

/** The line beside the buttons after a look: the sign and what it meant before, and at the end what it meant now. */
export function lookLine(game: Pick<Game, 'looks' | 'handNumber' | 'status' | 'hand'>, me: string): { what: string; means: string; /** From an earlier street: a card has come since. */ old?: true } | null {
  const now = (game.looks ?? []).filter((l) => l.by === me && l.hand === game.handNumber && !l.before);
  const folded = (l: Look) => !!game.hand?.players.find((p) => p.name === l.bot)?.folded;
  // What was learned comes first. Whoever has folded is no longer anybody's question.
  const look = now.findLast((l) => l.had) ?? now.findLast((l) => !folded(l));
  if (!look) {
    const tip = game.handNumber <= 1 && game.status === 'BETTING' && !now.length && game.looks?.find((l) => l.tip);
    return tip ? { what: `You have heard: when ${tip.bot} ${SIGNS[tip.sign][0]},`, means: 'it is mostly a weak hand' } : null;
  }
  const [does, did] = SIGNS[look.sign];
  const then = did + (WHEN[look.street ?? ''] ?? '');
  if (look.had) return { what: `${look.bot} ${then}`, means: `and had ${whatItIs(look.had, look.street)} then` };
  if (game.status !== 'BETTING' && game.status !== 'SHOWDOWN') return { what: `${look.bot} ${then}`, means: 'You never saw the cards' };
  const counts = signCounts(game.looks, look.bot);
  const count = counts.find((c) => c.sign === look.sign)!;
  const lean = leaning(count);
  const seen = count.weak + count.good;
  // An old sign is told as one: the cards on the table have changed since.
  if (game.hand && look.street && look.street !== game.hand.street) {
    return { what: `${look.bot} ${then}`, means: lean ? `Mostly ${lean}, but a new card has come` : 'A new card has come since', old: true };
  }
  const what = `${look.bot} ${does}`;
  if (lean) return { what, means: seen ? `So far ${whatItIs(lean, look.street)}, ${seen === 1 ? 'seen once' : `${count[lean]} of ${seen} times`}` : `You heard it means ${whatItIs(lean, look.street)}` };
  if (seen) return { what, means: 'So far weak and good hands equally often' };
  const other = counts.find((c) => c.sign !== look.sign && (c.weak || c.good || c.tip));
  const meant = other && leaning(other);
  // Seen in other hands, but the cards never were.
  const times = new Set(game.looks?.filter((l) => l.by === me && l.bot === look.bot && l.sign === look.sign).map((l) => l.hand)).size;
  const known = times > 1 ? `Seen in ${times} hands, but never the cards` : 'New to you';
  return { what, means: meant ? `${known}. The other sign seems to mean a ${meant} hand` : other ? `${known}, and the other sign has meant both` : 'See the cards to learn what it means' };
}

/** The looks that are over: a hand that is still being played has not kept its cards to itself yet. */
export const pastLooks = (game: Pick<Game, 'looks' | 'handNumber' | 'status'>): Look[] =>
  (game.looks ?? []).filter((l) => l.had || l.hand !== game.handNumber || game.status !== 'BETTING');

/** For the end of a night: the sign this person knows best, seen at least twice and nearly always with the same kind of hand. */
export function bestRead(looks: Look[] | undefined, bots: string[]): { bot: string; sign: SignId; meant: 'weak' | 'good'; times: number } | null {
  const reads = bots.flatMap((bot) => signCounts(looks, bot).flatMap(({ sign, weak, good }) => {
    const [most, least] = [Math.max(weak, good), Math.min(weak, good)];
    return most >= 2 && most >= 3 * least ? [{ bot, sign, meant: weak > good ? 'weak' as const : 'good' as const, times: most }] : [];
  }));
  // A sign of weakness is worth more than one of strength.
  return reads.sort((a, b) => Number(b.meant === 'weak') - Number(a.meant === 'weak') || b.times - a.times)[0] ?? null;
}

/** While the rest of the board still runs out on the page, a look keeps its secret. */
export const untilShown = (looks: Look[] | undefined, hand: number): Look[] | undefined =>
  looks?.map((l) => (l.hand === hand && !l.before ? { ...l, had: undefined } : l));
