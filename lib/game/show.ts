/**
 * Showing a hand that nobody called. Whoever wins without a showdown may turn their cards over, and it does
 * something: a shown bluff makes those who folded to it bolder, a shown strong hand makes them more careful. So
 * the player chooses what the next hands will be like, and pays for it with what everybody has now seen.
 *
 * Code decides it all, no model is asked. Bold and reckless characters sometimes show a person their bluff. Pure.
 */
import { Hand } from 'pokersolver';
import { handSoFar } from '@/lib/engine/evaluate';
import type { Card, HandState } from '@/lib/engine/types';
import { HOT_PERSONAS, PLAY_STYLES, stepStyle, styleOf, type PlayStyle, type StyleChange } from '@/lib/game/play-style';
import { nameList } from '@/lib/game/result-view';
import { claimOf, wouldExpose } from '@/lib/game/word';
import type { Game, HandRecord } from '@/models/game';

export type Worth = 'bluff' | 'strong' | 'plain';

const RULES = {
  /** From this many big blinds won it touches anybody. Showing stolen blinds would be a free lever in every hand. */
  potBlinds: 4,
  /** How often a bold or reckless character shows a person the bluff they folded to. */
  botShows: 0.5,
};

const HIGH = ['A', 'K', 'Q'];
const STRONG_PAIRS = ['A', 'K', 'Q', 'J', 'T'];
/** As pokersolver ranks them: 1 is a high card, 3 is two pair. */
const TWO_PAIR = 3;

/** The names of those who folded to this player's last bet or raise. */
function foldedTo(hand: Pick<HandState, 'actionLog'>, name: string): string[] {
  const bet = hand.actionLog.findLastIndex((a) => a.player === name && (a.type === 'bet' || a.type === 'raise'));
  return bet < 0 ? [] : hand.actionLog.slice(bet + 1).filter((a) => a.type === 'fold').map((a) => a.player);
}

/** What the cards were when everybody folded. A bluff needs a bet. What lies on the board is nobody's own. */
export function worthOf(hand: Pick<HandState, 'actionLog' | 'board'>, name: string, cards: Card[]): Worth {
  const [a, b] = cards.map((c) => c[0]);
  let nothing: boolean;
  let strong: boolean;
  if (!hand.board.length) {
    nothing = a !== b && !HIGH.includes(a) && !HIGH.includes(b);
    strong = a === b ? STRONG_PAIRS.includes(a) : [a, b].includes('A') && [a, b].some((r) => r === 'K' || r === 'Q');
  } else {
    const mine = Hand.solve([...cards, ...hand.board]).rank;
    const shared = Hand.solve([...hand.board]).rank;
    nothing = mine <= shared;
    strong = mine > shared && mine >= TWO_PAIR;
  }
  if (nothing && foldedTo(hand, name).length) return 'bluff';
  return strong ? 'strong' : 'plain';
}

type Settled = Pick<Game, 'status' | 'handNumber' | 'handHistory' | 'hand'>;

/** The cards this player may turn over now, or null: they bet, everybody folded, and they haven't shown yet. */
export function canShow(game: Settled, name: string): { hand: HandState; cards: Card[] } | null {
  const record = game.handHistory.at(-1);
  const cards = game.hand?.players.find((p) => p.name === name && !p.folded)?.holeCards;
  if (game.status !== 'HAND_RESULTS' || !game.hand || !cards || !record || record.handNumber !== game.handNumber) return null;
  if (record.showdown || record.shown || record.winners.length !== 1 || record.winners[0].name !== name) return null;
  // When the blinds just came to them there is nothing to show off.
  return foldedTo(game.hand, name).length ? { hand: game.hand, cards } : null;
}

/** Is the pot worth a feeling? */
const matters = (hand: Pick<HandState, 'bigBlind'>, record: HandRecord | undefined): boolean =>
  (record?.winners[0]?.amountWon ?? 0) >= RULES.potBlinds * hand.bigBlind;

type Table = Settled & Pick<Game, 'seats' | 'playStyles' | 'claims'> & { bots: Pick<Game['bots'][number], 'name' | 'personaId'>[] };

