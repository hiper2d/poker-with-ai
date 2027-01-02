/**
 * The same characters, another night. Pure: what a finished game hands to the next one.
 *
 * Everybody starts with full stacks again, but nobody starts from nothing: relations stay, whoever
 * was sent home holds it against the one who did it, and each bot knows how the last night went.
 * People who joined are not in it. They come back with an invite.
 */
import { GAME_CONFIG } from '@/config/game';
import { HOT_PERSONAS, type PlayStyleState } from '@/lib/game/play-style';
import { relationOf, stepRelation, type RelationState } from '@/lib/game/relations';
import { finalPlace, ordinal, sentHomeBy } from '@/lib/game/result-view';
import { learnedLooks } from '@/lib/game/signs';
import { nightsWon, seriesLine } from '@/lib/game/series';
import { trustOf, wordOf } from '@/lib/game/word';
import type { Bot, Game, Seat } from '@/models/game';

/** Of a bot's own newest note. It is part of every request of the next game. */
const NOTE_MAX_LENGTH = 1500;

export interface Rematch {
  seats: Seat[];
  bots: Bot[];
  playStyles: Record<string, PlayStyleState>;
  relations: Record<string, Record<string, RelationState>>;
  night: number;
  /** The score so far. */
  nightsWon: Record<string, number>;
  /** Nobody changes their signs overnight, and the host remembers what they meant. */
  signs?: Game['signs'];
  looks?: Game['looks'];
  /** Nor do the characters forget whether the host's word was good. */
  wordBefore?: Game['wordBefore'];
  /** The character who sent this player home, if one did. The new night dares them to return it. */
  rival?: string;
  /** The first line of the new talk. */
  story: string;
  /** Portraits move with their people: the old seat of every new one. */
  oldSeats: number[];
}

/** Why there can be no rematch, in words for the player. Null when there can. */
export function rematchProblem(game: Pick<Game, 'status' | 'seats' | 'bots'>): string | null {
  if (game.status !== 'GAME_OVER') return 'This night is not over yet.';
  if (!game.bots.length) return 'None of the characters is left at this table. Open a new one.';
  return null;
}

/** "in hand #7" would mean a hand of the new game, and "last time" is true for one night only. */
const lastTime = (reason: string): string => reason.replace(/ last time\.$/, ' on an earlier night.').replace(/ in hand #\d+\.$/, ' last time.');

function lastNight(game: Game, bot: Bot): string {
  const place = finalPlace(game, bot.name);
  const by = sentHomeBy(game, bot.name);
  const winner = game.seats.find((s) => s.status === 'active')?.name;
  const sent = game.seats.filter((s) => s.name !== bot.name && s.status === 'eliminated' && sentHomeBy(game, s.name) === bot.name).map((s) => s.name);
  const note = bot.summaries.at(-1)?.slice(0, NOTE_MAX_LENGTH);
  return [
    `You have all played each other before. ${winner === bot.name ? 'You won that night.' : `${winner} won that night. You came in ${ordinal(place ?? game.seats.length)}${by ? `, and ${by} sent you home` : ''}.`}`,
    (game.night ?? 1) > 1 ? seriesLine(game) ?? '' : '',
    sent.length ? `You sent home: ${sent.join(', ')}.` : '',
    note ? `From your notes of that night:\n${note}` : '',
  ].filter(Boolean).join('\n');
}

export function rematchOf(game: Game, email: string): Rematch {
  const old = game.seats.filter((s) => (s.isHuman ? s.name === game.humanPlayerName : game.bots.some((b) => b.name === s.name)));
  const names = old.map((s) => s.name);
  const winner = game.seats.find((s) => s.status === 'active')!.name;
  const missing = game.seats.length > old.length;
  // Second is no early end, whoever else was there.
  const last = Math.max(3, ...game.seats.map((s) => finalPlace(game, s.name) ?? 0));

  const playStyles = Object.fromEntries(
    game.bots.map((b): [string, PlayStyleState] => {
      if (b.name === winner) return [b.name, { style: 'bold', since: 0, reason: `${b.name} won the last night.` }];
      if (finalPlace(game, b.name) !== last) return [b.name, { style: 'steady', since: 0 }];
      return [b.name, { style: HOT_PERSONAS.includes(b.personaId) ? 'bold' : 'cautious', since: 0, reason: `${b.name} went home early last time.` }];
    }),
  );
  const relations = Object.fromEntries(
    game.bots.map((b) => {
      const by = sentHomeBy(game, b.name);
      const states: Record<string, RelationState> = {};
      for (const toward of names.filter((n) => n !== b.name)) {
        const now = relationOf(game, b.name, toward);
        const next = toward === by ? stepRelation(now, -1) : now;
        if (next === 'neutral') continue;
        const before = game.relations?.[b.name]?.[toward]?.reason;
        const reason = next !== now ? `${toward} sent ${b.name} home last time.` : before && lastTime(before);
        states[toward] = { relation: next, since: 0, ...(reason ? { reason } : {}) };
      }
      return [b.name, states];
    }),
  );
  const night = (game.night ?? 1) + 1;
  const won = nightsWon(game);
  // After one night the winner is the whole score.
  const score = night > 2 ? seriesLine(game) : null;
  const by = sentHomeBy(game, game.humanPlayerName);
  const word = wordOf(game, game.humanPlayerName);
  return {
    seats: old.map((s, seatIndex) => ({
      seatIndex, name: s.name, isHuman: s.isHuman, ...(s.isHuman ? { player: email } : {}), stack: GAME_CONFIG.startingStack, status: 'active',
    })),
    bots: game.bots.map((b) => ({ ...b, tokenUsage: undefined, summaries: [], chatWatermark: 0, lastNight: lastNight(game, b) })),
    playStyles,
    relations,
    night,
    nightsWon: won,
    ...(game.signs ? { signs: game.signs, looks: learnedLooks(game, game.humanPlayerName) } : {}),
    ...(trustOf(word) !== 'unknown' ? { wordBefore: { [game.humanPlayerName]: word } } : {}),
    ...(by && game.bots.some((b) => b.name === by) ? { rival: by } : {}),
    story: `Night ${night}. ${winner} won last time${names.includes(winner) ? '' : " and isn't here tonight"}. The same table, ${missing ? 'not everybody is back' : 'the same faces'}, new chips.${score ? ` ${score}` : ''}`,
    oldSeats: old.map((s) => s.seatIndex),
  };
}
