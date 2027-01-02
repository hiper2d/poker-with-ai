import { describe, expect, it } from 'vitest';
import { buildBotSystemPrompt } from '@/lib/ai/prompts/bot-prompts';
import { isWordsShowing, startingStyles, styleChanges, styleOf, wordsShow, type PlayStyle } from './play-style';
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
    // Two big wins in a row and still beside themselves: a stranger found that fake.
    expect(after(table('reckless', 'maniac', 4), 3_000)[0]).toMatchObject({ style: 'bold', text: 'Vex came out 3,000 ahead and is bold now.' });
  });

  it('stops at the ends, and small hands change nothing', () => {
    expect(after(table('reckless', 'maniac', 4), -3_000)).toEqual([]);
    expect(after(table('steady', 'maniac'), -400)).toEqual([]);
  });

  it('wears off, the extremes sooner', () => {
    expect(after(table('scared', 'rock', 1), 0)[0].style).toBe('cautious');
    expect(after(table('bold', 'rock', 1), 0)).toEqual([]);
    expect(after(table('bold', 'rock', 1, 8), 0)).toEqual([]);
    expect(after(table('bold', 'rock', 1, 9), 0)[0].style).toBe('steady');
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

describe('words that show in a move', () => {
  const talked = (over = {}) =>
    gameWith({ playStyles: { Vex: { style: 'reckless', since: 4, talk: 4, reason: "Paul got under Vex's skin in hand #4.", ...over } } });

  it('says it with the first move that fits', () => {
    expect(wordsShow(talked(), 'Vex', 'raise')).toMatchObject([
      { name: 'Vex', style: 'reckless', since: 4, shown: true, text: "Vex is reckless and raises, because Paul got under Vex's skin." },
    ]);
    expect(isWordsShowing({ messageType: 'PLAY_STYLE', msg: wordsShow(talked(), 'Vex', 'raise')[0].text })).toBe(true);
    expect(isWordsShowing({ messageType: 'PLAY_STYLE', msg: "Paul got under Vex's skin: Vex is bold now." })).toBe(false);
    const text = (move: 'raise' | 'bet' | 'call', how: { amount?: number; allIn?: boolean }) => wordsShow(talked(), 'Vex', move, how)[0].text.replace(/, because .*/, '');
    expect([text('raise', { amount: 600 }), text('raise', { amount: 7_700, allIn: true }), text('bet', { amount: 300 }), text('call', { allIn: true })]).toEqual([
      'Vex is reckless and raises to 600', 'Vex is reckless and raises to 7,700, all in', 'Vex is reckless and bets 300', 'Vex is reckless and calls, all in']);
    expect(isWordsShowing({ messageType: 'PLAY_STYLE', msg: wordsShow(talked(), 'Vex', 'raise', { amount: 7_700, allIn: true })[0].text })).toBe(true);
    expect(wordsShow(talked(), 'Vex', 'fold')).toEqual([]);
    expect(wordsShow(talked({ style: 'scared', reason: 'Paul made Vex nervous in hand #4.' }), 'Vex', 'fold')).toHaveLength(1);
  });

  it('never for words that pushed the other way', () => {
    const now = (style: PlayStyle, reason: string) => wordsShow(talked({ style, reason }), 'Vex', style === 'bold' ? 'raise' : 'fold');
    // Reckless before, and bold in spite of them.
    expect(now('bold', 'Paul made Vex nervous in hand #4.')).toEqual([]);
    expect(now('bold', 'Paul talked Vex down in hand #4.')).toEqual([]);
    expect(now('cautious', "Paul got under Vex's skin in hand #4.")).toEqual([]);
    expect(now('bold', 'Paul gave Vex courage in hand #4.')).toHaveLength(1);
    expect(now('cautious', 'Paul made Vex nervous in hand #4.')).toHaveLength(1);
  });

  it('only once, and only for what the player said', () => {
    expect(wordsShow(talked({ shown: true }), 'Vex', 'raise')).toEqual([]);
    expect(wordsShow(talked({ reason: "Mara got under Vex's skin in hand #4." }), 'Vex', 'raise')).toEqual([]);
    expect(wordsShow(talked({ since: 6, reason: 'Vex calmed down in hand #6.' }), 'Vex', 'raise')).toEqual([]);
    expect(wordsShow(gameWith({}), 'Vex', 'raise')).toEqual([]);
  });
});
