/**
 * Three dares for a night: one for the tongue, one for a rival, one for the cards. They give a long evening
 * something to go for besides being the last one left, and two of the three only work by dealing with the characters.
 *
 * Nothing is stored. Which dares a table has follows from its id, and whether they are done from the log and the
 * hand records, so a reload, an old table and every person at a shared one just work. Pure.
 */
import { GAME_CONFIG } from '@/config/game';
import { PLAY_STYLES, styleOf, type PlayStyle } from '@/lib/game/play-style';
import { closeFrom } from '@/lib/game/talk';
import { sentHomeBy } from '@/lib/game/result-view';
import type { Game, GameMessage, HandRecord } from '@/models/game';

export interface Dare {
  id: string;
  /** What to do: "Send Mara home yourself". */
  text: string;
  /** What it takes, for somebody who is new to this. */
  hint: string;
  /** How far it is, while it is open: "Mara is cautious now. One more step." */
  now?: string;
  /** One step away, so the table speaks up: nobody remembers a dare in the middle of a night. */
  near?: boolean;
  /** Once it is done, to follow "You": "sent Mara home". */
  did: string;
  /** Missed when nobody can do it any more. */
  state: 'open' | 'done' | 'missed';
  /** Why it was missed. */
  why?: string;
}

type Played = Pick<Game, 'id' | 'handNumber' | 'status' | 'hand' | 'blindLevel' | 'seats' | 'bots' | 'handHistory' | 'humanPlayerName' | 'rival' | 'playStyles' | 'relations'>;
type Rule = Omit<Dare, 'state' | 'why'> & { done: boolean; /** Why it can't be done any more. */ missed?: string | false };

const STEAL = 1_500;
const STREAK = 3;
/** With at most so many big blinds left somebody goes in with nearly anything, and can be sent home. */
const SHORT = 10;

