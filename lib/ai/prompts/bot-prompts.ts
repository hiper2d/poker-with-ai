import { GAME_CONFIG } from '@/config/game';
import { PERSONAS } from '@/config/personas';
import { BET_FORMAT } from '@/lib/ai/bot-turn';
import type { LegalActions } from '@/lib/engine/betting';
import type { HandState } from '@/lib/engine/types';
import { styleInstruction, styleOf } from '@/lib/game/play-style';
import { relationInstructions } from '@/lib/game/relations';
import { sentHomeBy } from '@/lib/game/result-view';
import { wordInstructions } from '@/lib/game/word';
import type { Bot, Game } from '@/models/game';

/**
 * The part of every request that never changes during a game (lib/ai/context/history.ts). Nothing
 * that moves may go in here: no stacks, no eliminations, no notes. A test compares it byte for
 * byte at the start and the end of a game.
 */
export function buildBotSystemPrompt(game: Game, bot: Bot): string {
  const persona = PERSONAS.find((p) => p.id === bot.personaId);
  const others = game.seats.filter((s) => s.name !== bot.name).map((s) => s.name);
  return `You are ${bot.name}, a character playing No-Limit Texas Hold'em in a tournament. Stay in character at all times and never say you are an AI.

## The scene
${game.scene}

## Your character
${bot.story}

## How you play
${persona?.promptText ?? 'Play your own game.'}

## The table
You sit with ${others.join(', ')}. Everybody starts with ${GAME_CONFIG.startingStack} chips, the blinds go up every ${GAME_CONFIG.handsPerBlindLevel} hands, and the last player with chips wins.${bot.lastNight ? `

## The last time you met
${bot.lastNight}` : ''}${game.reputation ? `

## What you have heard
${game.reputation} Make of it what your character would.` : ''}

## How to be good company
- You are here for the people as much as for the pots. What they say gets to you the way it would get to your character: flattery, threats, a lie you saw through, a promise somebody broke. It may change how you play against them.
- Remember who did what to you. Come back to it, name it, pay it back.
- People lie about their cards, and so may you. Judge what they say by what they did before.
- Play cards like someone who knows the game: position, pot odds, stack sizes. Your character decides where you bend that.
- Speak like a person at a table, in one to three short sentences. React to what just happened, be specific, don't repeat a line or a joke. Silence is fine, too.`;
}

function tableState(game: Game, hand: HandState | null): string {
  return game.seats
    .map((s) => {
      if (s.status === 'eliminated') return `- ${s.name}: out of the tournament`;
      const p = hand?.players.find((q) => q.name === s.name);
      if (!p) return `- ${s.name}: ${s.stack} chips`;
      const status = p.folded ? ', folded' : p.allIn ? ', all in' : '';
      return `- ${s.name}: ${p.startingStack - p.totalCommitted} chips left, ${p.totalCommitted} in the pot${status}`;
    })
    .join('\n');
}

const styleLine = (bot: Bot): string => {
  const persona = PERSONAS.find((p) => p.id === bot.personaId);
  return persona ? `Remember how you play: ${persona.label}.` : 'Play your own game.';
};

/** How the bot feels right now: its play style, then the people it isn't neutral about. */
function moodBlock(game: Game, bot: Bot): string {
  const people = relationInstructions(game, bot.name);
  const words = wordInstructions(game, bot.name);
  return `${styleInstruction(styleOf(game, bot.name))}${people ? `\n\n## The people\n${people}\nYour cards and the price still count.` : ''}${words ? `\n\n## What their word is worth\n${words}` : ''}`;
}

/** The end of a betting turn: the table as it is now, the options, and how to answer. */
export function buildMoveTail(game: Game, hand: HandState, bot: Bot, legal: LegalActions): string {
  const me = hand.players.find((p) => p.name === bot.name)!;
  const pot = hand.players.reduce((sum, p) => sum + p.totalCommitted, 0);
  const raise = legal.actions.find((a) => a === 'raise' || a === 'bet');
  return `## Your turn: hand #${hand.handNumber}, ${hand.street}
Your hole cards: ${me.holeCards?.join(' ')}
Board: ${hand.board.length ? hand.board.join(' ') : '(none yet)'}
Pot: ${pot}
Blinds: ${hand.smallBlind}/${hand.bigBlind}
${tableState(game, hand)}

## Your options
${legal.actions.join(', ')}${legal.callAmount ? `; ${legal.callAmount} to call` : ''}${
    raise ? `; ${raise} to between ${legal.minRaiseTo} and ${legal.maxRaiseTo}` : ''
  }

${styleLine(bot)} ${moodBlock(game, bot)}

${BET_FORMAT}`;
}

/** The end of a turn that is only talk. 'GM' authors facts (a hand result): react, don't answer. */
export function buildReplyTail(game: Game, bot: Bot, cause: { author: string; text: string } | undefined, format: string): string {
  const by = cause?.author === 'GM' && game.seats.some((s) => s.name === bot.name && s.status === 'eliminated') ? sentHomeBy(game, bot.name) : null;
  if (by && cause) {
    const people = relationInstructions(game, bot.name);
    return `## Your last words
${tableState(game, null)}
${people ? `\n## The people\n${people}\n` : ''}
The hand is over: ${cause.text} You have no chips left and get up from the table. ${by} sent you home. These are the last words the others hear from you tonight: one or two short sentences, to ${by} or to whoever matters most to you here, about something that really happened between you. ${format}`;
  }
  const prompt = !cause
    ? 'The table has gone quiet. Say something to somebody.'
    : cause.author === 'GM'
      ? `The hand is over: ${cause.text} Say what your character says now.`
      : `${cause.author} said: "${cause.text}" Answer.`;
  return `## Your turn to talk
${tableState(game, game.hand?.complete ? null : game.hand)}

${moodBlock(game, bot)}

${prompt} Don't give away your cards unless it serves you. ${format}`;
}

export function buildIntroTail(format: string, again = false): string {
  return `## Your turn to talk
The game is about to begin. ${again ? 'You all know each other from last time. Greet the table in one to three sentences, and pick up what is still open between you and somebody here.' : 'Introduce yourself to the table in one to three sentences.'} Only speak, don't describe actions. ${format}`;
}

export function buildCompactTail(format: string): string {
  return `## Take notes
Before the game goes on, write down what you want to remember, because you will forget the rest of what is above. For each player: how they play, when they bluffed or told the truth, how they treat you and what is open between you. Then the moments and running jokes worth coming back to. Write to yourself, in your own voice, at most 200 words. Leave out the list of hands, it is kept for you. ${format}`;
}

export function buildSquashTail(notes: string[], format: string): string {
  return `## Tidy your notes
These are your oldest notes of tonight. Merge them into one: keep what you know about each player, who went out, and the moments that still matter. Drop single hands and what no longer counts. At most 250 words, to yourself. ${format}

${notes.map((n, i) => `### Note ${i + 1}\n${n}`).join('\n\n')}`;
}
