/** The story of a night, for the moment a player has won or gone out. Pure, from what the table keeps anyway. */
import { feels, RELATIONS, relationOf, type Relation } from '@/lib/game/relations';
import { nameList, sentHomeBy } from '@/lib/game/result-view';
import { bondsOf } from '@/lib/game/bond';
import { bestRead, lookLine, SIGNS } from '@/lib/game/signs';
import { tellsThatPaid } from '@/lib/game/tell';
import { isWordsShowing } from '@/lib/game/play-style';
import { bestLie } from '@/lib/game/word';
import type { Game, GameMessage } from '@/models/game';

const chips = (n: number) => n.toLocaleString('en-US');

export interface NightLine {
  label: string;
  text: string;
  /** What somebody thinks of the player now. */
  relation?: Relation;
}

type Played = Pick<Game, 'status' | 'seats' | 'bots' | 'handHistory' | 'relations' | 'humanPlayerName' | 'looks' | 'handNumber' | 'hand'>;

const pots = (game: Played) =>
  game.handHistory
    .flatMap((h) => h.winners.map((w) => ({ ...w, handNumber: h.handNumber, how: `${h.showdown && w.hand ? ` with ${w.hand}` : ', and nobody called'}${h.duel ? `. Double or nothing, and ${h.duel.name} was ${h.duel.style}` : ''}` })))
    .sort((a, b) => b.amountWon - a.amountWon);

const QUOTE_MAX = 90;
const quote = (said: string): string => {
  const line = said.replace(/\s+/g, ' ').trim();
  if (line.length > QUOTE_MAX) return `"${line.slice(0, QUOTE_MAX).replace(/\s\S*$/, '')}..."`;
  return `"${line}${/[.!?]$/.test(line) ? '' : '.'}"`;
};

/**
 * What the player said that moved the most people, the newest of two that did the same, and what it did:
 * '"You play like a coward." It got under Vex's skin.' The log has both, one after the other (lib/game/talk.ts).
 */