/** The button, and what showing would do. Null when the player can't show. */
export function showOffer(game: Table, name: string): { label: string; hint: string } | null {
  const mine = canShow(game, name);
  if (!mine) return null;
  const worth = worthOf(mine.hand, name, mine.cards);
  const lied = wouldExpose(game, mine.hand, name, mine.cards);
  const moved = showHand(game, name)!.styles.map((s) => s.name);
  // Said after every stolen blind it nags. The first time it explains.
  const stoleBefore = game.handHistory.slice(0, -1).some((h) => !h.showdown && h.winners[0]?.name === name && !matters(mine.hand, h));
  return {
    label: worth === 'bluff' ? 'Show the bluff' : 'Show your cards',
    // Never a promise that doesn't come true, and a reason when nothing would happen.
    hint: [
      moved.length ? `${nameList(moved)} ${moved.length > 1 ? 'get' : 'gets'} ${worth === 'bluff' ? 'bolder' : 'more careful'} if you show`
      : !matters(mine.hand, game.handHistory.at(-1)) ? (stoleBefore ? '' : 'Just for fun: the pot was too small to change anybody')
      : worth === 'plain' ? 'An ordinary hand changes nobody'
      : worth === 'bluff' ? 'They are as bold as a bluff makes them' : 'They are as careful as a hand makes them',
      lied ? 'They will also see that you lied' : claimOf(game, name) ? 'They will also see that your word was good' : '',
    ].filter(Boolean).join('. '),
  };
}

const touchedBots = (game: Table, hand: HandState, name: string) =>
  matters(hand, game.handHistory.at(-1))
    ? game.bots.filter((b) => foldedTo(hand, name).includes(b.name) && game.seats.find((s) => s.name === b.name)?.status === 'active')
    : [];

export interface Shown {
  record: HandRecord;
  /** For the log. */
  text: string;
  styles: StyleChange[];
  /** The character who folded last, who has something to say about it. */
  folder?: string;
}

/** The cards go face up: what the record and the log say, and what it does. Null when this player can't show. */
export function showHand(game: Table, name: string): Shown | null {
  const mine = canShow(game, name);
  if (!mine) return null;
  const { hand, cards } = mine;
  const worth = worthOf(hand, name, cards);
  const held = worth === 'bluff' ? 'a bluff' : (handSoFar(cards, hand.board) ?? 'two cards');
  const touched = touchedBots(game, hand, name);
  return {
    record: {
      ...game.handHistory.at(-1)!,
      shown: { name, cards, ...(worth === 'bluff' ? { bluff: true, hand: 'A bluff' } : held === 'two cards' ? {} : { hand: held }) },
    },
    text: `${name} shows ${held} (${cards.join(' ')}).`,
    styles: worth === 'plain' ? [] : touched.flatMap((b) => styleAfter(game, b, name, worth)),
    folder: foldedTo(hand, name).findLast((n) => touched.some((b) => b.name === n)),
  };
}

const distance = (style: PlayStyle): number => Math.abs(PLAY_STYLES.indexOf(style) - 2);

/** One step. Only hot characters become reckless over a bluff, and only the others really scared of a strong hand. */
function styleAfter(game: Table, bot: { name: string; personaId: string }, by: string, worth: 'bluff' | 'strong'): StyleChange[] {
  const { name } = bot;
  const now = styleOf(game, name);
  const hot = HOT_PERSONAS.includes(bot.personaId);
  const next = stepStyle(now, worth === 'bluff' ? 1 : -1);
  if (next === now || (next === 'reckless' && !hot) || (next === 'scared' && hot)) return [];
  const is = distance(next) > distance(now) ? `${next} now` : `no longer ${now}`;
  const why = worth === 'bluff' ? `folded to ${by}'s bluff` : `saw how strong ${by} was`;
  return [{
    name, style: next, since: game.handNumber,
    reason: `${name} ${why} in hand #${game.handNumber}${next === 'steady' ? ` and is ${is}` : ''}.`,
    text: `${name} ${why} and is ${is}.`,
  }];
}

/** Does this winner show a bluff without being asked? Only characters who feel like it, and only to a person who folded to it. */
export function botShows(game: Table, name: string, random: () => number = Math.random): boolean {
  const mine = canShow(game, name);
  if (!mine || !game.bots.some((b) => b.name === name) || !['bold', 'reckless'].includes(styleOf(game, name))) return false;
  if (!matters(mine.hand, game.handHistory.at(-1)) || worthOf(mine.hand, name, mine.cards) !== 'bluff') return false;
  const people = game.seats.filter((s) => s.isHuman || s.isGuest).map((s) => s.name);
  return foldedTo(mine.hand, name).some((n) => people.includes(n)) && random() < RULES.botShows;
}
