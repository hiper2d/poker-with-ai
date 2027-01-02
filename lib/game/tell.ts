/**
 * What a mood cost, or brought. Somebody the player frightened folds to them, and leaves chips behind. Or at a showdown a bold or reckless character turns over next to nothing, and the table
 * says so. Without it a player who talked somebody into being reckless sees only one more lost hand. Pure.
 */
import { Hand } from 'pokersolver';
import type { HandResult, HandState } from '@/lib/engine/types';
import { drivenBy, styleOf } from '@/lib/game/play-style';
import type { Game, HandRecord } from '@/models/game';

/** From this many big blinds in the pot it is worth a word. */
const WORTH_BLINDS = 5;

type Tell = NonNullable<HandRecord['tell']>;

const RANKS = '23456789TJQKA';

/** No better than the board, or a small pair that two cards on the board beat. */
export function poor(cards: string[], board: string[]): boolean {
  const mine = Hand.solve([...cards, ...board]).rank;
  if (mine <= Hand.solve([...board]).rank) return true;
  // pokersolver counts from 1, a high card. 2 is a pair.
  const pair = cards.find((c, i) => [...board, ...cards.filter((_, j) => j !== i)].some((d) => d[0] === c[0]));
  return mine === 2 && !!pair && board.filter((c) => RANKS.indexOf(c[0]) > RANKS.indexOf(pair[0])).length >= 2;
}

/** Two cards that somebody in their right mind may play for everything before the flop. */
const decent = ([a, b]: string[]): boolean => a[0] === b[0] || [a[0], b[0]].some((r) => r === 'A' || r === 'K');

type Table = Pick<Game, 'playStyles' | 'seats'> & { bots: Pick<Game['bots'][number], 'name'>[] };

/** Nobody called a person, and somebody they had frightened folded to them. What the cards were stays a secret, also here. */
function gaveUp(game: Table, hand: Pick<HandState, 'players' | 'bigBlind' | 'actionLog'>, { winners }: Pick<HandResult, 'winners'>): Tell | undefined {
  const winner = winners[0];
  if (winners.length !== 1 || winner.amountWon < WORTH_BLINDS * hand.bigBlind) return undefined;
  const bet = hand.actionLog.findLastIndex((a) => a.player === winner.name && (a.type === 'bet' || a.type === 'raise'));
  if (bet < 0) return undefined;
  const folded = hand.actionLog.slice(bet + 1).filter((a) => a.type === 'fold').map((a) => a.player);
  const tells = folded.flatMap((name): Tell[] => {
    const style = styleOf(game, name);
    const put = hand.players.find((p) => p.name === name)?.totalCommitted ?? 0;
    if ((style !== 'scared' && style !== 'cautious') || !put || !game.bots.some((b) => b.name === name)) return [];
    const by = drivenBy(game.playStyles?.[name], name, game.seats.filter((s) => s.isHuman || s.isGuest).map((s) => s.name));
    return by === winner.name ? [{ name, style, put, by, folded: true }] : [];
  });
  return tells.sort((a, b) => b.put - a.put)[0];
}

/**
 * The clearest case of a hand, from cards that everybody has seen. Call it before the hand changes any mood.
 * Good cards that were all in before the flop and missed
 * are bad luck, so there has to be a bet or a call on the turn or later, or cards that were poor from the start.
 */
export function tellOf(
  game: Table,
  hand: Pick<HandState, 'players' | 'board' | 'bigBlind' | 'actionLog' | 'blind'>,
  result: Pick<HandResult, 'showdown' | 'returned' | 'winners'>,
): Tell | undefined {
  if (hand.blind) return undefined;
  if (!result.showdown) return gaveUp(game, hand, result);
  if (hand.board.length < 5) return undefined;
  const tells = result.showdown.flatMap(({ name, cards }): Tell[] => {
    const style = styleOf(game, name);
    if ((style !== 'bold' && style !== 'reckless') || !game.bots.some((b) => b.name === name)) return [];
    const back = result.returned?.name === name ? result.returned.amount : 0;
    const put = (hand.players.find((p) => p.name === name)?.totalCommitted ?? 0) - back;
    const late = hand.actionLog.some((a) => a.player === name && ['bet', 'raise', 'call'].includes(a.type) && (a.street === 'turn' || a.street === 'river'));
    if (put < WORTH_BLINDS * hand.bigBlind || !poor(cards, hand.board) || (!late && decent(cards))) return [];
    const by = drivenBy(game.playStyles?.[name], name, game.seats.filter((s) => s.isHuman || s.isGuest).map((s) => s.name));
    return [{ name, style, put, ...(by ? { by } : {}) }];
  });
  return tells.sort((a, b) => b.put - a.put)[0];
}

/** "Mara was reckless: 2,400 on J High. Your doing." */
export function tellText(record: Pick<HandRecord, 'tell' | 'winners' | 'showdown'>, you: string): string | null {
  const { tell } = record;
  if (!tell) return null;
  const whose = tell.by === you ? ' Your doing.' : tell.by ? ` ${tell.by}'s doing.` : '';
  if (tell.folded) return `${tell.name} was ${tell.style} and left ${tell.put.toLocaleString('en-US')} behind.${whose}`;
  const held = record.showdown?.find((s) => s.name === tell.name)?.hand ?? '';
  const pair = held.match(/^Pair, (\S+)/)?.[1];
  // A pair on the board belongs to everybody.
  const own = pair && record.showdown!.find((s) => s.name === tell.name)!.cards.some((c) => pair.startsWith(c[0] === 'T' ? '10' : c[0]));
  const on = own ? `a pair of ${pair}` : / High/.test(held) && !/Straight|Flush/.test(held) ? held.replace(/ \(.*/, '') : 'nothing but the board';
  const lucky = record.winners.some((w) => w.name === tell.name);
  return `${tell.name} was ${tell.style}: ${tell.put.toLocaleString('en-US')} on ${on}${lucky ? ', and it worked' : ''}.${whose}`;
}

/** For the end of a night: what the moods this player caused brought into pots that they then won. Null when it was nothing. */
export function tellsThatPaid(hands: HandRecord[], you: string): { names: string[]; chips: number } | null {
  const paid = hands.flatMap((h) => (h.tell?.by === you && h.winners.some((w) => w.name === you) ? [h.tell] : []));
  return paid.length ? { names: [...new Set(paid.map((t) => t.name))], chips: paid.reduce((sum, t) => sum + t.put, 0) } : null;
}
