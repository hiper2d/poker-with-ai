/**
 * Play styles: how a bot is playing right now, on top of its character (docs/redesign.md).
 * Pure. Game events move a bot one step at a time, and the reason is always written in the log.
 *
 * Being up or down shows in both directions: a big loss makes hot characters reckless and careful
 * ones scared, a big win makes anybody bold. Both ends are weaknesses a player can use. They wear
 * off, so a table can't get stuck there.
 */
import type { ActionType, HandResult, HandState } from '@/lib/engine/types';
import type { Bot, Game } from '@/models/game';

export const PLAY_STYLES = ['scared', 'cautious', 'steady', 'bold', 'reckless'] as const;
export type PlayStyle = (typeof PLAY_STYLES)[number];

export interface PlayStyleState {
  style: PlayStyle;
  /** The hand after which it became this. */
  since: number;
  /** Why: a whole sentence. The player reads it on the seat. */
  reason?: string;
  /** The last hand in which words moved it (lib/game/talk.ts allows one step per hand). */
  talk?: number;
  /** The player's words did this, and the table has said so when it showed in a move. */
  shown?: boolean;
}

export interface StyleChange extends PlayStyleState {
  name: string;
  text: string;
}

const RULES = {
  /** A result counts as big from this share of the stack and this many big blinds. */
  bigShare: 0.1,
  bigBlinds: 5,
  /** Hands until an extreme style, or a milder one, moves one step back to steady. */
  extremeHands: 3,
  mildHands: 8,
};

/** Characters who answer a loss with more chips. The others pull back. */
export const HOT_PERSONAS = ['maniac', 'calling-station', 'shark'];

const PLAY: Record<PlayStyle, string> = {
  scared:
    'You are scared tonight. You see monsters everywhere: fold all but strong hands, check when you could bet, and give up when somebody leans on you.',
  cautious: 'You are cautious right now. You want a good reason for every chip, and big bets make you think twice.',
  steady: 'You are steady right now. You play your normal game.',
  bold: 'You are bold right now. You feel ahead of these people: play more hands, bet bigger, and try a bluff when somebody looks weak.',
  reckless:
    'You are reckless right now. You want your chips back or the whole table on its knees: play far too many hands, raise when you should call, and refuse to be pushed out.',
};

/** What it means for the player, for the seat dialog. */
export const STYLE_MEANS: Record<PlayStyle, string> = {
  scared: 'Folds when pushed. A good time to bluff.',
  cautious: 'Thinks twice about big bets.',
  steady: 'Plays their normal game.',
  bold: 'Plays more hands, bets bigger and bluffs more.',
  reckless: 'Plays nearly anything and hates to fold. Wait for a good hand.',
};

export const STYLE_REASON_MAX_LENGTH = 200;

/** The styles that story generation picked. Anything it made up is steady. */
export function startingStyles(
  characters: { name: string; playStyle?: string; playStyleReason?: string }[],
): Record<string, PlayStyleState> {
  return Object.fromEntries(
    characters.map((c) => {
      const style = PLAY_STYLES.find((s) => s === c.playStyle?.trim().toLowerCase());
      const reason = style && c.playStyleReason?.trim().slice(0, STYLE_REASON_MAX_LENGTH);
      return [c.name, { style: style ?? 'steady', since: 0, ...(reason ? { reason } : {}) }];
    }),
  );
}

export const styleOf = (game: Pick<Game, 'playStyles'>, name: string): PlayStyle =>
  game.playStyles?.[name]?.style ?? 'steady';

export const styleInstruction = (style: PlayStyle): string => PLAY[style];

export const stepStyle = (style: PlayStyle, by: number): PlayStyle =>
  PLAY_STYLES[Math.min(Math.max(PLAY_STYLES.indexOf(style) + by, 0), PLAY_STYLES.length - 1)];