/** The same number for the same words, on every computer. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  // The last letters alone would hardly move the high bits.
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

const streaks = (hands: HandRecord[], name: string): { best: number; now: number } => {
  let best = 0;
  let now = 0;
  for (const h of hands) {
    now = h.winners.some((w) => w.name === name) ? now + 1 : 0;
    best = Math.max(best, now);
  }
  return { best, now };
};

export function daresOf(game: Played, messages: GameMessage[]): Dare[] {
  const you = game.humanPlayerName;
  const seat = (name: string) => game.seats.find((s) => s.name === name);
  /** Somebody else who sits down takes one character's place. The dares about the others stay the same. */
  const pickBot = (salt: string, not?: string): string | undefined =>
    game.bots
      .map((b) => b.name)
      .filter((n) => n !== not || game.bots.length === 1)
      .sort((a, b) => hash(`${game.id}|${salt}|${a}`) - hash(`${game.id}|${salt}|${b}`))[0];
  const pick = (salt: string, rules: Rule[]): Rule => rules[hash(`${game.id}|${salt}`) % rules.length];
  // Whoever sent the player home last time, if they are here.
  const owed = game.bots.find((b) => b.name === game.rival)?.name;
  const target = owed ?? pickBot('rival');
  if (!target) return [];
  const listener = pickBot('talk', target)!;
  const gone = (name: string) => seat(name)?.status === 'eliminated';
  const logged = (type: GameMessage['messageType'], fits: (text: string) => boolean) =>
    messages.some((m) => m.messageType === type && typeof m.msg === 'string' && fits(m.msg));
  // With words (lib/game/talk.ts) or with the cards they have shown (lib/game/show.ts).
  const drivenTo = (style: string) => logged('PLAY_STYLE', (t) =>
    (t.startsWith(`${you} `) && t.endsWith(`: ${listener} is ${style} now.`)) ||
    [`${listener} folded to ${you}'s bluff and is ${style} now.`, `${listener} saw how strong ${you} was and is ${style} now.`].includes(t));
  const stepsTo = (style: PlayStyle) => Math.abs(PLAY_STYLES.indexOf(style) - PLAY_STYLES.indexOf(styleOf(game, listener)));
  const way = (style: PlayStyle): string => {
    const is = styleOf(game, listener);
    const steps = stepsTo(style);
    // Somebody can get there without the player, who still has to do it then.
    return !steps ? `${listener} is ${is} now, but that wasn't you.` : `${listener} is ${is} now. ${steps === 1 ? 'One more step' : `${steps} more steps`}.`;
  };
  // The one who can be won over first.
  const fond = game.bots.filter((b) => !gone(b.name)).map((b) => ({ name: b.name, from: closeFrom(game, b.name, you) }))
    .filter((f): f is { name: string; from: number } => f.from !== null).sort((a, b) => a.from - b.from)[0];
  const wins = game.handHistory.flatMap((h) => h.winners.filter((w) => w.name === you).map((w) => ({ ...w, shown: !!h.showdown })));

  const talk = pick('talk', [
    {
      id: 'reckless', text: `Make ${listener} play reckless`, did: `made ${listener} play reckless`,
      hint: 'Get under their skin, or show them a bluff. One step in a hand, so it takes a few.',
      now: way('reckless'), near: stepsTo('reckless') === 1, done: drivenTo('reckless'), missed: gone(listener) && `${listener} went home first.`,
    },
    {
      id: 'scared', text: `Make ${listener} scared`, did: `made ${listener} scared`,
      hint: 'Talk them into fearing for their chips, or show them how strong you were. One step in a hand, so it takes a few.',
      now: way('scared'), near: stepsTo('scared') === 1, done: drivenTo('scared'), missed: gone(listener) && `${listener} went home first.`,
    },
    {
      id: 'friend', text: 'Make a close friend at this table', did: 'made a close friend',
      hint: 'Kindness, respect, a shared joke. It takes a few hands: first they have to like you for a while.',
      ...(fond ? { now: `${fond.name} likes you already. One more step${fond.from > game.handNumber ? `, from hand #${fond.from} on` : ''}.`, near: fond.from <= game.handNumber } : {}),
      done: logged('RELATION', (t) => t.includes(` ${you} said and now sees ${you} as a close friend.`)),
    },
  ]);
  const by = gone(target) ? sentHomeBy(game, target) : null;
  const left = seat(target)?.stack ?? 0;
  const short = !gone(target) && left > 0 && left <= (seat(you)?.stack ?? 0) && left <= SHORT * (game.hand?.bigBlind ?? GAME_CONFIG.blindLevels[game.blindLevel]?.bigBlind ?? 0);
  const { best, now: running } = streaks(game.handHistory, you);
  const rival: Rule = {
    id: 'rival', text: owed ? `Send ${target} home, as they did to you` : `Send ${target} home yourself`, did: owed ? `paid ${target} back and sent them home` : `sent ${target} home`,
    hint: 'Win the hand that takes their last chips, before somebody else does.',
    ...(short ? { now: `${target} is down to ${left.toLocaleString('en-US')}, and you have enough to take it all.`, near: true } : {}),
    done: by === you, missed: !!by && by !== you && `${by} got there first.`,
  };
  const cards = pick('cards', [
    {
      id: 'streak', text: `Win ${STREAK} hands in a row`, did: `won ${STREAK} hands in a row`,
      hint: 'A shared pot counts, too.',
      ...(running === STREAK - 1 ? { now: `You won the last ${running}. One more.`, near: true } : {}),
      done: best >= STREAK,
    },
    {
      id: 'steal', text: `Win ${STEAL.toLocaleString('en-US')} or more without a call`, did: 'took a big pot that nobody called',
      hint: 'Bet until everybody folds. What nobody called goes back to you and is not counted.',
      done: wins.some((w) => !w.shown && w.amountWon >= STEAL),
    },
    {
      id: 'nothing', text: 'Win a showdown without even a pair', did: 'won a showdown without even a pair',
      hint: 'A high card has to be enough. Call somebody who is bluffing.',
      done: wins.some((w) => w.shown && /^(10|[2-9JQKA]) High/.test(w.hand ?? '')),
    },
    {
      id: 'bluff', text: 'Win with a bluff and show it', did: 'won with a bluff and showed it',
      hint: 'Bet with nothing until everybody folds. Then press "Show the bluff".',
      done: game.handHistory.some((h) => h.shown?.name === you && h.shown.bluff),
    },
  ]);

  const over = game.status === 'GAME_OVER' || gone(you);
  const ended = gone(you) ? 'You went home first.' : 'The night ended first.';
  return [talk, rival, cards].map(({ done, missed, near, ...dare }): Dare => {
    if (done) return { ...dare, state: 'done' };
    return missed || over ? { ...dare, state: 'missed', why: missed || ended } : { ...dare, ...(near ? { near } : {}), state: 'open' };
  });
}

/** "You sent Mara home and won 3 hands in a row." Null when there is nothing to be proud of. */
export function daresDone(dares: Dare[]): string | null {
  const did = dares.filter((d) => d.state === 'done').map((d) => d.did);
  if (!did.length) return null;
  return `You ${did.length > 1 ? `${did.slice(0, -1).join(', ')} and ${did.at(-1)}` : did[0]}.`;
}
