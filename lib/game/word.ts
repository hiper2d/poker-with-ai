/**
 * What a person's word is worth. Somebody says "I have aces". The judge of table talk only hears that they claim a strong
 * hand (lib/game/talk.ts). When the cards are seen, at a showdown or because they were shown, code decides whether it was
 * true, the table says so once, and from then on every character knows how often this person's word was good. So honest
 * talk earns the right to one big lie. Cards nobody saw prove nothing. Pure.
 */
import type { Card, HandState } from '@/lib/engine/types';
import { isGood } from '@/lib/game/signs';
import { nameList } from '@/lib/game/name-list';
import type { Claim, Game, HandRecord } from '@/models/game';

export type Kept = NonNullable<HandRecord['words']>[number];

/** A longer line is not quoted on the table. */
const QUOTE_MAX = 28;

const NAMED: Record<string, string> = {
  aces: 'A', kings: 'K', queens: 'Q', jacks: 'J', tens: 'T', nines: '9', eights: '8', sevens: '7', sixes: '6', fives: '5', fours: '4', threes: '3', deuces: '2', twos: '2',
};
const RANK_WORDS = Object.keys(NAMED).join('|');
/** Only what is plainly about their own cards: "I crack your aces" names nothing of theirs. */
const OWN = new RegExp(`(?:^|\\b(?:i have|i've got|i got|i hold|i'm holding|holding|pocket|my)\\s+)(?:a pair of |two |pocket |the )?(${RANK_WORDS})\\b`, 'i');
const NOT = /\b(no|not|don't|never|without|if|wish)\b/i;

/** The rank somebody says they hold a pair of, when they say it in plain English. Otherwise only strong or weak counts. */
export function namedRank(words: string): string | null {
  const name = NOT.test(words) ? undefined : words.trim().match(OWN)?.[1];
  return name ? NAMED[name.toLowerCase()] : null;
}

/** May this person's words about their cards count now? Only while they hold cards that somebody can still act on. */
export const holdsCards = (game: Pick<Game, 'status' | 'hand' | 'seats'>, name: string): boolean =>
  game.status === 'BETTING' && !!game.hand && !game.hand.complete && !!game.seats.find((s) => s.name === name && s.isHuman) &&
  !!game.hand.players.find((p) => p.name === name && !p.folded);

/**
 * The claims after one more. Words can be taken back until somebody has made a move on them: after that a lie stays a lie, also
 * when the truth follows. The ones from earlier hands are settled or never will be.
 */
export const withClaim = (game: Pick<Game, 'claims'>, claim: Claim): Claim[] =>
  [...(game.claims ?? []).filter((c) => c.hand === claim.hand && (c.by !== claim.by || c.moves < claim.moves)), claim];

/** What this person claims in this hand: their last word. */
export const claimOf = (game: Pick<Game, 'claims' | 'handNumber'>, name: string): Claim | undefined =>
  game.claims?.findLast((c) => c.by === name && c.hand === game.handNumber);

/**
 * True or a lie? Cards change their worth with the board, so it has to be wrong both when it was said and at the end: nobody
 * is a liar because the river went against them, or for them.
 */
export function isTrue(claim: Claim, cards: string[], board: string[]): boolean {
  const named = claim.says === 'strong' ? namedRank(claim.words) : null;
  if (named) return [...cards, ...board].filter((c) => c[0] === named).length >= 2 && cards.some((c) => c[0] === named);
  const good = [board.slice(0, claim.board), board].map((b) => isGood(cards, b));
  return good.includes(claim.says === 'strong');
}

/** The record with what the seen cards say about the claims of its hand. The same record when they say nothing. */
export function proven(record: HandRecord, claims: Claim[] | undefined, board: Card[] | string[]): HandRecord {
  const seen = [...(record.showdown ?? []), ...(record.shown ? [record.shown] : [])];
  const words = seen.flatMap(({ name, cards }): Kept[] => {
    const said = (claims ?? []).filter((c) => c.hand === record.handNumber && c.by === name);
    // One verdict a hand: the first lie, or the last true word.
    const claim = said.find((c) => !isTrue(c, cards, board)) ?? said.at(-1);
    return claim ? [{ name, says: claim.says, words: claim.words, kept: isTrue(claim, cards, board) }] : [];
  });
  return words.length ? { ...record, words } : record;
}

/** The newest hand with what its cards prove, and the line for the log. Null when they prove nothing new. */
export function proofOf(game: Pick<Game, 'handHistory'> & { hand: Game['hand'] }, claims: Claim[] | undefined): { record: HandRecord; text: string } | null {
  const last = game.handHistory.at(-1);
  if (!last || last.words) return null;
  const record = proven(last, claims, game.hand?.board ?? last.board);
  const text = wordText(record, '');
  return text ? { record, text } : null;
}

const held = (record: HandRecord, name: string): string => {
  const hand = (record.showdown?.find((s) => s.name === name) ?? record.shown)?.hand;
  const pair = hand?.match(/^Pair, (\S+)/)?.[1];
  if (!hand || hand === 'A bluff') return 'nothing';
  if (pair) return `a pair of ${pair}`;
  // "Two Pair. A lie" looks like a mistake when nothing says that everybody had most of it.
  const shared = /^(Two Pair|Three|Straight|Flush|Full|Four)/.test(hand) && goodAtEnd(record, name) === false;
  return hand.replace(/ \(.*/, '') + (shared ? ', most of it on the board' : '');
};

/** Were the seen cards good by the line of the signs when all was over? Undefined when nobody saw them. */
const goodAtEnd = (record: HandRecord, name: string): boolean | undefined => {
  const cards = (record.showdown?.find((s) => s.name === name) ?? (record.shown?.name === name ? record.shown : undefined))?.cards;
  return cards?.length ? isGood(cards, record.board) : undefined;
};

const quoted = ({ words, says }: Pick<Kept, 'words' | 'says'>): string => {
  const line = words.replace(/\s+/g, ' ').replace(/["\u201c\u201d]/g, '').replace(/[.!\s]+$/, '').trim();
  return line && line.length <= QUOTE_MAX ? `said "${line}"` : `claimed a ${says} hand`;
};

/** What the table says about a person's word, lies first: 'You said "Aces" and had a pair of 6's. A lie, and they all saw it.' */
export function wordText(record: HandRecord, you: string): string | null {
  const word = [...(record.words ?? [])].sort((a, b) => Number(a.kept) - Number(b.kept) || Number(b.name === you) - Number(a.name === you))[0];
  if (!word) return null;
  const who = word.name === you ? 'You' : word.name;
  return word.kept
    ? `${who} ${quoted(word)}, and it was true${goodAtEnd(record, word.name) === (word.says === 'weak') ? ' then' : ''}.`
    : `${who} ${quoted(word)} and had ${held(record, word.name)}. A lie, and they all saw it.`;
}

/** A claim that won without being seen stays the speaker's secret. Said on their own page only, where their claims are. */
export const unseenText = (game: Pick<Game, 'claims' | 'handNumber'> & { hand?: Game['hand'] }, record: HandRecord, you: string): string | null => {
  const { hand } = game;
  const claim = claimOf(game, you);
  if (!claim || record.showdown || record.shown || record.winners[0]?.name !== you) return null;
  const folded = hand?.actionLog.slice(claim.moves).filter((a) => a.type === 'fold' && a.player !== you).map((a) => a.player) ?? [];
  // Who folded, and nothing about why: the bet may have done it.
  return `You claimed a ${claim.says} hand${folded.length ? `, and ${nameList(folded)} folded. Nobody knows` : '. Nobody knows'} whether it was true.`;
};

export interface Worth { kept: number; lied: number }

/** How often this person's word was seen to be true, and how often not. */
export function wordOf(game: Pick<Game, 'handHistory' | 'wordBefore'>, name: string): Worth {
  const words = game.handHistory.flatMap((h) => h.words ?? []).filter((w) => w.name === name);
  const kept = words.filter((w) => w.kept).length;
  const before = game.wordBefore?.[name];
  return { kept: kept + (before?.kept ?? 0), lied: words.length - kept + (before?.lied ?? 0) };
}

export type Trust = 'unknown' | 'good' | 'mixed' | 'bad';
/** One true word is not enough for trust, and a liar can earn it back. */
export const trustOf = ({ kept, lied }: Worth): Trust => (!kept && !lied ? 'unknown' : kept >= Math.max(2, 4 * lied) ? 'good' : lied >= kept ? 'bad' : 'mixed');

const count = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const tally = ({ kept, lied }: Worth) => [kept && `true ${count(kept)}`, lied && `a lie ${count(lied)}`].filter(Boolean).join(' and ');

/** For the player's own dialog. */
export const TRUST_MEANS: Record<Trust, string> = {
  unknown: 'Nobody knows yet whether you tell the truth about your cards. When you say something about them and they are seen, everybody will.',
  good: 'Most of them believe what you say about your cards. One lie would work well now, and cost you this.',
  mixed: 'They listen, and wonder. A few more true words, and they will believe you.',
  bad: 'Hardly anybody believes what you say about your cards. So the truth may pass for a lie.',
};
export const worthText = (worth: Worth): string => (trustOf(worth) === 'unknown' ? 'not tested yet' : tally(worth));

const ADVICE: Record<Trust, string> = {
  unknown: 'Nobody has seen yet whether their word is good.',
  good: 'You can mostly believe them.',
  mixed: 'You can believe them now and then.',
  bad: 'You have no reason to believe them.',
};

/** For a bot's turn: what people claim in this hand, and what their word was worth so far. Empty when there is nothing to say. */
export function wordInstructions(game: Pick<Game, 'handHistory' | 'wordBefore' | 'claims' | 'handNumber' | 'seats' | 'hand'>, bot: string): string {
  return game.seats
    .filter((s) => s.isHuman && s.name !== bot && s.status === 'active')
    .flatMap(({ name }) => {
      const worth = wordOf(game, name);
      const live = !game.hand?.complete && !!game.hand?.players.some((p) => p.name === name && !p.folded);
      const claim = live ? claimOf(game, name) : undefined;
      if (!claim && trustOf(worth) === 'unknown') return [];
      const so = trustOf(worth) === 'unknown' ? '' : ` What they said about their cards was ${tally(worth)}.`;
      return [`- ${name}:${claim ? ` claims a ${claim.says} hand now.` : ''}${so} ${ADVICE[trustOf(worth)]}`];
    })
    .join('\n');
}

/** What somebody else may know of the claims: nothing. How the judge understood them is between it and the speaker. */
export const ownClaims = (claims: Claim[] | undefined, me: string | undefined): Claim[] | undefined => claims?.filter((c) => c.by === me);

/** For the end of a night: the lie that won this player the most, and that they then showed. */
export function bestLie(hands: HandRecord[], you: string): { said: string; won: number } | null {
  const lies = hands.flatMap((h) => {
    const lie = h.words?.find((w) => w.name === you && !w.kept);
    const won = h.winners.find((w) => w.name === you)?.amountWon ?? 0;
    return lie && won ? [{ said: `You ${quoted(lie)} and had ${held(h, you)}`, won }] : [];
  });
  return lies.sort((a, b) => b.won - a.won)[0] ?? null;
}

/** Would turning these cards over prove this player a liar? For the button that shows them. */
export const wouldExpose = (game: Pick<Game, 'claims' | 'handNumber'>, hand: Pick<HandState, 'board'>, name: string, cards: string[]): boolean => {
  return !!game.claims?.some((c) => c.by === name && c.hand === game.handNumber && !isTrue(c, cards, hand.board));
};
