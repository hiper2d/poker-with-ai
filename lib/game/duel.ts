/**
 * All or nothing: when a person and one character are the last two, the person may offer to settle it with one hand. Both put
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

/** How many times the person's chips a character may have and still risk them. Steady ones want to be behind, or level. */
const RISKS: Record<PlayStyle, number> = { scared: 0, cautious: 1 / 3, steady: 1, bold: 2, reckless: Infinity };

/** At a table for two nobody has to go home first, and one coin flip must not be the whole night. */
const HANDS_BEFORE = 10;

export interface Duel {
  rival: string;
  /** What both put in: all that the one with fewer chips has. */
  stake: number;
  /** What the person has afterwards if they lose. 0 means out. */
  left: number;
  /** What the character has left if the person wins. 0 means the night is won. */
  rivalLeft: number;
  accepts: boolean;
  /** "Mara is steady and ahead of you, so no. Somebody bold would take it." */
  answer: string;
}

type Table = Pick<Game, 'status' | 'handNumber' | 'seats' | 'playStyles'> & { bots: Pick<Game['bots'][number], 'name'>[] };

/** The offer this person could make now, with the answer to it. Null when they and a character aren't the last two, or a hand is being played. */
export function duelOf(game: Table, me: string): Duel | null {
  const left = game.seats.filter((s) => s.status === 'active');
  const mine = left.find((s) => s.name === me);
  const other = left.find((s) => s.name !== me);
  if (game.status !== 'HAND_RESULTS' || left.length !== 2 || !mine || !other || !game.bots.some((b) => b.name === other.name)) return null;
  if (game.seats.length === 2 && game.handNumber < HANDS_BEFORE) return null;
  const rival = other.name;
  const style = styleOf(game, rival);
  const takes = (s: PlayStyle) => other.stack <= mine.stack * RISKS[s];
  const accepts = takes(style);
  const stake = Math.min(mine.stack, other.stack);
  const needs = PLAY_STYLES.find(takes) ?? 'reckless';
  const ahead = other.stack > mine.stack;
  return {
    rival, stake, accepts, left: mine.stack - stake, rivalLeft: other.stack - stake,
    answer: accepts
      ? `${rival} is ${style}${ahead ? '' : other.stack < mine.stack ? ' and behind' : ' and level with you'}, and says yes.`
      : `${rival} is ${style} and ${style === 'bold' ? 'has more than twice your chips' : ahead ? 'ahead of you' : 'not desperate yet'}, and says no. If ${rival} were ${needs}, it would be a yes.`,
  };
}

/** Deal the hand with everything in. Changes the game and returns what the log says. The caller has checked the answer. */
export function dealDuel(game: Game, me: string, { rival, stake }: Pick<Duel, 'rival' | 'stake'>): NewMessage[] {
  const mood = styleOf(game, rival);
  const dealt = dealHand(game);
  const hand = game.hand!;
  hand.blind = { name: rival, style: mood };
  while (!hand.complete) applyAction(hand, { player: hand.toAct!, ...allIn(hand) });
  return [
    ...dealt,
    // An event, not a story line: the characters read events, and have to know that nobody chose these cards.
    fromGm(game, 'GAME_ACTION', `${me} offers all or nothing, and ${rival}, ${mood}, takes it. ${stake.toLocaleString('en-US')} each on one hand, before anybody has seen a card.`),
    ...boardMessage(game, 0),
  ];
}
