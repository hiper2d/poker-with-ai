/**
 * "Skip to the end": the rest of a night, played at once and without a single model call, for a person who
 * has gone out and wants to know how it ended. Same deck, same rules, same payouts as every other hand; only
 * the moves come from lib/game/quick-move.ts. Pure: it changes the copy of the game it is given.
 */
import { applyAction, legalActions } from '@/lib/engine/betting';
import type { NewMessage } from '@/lib/actions/messages';
import type { FeelingChanges } from '@/lib/game/feelings';
import { dealHand, fromGm, payOut, wentOut } from '@/lib/game/hand-step';
import { quickMove } from '@/lib/game/quick-move';
import { relationChanges, type RelationChange } from '@/lib/game/relations';
import { styleChanges, styleOf, type StyleChange } from '@/lib/game/play-style';
import { GAME_STATES, type Game } from '@/models/game';

/** After this many hands everybody puts everything in, so that it always ends. The blinds rarely let it get this far. */
const PATIENCE = 200;

/** Only when no person is left in the game: nobody's own cards are played for them. */
export const canPlayOut = (game: Pick<Game, 'status' | 'seats'>): boolean =>
  (game.status === GAME_STATES.HAND_RESULTS || game.status === GAME_STATES.BETTING) &&
  game.seats.filter((s) => s.status === 'active').length > 1 &&
  !game.seats.some((s) => s.status === 'active' && (s.isHuman || s.isGuest));

export interface PlayedOut {
  /** For the log: only the hands that sent somebody home, and who won. */
  says: NewMessage[];
  /** Where each feeling ended up, not every step on the way. */
  feel: FeelingChanges;
  /** The last hand, for the last words about it. */
  last: { text: string; stackDeltas: Record<string, number>; winners: string[]; out: string[] };
}

export function playOut(game: Game, random: () => number = Math.random): PlayedOut {
  if (!canPlayOut(game)) throw new Error('Somebody is still playing');
  const says: NewMessage[] = [];
  const from = game.handNumber;
  const styles = new Map<string, StyleChange>();
  const relations = new Map<string, RelationChange>();
  let last: PlayedOut['last'];
  const until = game.handNumber + PATIENCE;

  do {
    if (game.status !== GAME_STATES.BETTING || !game.hand) dealHand(game);
    const hand = game.hand!;
    while (!hand.complete) {
      const name = hand.toAct!;
      applyAction(hand, game.handNumber > until
        ? { player: name, ...allIn(hand) }
        : quickMove(hand, styleOf(game, name), random));
    }
    const { result, text } = payOut(game, hand);
    const out = wentOut(game);
    if (out.length) says.push(fromGm(game, 'HAND_RESULT', text));
    last = { text, stackDeltas: result.stackDeltas, winners: result.winners.map((w) => w.name), out };

    // The next hand is played with what this one did to them.
    for (const c of styleChanges(game, hand, result)) {
      styles.set(c.name, c);
      game.playStyles = { ...game.playStyles, [c.name]: { ...game.playStyles?.[c.name], style: c.style, since: c.since, reason: c.reason } };
    }
    for (const c of relationChanges(game, hand, result)) {
      relations.set(`${c.name}\n${c.toward}`, c);
      game.relations = { ...game.relations, [c.name]: { ...game.relations?.[c.name], [c.toward]: { relation: c.relation, since: c.since, reason: c.reason } } };
    }
  } while (game.seats.filter((s) => s.status === 'active').length > 1);

  game.status = GAME_STATES.GAME_OVER;
  const champion = game.seats.find((s) => s.status === 'active')!;
  const hands = game.handNumber - from;
  if (hands > 1) says.unshift({ ...fromGm(game, 'GAME_ACTION', `${hands} quick hands decide the night.`), handNumber: from });
  says.push(fromGm(game, 'GAME_STORY', `${champion.name} takes it all. The table goes quiet.`));
  // Whoever has gone home has no style any more, but they still know whom they hate.
  return { says, feel: { styles: [...styles.values()].filter((c) => c.name === champion.name), relations: [...relations.values()] }, last };
}

function allIn(hand: Parameters<typeof legalActions>[0]): { type: 'bet' | 'raise' | 'call' | 'check'; amount?: number } {
  const { actions, maxRaiseTo } = legalActions(hand);
  const raise = actions.find((a) => a === 'bet' || a === 'raise');
  if (raise) return { type: raise as 'bet' | 'raise', amount: maxRaiseTo };
  return { type: actions.includes('check') ? 'check' : 'call' };
}
