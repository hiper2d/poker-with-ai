import { describe, expect, it } from 'vitest';
import { buildBotSystemPrompt } from '@/lib/ai/prompts/bot-prompts';
import { startingStyles, styleChanges, styleOf, type PlayStyle } from './play-style';
import { gameWith } from './test-fixtures';

const table = (style: PlayStyle, personaId: string, since = 0, handNumber = 4) => {
  const game = gameWith({ handNumber, playStyles: { Vex: { style, since } } });
  game.bots[0].personaId = personaId;
  return game;
};
const hand = (startingStack = 10_000) => ({
  bigBlind: 100,
  players: [
    { name: 'Vex', holeCards: null, startingStack, streetCommitted: 0, totalCommitted: 0, folded: false, allIn: false },
  ],
});
const after = (game: ReturnType<typeof table>, delta: number) =>
  styleChanges(game, hand(), { stackDeltas: { Vex: delta, Mara: -delta } });

describe('play styles', () => {
  it('a big loss heats up a hot character and scares a careful one', () => {
    expect(after(table('steady', 'maniac'), -3_000)[0]).toMatchObject({ style: 'bold', since: 4 });
    expect(after(table('steady', 'rock'), -3_000)[0]).toMatchObject({ style: 'cautious' });
    expect(after(table('steady', 'rock'), -3_000)[0].text).toBe('Vex lost 3,000 and is cautious now.');
  });

  it('a big win makes bold, but never reckless', () => {
    expect(after(table('steady', 'rock'), 3_000)[0].style).toBe('bold');
    expect(after(table('scared', 'rock'), 3_000)[0].style).toBe('cautious');
    expect(after(table('bold', 'rock', 4), 3_000)).toEqual([]);
    expect(after(table('reckless', 'maniac', 4), 3_000)).toEqual([]);
  });

  it('stops at the ends, and small hands change nothing', () => {
    expect(after(table('reckless', 'maniac', 4), -3_000)).toEqual([]);
    expect(after(table('steady', 'maniac'), -400)).toEqual([]);
  });

  it('wears off, the extremes sooner', () => {
    expect(after(table('scared', 'rock', 1), 0)[0].style).toBe('cautious');
    expect(after(table('bold', 'rock', 1), 0)).toEqual([]);
    expect(after(table('bold', 'rock', 1, 7), 0)[0].style).toBe('steady');
  });

  it('leaves out who has left the table, and old tables are steady', () => {
    expect(after(table('steady', 'rock'), 3_000).map((c) => c.name)).toEqual(['Vex']); // Mara is out
    expect(styleOf(gameWith({}), 'Vex')).toBe('steady');
  });

  it('starts with what the story says, and with steady when that makes no sense', () => {
    const start = startingStyles([
      { name: 'Vex', playStyle: ' Bold', playStyleReason: 'Vex just sold his boat.' },
      { name: 'Mara', playStyle: 'furious', playStyleReason: 'Mara is angry.' },
      { name: 'Paul' },
    ]);
    expect(start).toEqual({
      Vex: { style: 'bold', since: 0, reason: 'Vex just sold his boat.' },
      Mara: { style: 'steady', since: 0 },
      Paul: { style: 'steady', since: 0 },
    });
  });

  it('never reaches the part of the prompt that must not change', () => {
    const calm = table('steady', 'rock');
    const scared = table('scared', 'rock');
    expect(buildBotSystemPrompt(scared, scared.bots[0])).toBe(buildBotSystemPrompt(calm, calm.bots[0]));
  });
});
