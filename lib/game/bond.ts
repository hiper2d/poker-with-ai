/**
 * A friendship one can see. The characters are told to go easy on friends and to go after enemies, and nobody could tell that
 * they did. At a showdown with a person the table names it: a friend who held a strong hand and never bet it against them, or an
 * enemy who called them down with next to nothing. Only from cards that everybody has seen. It says both facts and claims no
 * cause, because nobody knows a character's reasons. Pure.
 */
import type { HandResult, HandState } from '@/lib/engine/types';
import { feels, relationOf } from '@/lib/game/relations';
import { isGood, times } from '@/lib/game/signs';
import { poor } from '@/lib/game/tell';
import type { Game, HandRecord } from '@/models/game';

export type Bond = NonNullable<HandRecord['bond']>;

/** From this many big blinds put in it is worth a word. In 4,000 simulated hands each, with stand-ins, one friend gave a case in 26 to 46 hands, one enemy in 69 to 93. Twice as much at stake made friends three times rarer. */
const WORTH_BLINDS = { friend: 1, enemy: 2 };
type Table = Pick<Game, 'relations' | 'seats'> & { bots: Pick<Game['bots'][number], 'name'>[] };

/** The clearest case of a hand. Call it before the hand changes any relation. */
export function bondOf(
  game: Table,
  hand: Pick<HandState, 'players' | 'board' | 'bigBlind' | 'actionLog'>,
  { showdown }: Pick<HandResult, 'showdown'>,
): Bond | undefined {
  if (!showdown || hand.board.length < 5) return undefined;
  const people = showdown.filter((s) => game.seats.some((seat) => seat.name === s.name && seat.isHuman));
  const found = showdown.filter((s) => game.bots.some((b) => b.name === s.name)).flatMap(({ name, cards }) => people.flatMap((person): Bond[] => {
    const relation = relationOf(game, name, person.name);
    const put = hand.players.find((p) => p.name === name)?.totalCommitted ?? 0;
    const later = hand.actionLog.filter((a) => a.street !== 'preflop');
    const mine = later.filter((a) => a.player === name);
    if (relation === 'likes' || relation === 'close friend') {
      const quiet = mine.length > 0 && mine.every((a) => a.type === 'check' || a.type === 'call');
      if (!quiet || put < WORTH_BLINDS.friend * hand.bigBlind || !isGood(cards, hand.board)) return [];
      return [{ name, toward: person.name, relation, did: mine.some((a) => a.type === 'call') ? 'called' : 'checked', put }];
    }
    if (relation === 'hates' || relation === 'dislikes') {
      // The last bet on the turn or the river was the person's, and this one paid to see it.
      const bet = later.findLastIndex((a) => a.type === 'bet' || a.type === 'raise');
      const paid = bet >= 0 && later[bet].player === person.name && later[bet].street !== 'flop' && later.slice(bet).some((a) => a.player === name && a.type === 'call');
      if (!paid || put < WORTH_BLINDS.enemy * hand.bigBlind || !poor(cards, hand.board)) return [];
      return [{ name, toward: person.name, relation, did: 'paid', put }];
    }
    return [];
  }));
  return found.sort((a, b) => b.put - a.put)[0];
}

/** "Mara likes you and only checked with Two Pair, Q's & 3's." */
export function bondText(record: Pick<HandRecord, 'bond' | 'showdown'>, you: string): string | null {
  const { bond } = record;
  if (!bond) return null;
  const hand = (record.showdown?.find((s) => s.name === bond.name)?.hand ?? '').replace(/ \(.*/, '');
  const who = `${bond.name} ${feels(bond.relation, bond.toward === you ? 'you' : bond.toward)}`;
  return bond.did === 'paid' ? `${who} and paid ${bond.put.toLocaleString('en-US')} to see it, with ${hand || 'nothing'}.` : `${who} and only ${bond.did} with ${/^Pair, /.test(hand) ? `a pair of ${hand.slice(6)}` : hand}.`;
}

/** For the end of a night: what feelings for this player did, one sentence for the best friend and one for the most expensive enemy. Null when nothing was seen. */
export function bondsOf(hands: HandRecord[], you: string): string | null {
  const bonds = hands.flatMap((h) => (h.bond?.toward === you ? [h.bond] : []));
  const most = (list: Bond[], weight: (b: Bond) => number): [string, number] | undefined => {
    const sums = new Map<string, number>();
    for (const b of list) sums.set(b.name, (sums.get(b.name) ?? 0) + weight(b));
    return [...sums].sort((a, b) => b[1] - a[1])[0];
  };
  const friend = most(bonds.filter((b) => b.did !== 'paid'), () => 1);
  const enemy = most(bonds.filter((b) => b.did === 'paid'), (b) => b.put);
  return [
    // One case needs its hand: the same character may have sent the player home with another.
    friend && (friend[1] > 1
      ? `${friend[0]} held a good hand and never bet it against you, ${times(friend[1])}.`
      : `In hand #${hands.find((h) => h.bond?.toward === you && h.bond.name === friend[0] && h.bond.did !== 'paid')!.handNumber} ${friend[0]} held a good hand and never bet it against you.`),
    enemy && `${enemy[0]} paid ${enemy[1].toLocaleString('en-US')} to see your cards, with next to nothing.`,
  ].filter(Boolean).join(' ') || null;
}
