/**
 * Double or nothing: when a person and one character are the last two, the person may offer to settle it with one hand. Both put
 * everything in before the cards are dealt, so the chances are even and nobody gains by asking. What it is good for: the last two
 * can be the longest part of a night, and whether the character says yes depends on its mood, which words can change. Code
 * decides, no model is asked, and the player sees the answer before they press. Pure.
 */
import type { NewMessage } from '@/lib/actions/messages';
import { applyAction } from '@/lib/engine/betting';
import { boardMessage, dealHand, fromGm } from '@/lib/game/hand-step';
import { PLAY_STYLES, styleOf, type PlayStyle } from '@/lib/game/play-style';
import { allIn } from '@/lib/game/quick-move';
import type { Game } from '@/models/game';

/**
 * How far apart the stacks have to be for a yes. Far ahead a character can spare the few chips it is about, far behind it has
 * nothing to lose, and in between it risks a real chance. 2 means: at most half as many as the person, or at least twice as
 * many. A bold one also says yes whenever it isn't ahead.
 */
const APART: Record<PlayStyle, number> = { scared: Infinity, cautious: 10, steady: 4, bold: 2, reckless: 1 };

const says = (style: PlayStyle, mine: number, theirs: number): boolean =>
  (style === 'bold' && theirs <= mine) || Math.max(mine, theirs) >= Math.min(mine, theirs) * APART[style];

/** At a table for two nobody has to go home first, and one coin flip must not be the whole night. */
const HANDS_BEFORE = 10;

/** So many ordinary hands come after one, or three coin flips in a row are all there is of the last two. */
const HANDS_BETWEEN = 3;

export interface Duel {
  rival: string;
  /** What both put in: all that the one with fewer chips has. */
  stake: number;
  /** What the person has afterwards if they lose. 0 means out. */
  left: number;
  /** What the character has left if the person wins. 0 means the night is won. */
  rivalLeft: number;
  accepts: boolean;
  /** "Mara is steady and says no: 5,000 is too much to risk while ahead. If Mara were bold, it would be a yes." */
  answer: string;
  /** What could turn a no into a yes. */
  hint: string;
  /** "Mara wants double or nothing." Only from a hot character, and only after the hand that made it so: asked after every hand it would nag. */
  call?: string;
}

type Table = Pick<Game, 'status' | 'handHistory' | 'handNumber' | 'seats' | 'playStyles'> & { bots: Pick<Game['bots'][number], 'name'>[] };

/** The offer this person could make now, with the answer to it. Null when they and a character aren't the last two, or a hand is being played. */
export function duelOf(game: Table, me: string): Duel | null {
  const left = game.seats.filter((s) => s.status === 'active');
  const mine = left.find((s) => s.name === me);
  const other = left.find((s) => s.name !== me);
  if (game.status !== 'HAND_RESULTS' || left.length !== 2 || !mine || !other || !game.bots.some((b) => b.name === other.name)) return null;
  if (game.seats.length === 2 && game.handNumber < HANDS_BEFORE) return null;
  const rival = other.name;
  const style = styleOf(game, rival);
  const last = game.handHistory.findLast((h) => h.duel)?.handNumber;
  const wait = last === undefined ? 0 : Math.max(0, last + HANDS_BETWEEN - game.handNumber);
  const accepts = !wait && says(style, mine.stack, other.stack);
  const stake = Math.min(mine.stack, other.stack);
  const needs = PLAY_STYLES.find((s) => says(s, mine.stack, other.stack)) ?? 'reckless';
  const ahead = other.stack > mine.stack;
  const where = ahead ? (other.stack >= 2 * mine.stack ? `can spare ${stake.toLocaleString('en-US')}` : 'is ahead of you') : other.stack < mine.stack ? 'is behind' : 'is level with you';
  const news = game.playStyles?.[rival]?.since === game.handNumber || game.seats.some((s) => s.eliminatedInHand === game.handNumber);
  return {
    ...(accepts && news && (style === 'bold' || style === 'reckless') ? { call: `${rival} is ${style} and wants double or nothing.` } : {}),
    rival, stake, accepts, left: mine.stack - stake, rivalLeft: other.stack - stake,
    answer: wait ? `${rival} has just done that, and wants to play some poker first. Ask again ${wait === 1 ? 'after the next hand' : `in ${wait} hands`}.` : accepts
      ? `${rival} is ${style}, ${where}, and says yes.`
      : `${rival} is ${style} and says no: ${ahead ? `${stake.toLocaleString('en-US')} is too much to risk while ahead` : 'there is still too much to lose'}. If ${rival} were ${needs}, it would be a yes.`,
    // Praise never makes anybody reckless (lib/game/talk.ts).
    hint: accepts || wait ? '' : needs === 'reckless' ? `Praise won't get ${rival} that far. An insult might.` : 'What you say at the table can change a mood. So can the next pots.',
  };
}

/** Deal the hand with everything in. Changes the game and returns what the log says. The caller has checked the answer. */
export function dealDuel(game: Game, me: string, { rival, stake }: Pick<Duel, 'rival' | 'stake'>): NewMessage[] {
  const mood = styleOf(game, rival);
  const dealt = dealHand(game);
  const hand = game.hand!;
  hand.blind = { name: rival, style: mood };
  while (!hand.complete) {
    const move = allIn(hand);
    // Whoever has more puts in no more than the other can: otherwise the pot says 30,000 while 7,900 each are played for.
    applyAction(hand, { player: hand.toAct!, ...move, ...(move.amount ? { amount: Math.min(move.amount, stake) } : {}) });
  }
  return [
    ...dealt,
    // An event, not a story line: the characters read events, and have to know that nobody chose these cards.
    fromGm(game, 'GAME_ACTION', `${me} offers double or nothing, and ${rival}, ${mood}, takes it. ${stake.toLocaleString('en-US')} each on one hand, before anybody has seen a card.`),
    ...boardMessage(game, 0),
  ];
}
