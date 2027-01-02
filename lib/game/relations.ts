/**
 * Relations: what every bot thinks of every other player, the human included (docs/redesign.md).
 * Pure. One step at a time, and the reason is always written in the log. They don't wear off:
 * what happened between two people stays until something else happens.
 */
import type { HandResult, HandState } from '@/lib/engine/types';
import type { Game } from '@/models/game';

export const RELATIONS = ['hates', 'dislikes', 'neutral', 'likes', 'close friend'] as const;
export type Relation = (typeof RELATIONS)[number];

export interface RelationState {
  relation: Relation;
  /** The hand in which it became this. */
  since: number;
  /** Why: a whole sentence the player reads on the seat. */
  reason?: string;
  /** The last hand in which words moved it (lib/game/talk.ts allows one step per hand). */
  talk?: number;
}

export interface RelationChange extends RelationState {
  name: string;
  toward: string;
  text: string;
}

/** A pot lost to somebody is personal from this share of the stack and this many big blinds. */
const PERSONAL = { share: 1 / 3, bigBlinds: 5 };

const PLAY: Record<Relation, (name: string) => string> = {
  hates: (n) =>
    `You hate ${n}. Go after them: enter pots they are in, raise them with hands you would only call with, call them down when you smell a bluff, and don't believe a word they say.`,
  dislikes: (n) => `You dislike ${n}. You would rather take chips from them than from anybody else, and you doubt what they tell you.`,
  neutral: () => '',
  likes: (n) => `You like ${n}. You don't bluff them without need, and you want to believe them.`,
  'close friend': (n) =>
    `${n} is a close friend. Go easy on them: don't bluff them, don't push them off a hand, check a strong hand instead of taking their last chips. You want to take their word for it.`,
};

const FEELS: Record<Relation, (name: string) => string> = {
  hates: (n) => `hates ${n}`,
  dislikes: (n) => `dislikes ${n}`,
  neutral: (n) => `neither likes nor dislikes ${n}`,
  likes: (n) => `likes ${n}`,
  'close friend': (n) => `sees ${n} as a close friend`,
};

/** "hates Paul", to follow the bot's name. */
export const feels = (relation: Relation, toward: string): string => FEELS[relation](toward);

const strength = (relation: Relation): number => Math.abs(RELATIONS.indexOf(relation) - 2);

/** What changed, to follow the bot's name: "now likes Paul", or "no longer hates Paul" on the way back to neutral. */
export const nowFeels = (before: Relation, after: Relation, toward: string): string =>
  strength(after) > strength(before) ? `now ${feels(after, toward)}` : `no longer ${feels(before, toward)}`;

/** What it means for the player, for the seat dialog. */
export const RELATION_MEANS: Record<Relation, string> = {
  hates: 'Comes after you and wants to catch you lying.',
  dislikes: 'Would rather take your chips than anybody else\'s.',
  neutral: '',
  likes: 'Seldom bluffs you and wants to believe you.',
  'close friend': 'Goes easy on you and wants to believe you.',
};

export const relationOf = (game: Pick<Game, 'relations'>, name: string, toward: string): Relation =>
  game.relations?.[name]?.[toward]?.relation ?? 'neutral';

/** By index: 2 is neutral. */
export const stepRelation = (relation: Relation, by: number): Relation =>
  RELATIONS[Math.min(Math.max(RELATIONS.indexOf(relation) + by, 0), RELATIONS.length - 1)];

/** What the bot's turn says about the people still at the table. Empty when all are neutral. */
export function relationInstructions(game: Pick<Game, 'relations' | 'seats'>, name: string): string {
  return game.seats
    .filter((s) => s.name !== name && s.status === 'active')
    .map((s) => PLAY[relationOf(game, name, s.name)](s.name))
    .filter(Boolean)
    .map((line) => `- ${line}`)
    .join('\n');
}

export const RELATION_REASON_MAX_LENGTH = 200;
/** For one character. */
export const STARTING_RELATIONS_MAX = 2;

export interface StartingRelation {
  toward: string;
  relation: string;
  reason: string;
}

/** The relations story generation picked. Names nobody has and made-up relations are left out. */
export function startingRelations(
  characters: { name: string; relations?: StartingRelation[] }[],
  humanName: string,
): Record<string, Record<string, RelationState>> {
  const names = [humanName, ...characters.map((c) => c.name)];
  return Object.fromEntries(
    characters.map((c) => {
      const states: Record<string, RelationState> = {};
      for (const r of c.relations ?? []) {
        const toward = names.find((n) => n.toLowerCase() === r.toward?.trim().toLowerCase());
        const relation = RELATIONS.find((x) => x === r.relation?.trim().toLowerCase());
        if (!toward || toward === c.name || !relation || relation === 'neutral') continue;
        const reason = r.reason?.trim().slice(0, RELATION_REASON_MAX_LENGTH);
        states[toward] = { relation, since: 0, ...(reason ? { reason } : {}) };
      }
      return [c.name, states];
    }),
  );
}

/**
 * What a settled hand does to relations: a painful pot is held against the player who won it, and
 * who sends somebody home makes friends and enemies. At most one step for each pair. Losing chips
 * makes nobody hate: that takes words, or a friend sent home.
 */
export function relationChanges(
  game: Pick<Game, 'relations' | 'seats' | 'handNumber'>,
  hand: Pick<HandState, 'players' | 'bigBlind'>,
  result: Pick<HandResult, 'stackDeltas' | 'winners'>,
): RelationChange[] {
  const winner = [...result.winners].sort((a, b) => b.amountWon - a.amountWon)[0]?.name;
  if (!winner) return [];
  const gone = game.seats.filter((s) => s.eliminatedInHand === game.handNumber).map((s) => s.name);
  const changes: RelationChange[] = [];
  for (const seat of game.seats) {
    if (seat.isHuman || seat.status !== 'active' || seat.name === winner) continue;
    const { name } = seat;
    const now = relationOf(game, name, winner);
    const friend = gone.find((g) => RELATIONS.indexOf(relationOf(game, name, g)) > 2);
    const enemy = gone.find((g) => RELATIONS.indexOf(relationOf(game, name, g)) < 2);
    const lost = -(result.stackDeltas[name] ?? 0);
    const stack = hand.players.find((p) => p.name === name)?.startingStack ?? Infinity;

    let next = now;
    let why = '';
    if (friend) {
      next = stepRelation(now, -1);
      why = `saw ${winner} send ${friend} home`;
    } else if (lost >= stack * PERSONAL.share && lost >= hand.bigBlind * PERSONAL.bigBlinds) {
      next = now === 'dislikes' ? now : stepRelation(now, -1);
      why = `lost ${lost.toLocaleString('en-US')} to ${winner}`;
    } else if (enemy) {
      next = stepRelation(now, 1);
      why = `was glad to see ${winner} send ${enemy} home`;
    }
    if (next === now) continue;
    changes.push({
      name,
      toward: winner,
      relation: next,
      since: game.handNumber,
      reason: `${name} ${why} in hand #${game.handNumber}.`,
      text: `${name} ${why} and ${nowFeels(now, next, winner)}.`,
    });
  }
  return changes;
}