/** What a settled hand does to the bots who are still in. At most one step for each. */
export function styleChanges(
  game: Pick<Game, 'playStyles' | 'seats' | 'handNumber'> & { bots: Pick<Bot, 'name' | 'personaId'>[] },
  hand: Pick<HandState, 'players' | 'bigBlind'>,
  result: Pick<HandResult, 'stackDeltas'>,
): StyleChange[] {
  const changes: StyleChange[] = [];
  for (const bot of game.bots) {
    if (game.seats.find((s) => s.name === bot.name)?.status !== 'active') continue;
    const player = hand.players.find((p) => p.name === bot.name);
    const delta = result.stackDeltas[bot.name] ?? 0;
    const style = styleOf(game, bot.name);
    const since = game.playStyles?.[bot.name]?.since ?? 0;
    const big =
      !!player &&
      Math.abs(delta) >= hand.bigBlind * RULES.bigBlinds &&
      Math.abs(delta) >= player.startingStack * RULES.bigShare;

    let next = style;
    let reason = '';
    if (big && delta < 0) {
      next = stepStyle(style, HOT_PERSONAS.includes(bot.personaId) ? 1 : -1);
      reason = `lost ${Math.abs(delta).toLocaleString('en-US')}`;
    } else if (big) {
      // Winning makes nobody reckless, and who was reckless has won the chips back and is only bold.
      next = style === 'bold' || style === 'reckless' ? 'bold' : stepStyle(style, 1);
      reason = `came out ${delta.toLocaleString('en-US')} ahead`;
    } else if (style !== 'steady') {
      const extreme = style === 'scared' || style === 'reckless';
      if (game.handNumber - since >= (extreme ? RULES.extremeHands : RULES.mildHands)) {
        next = stepStyle(style, PLAY_STYLES.indexOf(style) > 2 ? -1 : 1);
        reason = 'calmed down';
      }
    }
    if (next === style) continue;
    changes.push({
      name: bot.name,
      style: next,
      since: game.handNumber,
      reason: `${bot.name} ${reason} in hand #${game.handNumber}.`,
      text:
        reason !== 'calmed down'
          ? `${bot.name} ${reason} and is ${next} now.`
          : next === 'steady'
            ? `${bot.name} plays a steady game again.`
            : `${bot.name} calmed down a little, but is still ${next}.`,
    });
  }
  return changes;
}

/** The moves in which a style shows. A steady player's moves say nothing. */
const SHOWS_IN: Record<PlayStyle, Partial<Record<ActionType, string>>> = {
  scared: { fold: 'folds' },
  cautious: { fold: 'folds' },
  steady: {},
  bold: { bet: 'bets', raise: 'raises' },
  reckless: { bet: 'bets', raise: 'raises', call: 'calls' },
};

/**
 * Who of these people brought a character to where it is, by the sentence their words (lib/game/talk.ts) or the bluff
 * they showed (lib/game/show.ts) left as the reason. Only when it points the same way: whoever scared a reckless
 * character has made it bold, and it is bold in spite of them.
 */
export function drivenBy(state: PlayStyleState | undefined, name: string, people: string[]): string | undefined {
  const reason = state?.reason;
  if (!state || !reason) return undefined;
  const at = PLAY_STYLES.indexOf(state.style) - 2;
  return people.find((p) => {
    const up = [`${p} got under ${name}'s skin`, `${p} gave ${name} courage`, `${name} folded to ${p}'s bluff`];
    const down = [`${p} made ${name} nervous`, `${name} saw how strong ${p} was`];
    return (at > 0 ? up : at < 0 ? down : []).some((words) => reason.startsWith(words));
  });
}

/** Such a move's line in the log, as `wordsShow` writes it. */
export const isWordsShowing = (m: { messageType: string; msg: unknown }): boolean =>
  m.messageType === 'PLAY_STYLE' && typeof m.msg === 'string' && /^\S.* is \w+ and .+, because /.test(m.msg);

/**
 * The first move that fits a style the player talked a bot into. Once per change, so that the player
 * sees what their words did. The style itself stays as it is.
 */
export function wordsShow(game: Pick<Game, 'playStyles' | 'seats'>, name: string, move: ActionType, { amount, allIn = false }: { amount?: number; allIn?: boolean } = {}): StyleChange[] {
  const state = game.playStyles?.[name];
  const did = state && SHOWS_IN[state.style][move];
  // It is the headline over the move itself, so it has to say how much somebody now has to answer.
  const chips = amount && (move === 'bet' || move === 'raise') ? `${move === 'raise' ? ' to' : ''} ${amount.toLocaleString('en-US')}` : '';
  const reason = state?.reason ?? '';
  if (!did || state.shown || state.talk !== state.since || !drivenBy(state, name, game.seats.filter((s) => s.isHuman || s.isGuest).map((s) => s.name))) return [];
  const why = reason.replace(/ in hand #\d+\.$/, '');
  return [{ ...state, name, shown: true, text: `${name} is ${state.style} and ${did}${chips}${allIn ? ', all in' : ''}, because ${why}.` }];
}
