/** The story of a night, for the moment a player has won or gone out. Pure, from what the table keeps anyway. */
import { feels, RELATIONS, relationOf, type Relation } from '@/lib/game/relations';
import { nameList, sentHomeBy } from '@/lib/game/result-view';
import type { Game } from '@/models/game';

const chips = (n: number) => n.toLocaleString('en-US');

export interface NightLine {
  label: string;
  text: string;
  /** What somebody thinks of the player now. */
  relation?: Relation;
}

type Played = Pick<Game, 'status' | 'seats' | 'bots' | 'handHistory' | 'relations' | 'humanPlayerName'>;

const pots = (game: Played) =>
  game.handHistory
    .flatMap((h) => h.winners.map((w) => ({ ...w, handNumber: h.handNumber, how: h.showdown && w.hand ? ` with ${w.hand}` : ', and nobody called' })))
    .sort((a, b) => b.amountWon - a.amountWon);

/** The biggest pots, whom the player sent home, and who will remember them. Only lines that have something to say. */
export function nightOf(game: Played): NightLine[] {
  const you = game.humanPlayerName;
  const all = pots(game);
  const biggest = all[0];
  const yours = all.find((p) => p.name === you);
  const lines: NightLine[] = [];
  // Whoever goes out early sees this while the others play on.
  const top = game.status === 'GAME_OVER' ? 'Biggest pot of the night' : 'Biggest pot so far';
  if (yours) {
    lines.push({ label: yours === biggest ? top : 'Your biggest pot', text: `${chips(yours.amountWon)}${yours.how}` });
  }
  if (biggest && biggest !== yours) {
    lines.push({ label: top, text: `${biggest.name}: ${chips(biggest.amountWon)}${biggest.how}` });
  }
  const gone = game.seats.filter((s) => s.name !== you && s.status === 'eliminated' && sentHomeBy(game, s.name) === you);
  if (gone.length) lines.push({ label: 'You sent home', text: nameList(gone.map((s) => s.name)) });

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