export function wordsThatLanded(you: string, messages: GameMessage[]): string | null {
  let best: { said: string; did: string[] } | null = null;
  let now: { said: string; did: string[]; hand: number } | null = null;
  for (const m of messages) {
    if (typeof m.msg !== 'string') continue;
    if (m.messageType === 'HUMAN_PLAYER_MESSAGE') now = m.authorName === you ? { said: m.msg, did: [], hand: m.handNumber } : null;
    if (!now || m.handNumber !== now.hand || isWordsShowing(m)) continue;
    const what = m.messageType === 'PLAY_STYLE' && m.msg.startsWith(`${you} `)
      ? `It ${m.msg.slice(you.length + 1).split(': ')[0]}.`
      : m.messageType === 'RELATION' ? m.msg.match(/^.+ (?:liked|didn't like) what /)?.[0].replace(/ what $/, ' it.') : null;
    if (!what || (m.messageType === 'RELATION' && !m.msg.includes(` what ${you} said`))) continue;
    now.did.push(what);
    if (!best || now.did.length >= best.did.length) best = now;
  }
  return best && `${quote(best.said)} ${best.did.slice(0, 2).join(' ')}`;
}

/** What each character said on the way out, by name: the last thing they said after the hand that sent them home. */
export function lastWords(game: Pick<Game, 'seats'>, messages: GameMessage[]): Map<string, GameMessage> {
  const words = new Map<string, GameMessage>();
  for (const seat of game.seats) {
    if (seat.isHuman || seat.isGuest || seat.status !== 'eliminated') continue;
    const end = messages.findIndex((m) => m.messageType === 'HAND_RESULT' && m.handNumber === seat.eliminatedInHand);
    const said = end < 0 ? undefined : messages.slice(end).findLast((m) => m.messageType === 'BOT_ANSWER' && m.authorName === seat.name && typeof m.msg === 'string');
    if (said) words.set(seat.name, said);
  }
  return words;
}

/** The biggest pots, whom the player sent home, what they said, and who will remember them. Only lines that have something to say. */
export function nightOf(game: Played, messages: GameMessage[] = []): NightLine[] {
  const you = game.humanPlayerName;
  const all = pots(game);
  const biggest = all[0];
  const yours = all.find((p) => p.name === you);
  const lines: NightLine[] = [];
  const left = game.seats.find((s) => s.name === you)?.eliminatedInHand;
  if (game.status === 'GAME_OVER' && left) {
    const later = game.seats
      .filter((s) => (s.eliminatedInHand ?? 0) > left)
      .sort((a, b) => a.eliminatedInHand! - b.eliminatedInHand!)
      .map((s) => ({ name: s.name, by: sentHomeBy(game, s.name) }))
      .filter((s) => s.by)
      // Two in a row by the same hand share a sentence.
      .reduce<{ names: string[]; by: string }[]>((runs, { name, by }) => {
        if (runs.at(-1)?.by === by) runs.at(-1)!.names.push(name);
        else runs.push({ names: [name], by: by! });
        return runs;
      }, []);
    const hand = game.handHistory.at(-1)?.winners[0]?.hand;
    if (later.length) lines.push({ label: 'After you left', text: `${nameList(later.map((s) => `${s.by} sent ${nameList(s.names)} home`))}${hand ? `, with ${hand}` : ''}.` });
  }
  // The hand that sent the player home taught something, too, and there is no other place left to read it.
  const last = left ? lookLine({ ...game, handNumber: left }, you) : null;
  if (last && game.looks?.some((l) => l.hand === left && l.had)) lines.push({ label: 'In your last hand', text: `${last.what} ${last.means}.` });
  // Whoever goes out early sees this while the others play on.
  const top = game.status === 'GAME_OVER' ? 'Biggest pot of the night' : 'Biggest pot so far';
  // A small one beside a huge one is no news.
  if (yours && yours.amountWon * 10 >= biggest.amountWon) {
    lines.push({ label: yours === biggest ? top : 'Your biggest pot', text: `${chips(yours.amountWon)}${yours.how}` });
  }
  if (biggest && biggest !== yours) {
    lines.push({ label: top, text: `${biggest.name}: ${chips(biggest.amountWon)}${biggest.how}` });
  }
  const gone = game.seats.filter((s) => s.name !== you && s.status === 'eliminated' && sentHomeBy(game, s.name) === you);
  if (gone.length) {
    const parting = lastWords(game, messages);
    const last = [...gone].sort((a, b) => (b.eliminatedInHand ?? 0) - (a.eliminatedInHand ?? 0)).find((s) => parting.has(s.name));
    const said = last ? quote(String(parting.get(last.name)!.msg)) : '';
    const names = nameList(gone.map((s) => s.name));
    lines.push({ label: 'You sent home', text: !last ? names : gone.length === 1 ? `${names}, whose last words were ${said}` : `${names}. ${last.name}'s last words: ${said}` });
  }

  const paid = tellsThatPaid(game.handHistory, you);
  if (paid) lines.push({ label: 'What moods were worth', text: `${nameList(paid.names)} lost ${chips(paid.chips)} to you in a mood that was your doing.` });
  const bonds = bondsOf(game.handHistory, you);
  if (bonds) lines.push({ label: 'What feelings did', text: bonds });
  const lie = bestLie(game.handHistory, you);
  if (lie) lines.push({ label: 'Your best lie', text: `${lie.said}. It won you ${chips(lie.won)}.` });
  const read = bestRead(game.looks, game.bots.map((b) => b.name));
  if (read) lines.push({ label: 'What you found out', text: `${read.bot} ${SIGNS[read.sign][1]} and had a ${read.meant} hand, ${read.times === 2 ? 'twice' : `${read.times} times`}. That won't change by the next night.` });
  const words = wordsThatLanded(you, messages);
  // Quoted also when they backfired: whoever they stirred up is the one who sent the player home.
  const by = sentHomeBy(game, you);
  const backfired = !!words && !!by && words.slice(words.lastIndexOf('" ')).includes(by);
  if (words) lines.push({ label: backfired ? 'Words you may regret' : 'Your words that landed', text: words });

  const feelings = game.bots.map((b) => ({ name: b.name, relation: relationOf(game, b.name, you), state: game.relations?.[b.name]?.[you] }));
  /** The strongest feeling on one side, the newest of two that are equal. */
  const strongest = (side: 1 | -1) =>
    feelings
      .map((f) => ({ ...f, strength: (RELATIONS.indexOf(f.relation) - 2) * side }))
      .filter((f) => f.strength > 0)
      .sort((a, b) => b.strength - a.strength || (b.state?.since ?? 0) - (a.state?.since ?? 0))[0];
  for (const [label, f] of [['Won\'t forget you', strongest(-1)], ['On your side', strongest(1)]] as const) {
    if (f) lines.push({ label, relation: f.relation, text: `${f.name} ${feels(f.relation, 'you')}.${f.state?.reason ? ` ${f.state.reason}` : ''}` });
  }
  return lines;
}
