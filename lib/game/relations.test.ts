import { describe, expect, it } from 'vitest';
import { buildBotSystemPrompt } from '@/lib/ai/prompts/bot-prompts';
import { relationChanges, relationInstructions, relationOf, startingRelations, type Relation } from './relations';
import { gameWith } from './test-fixtures';

/** Paul (human), Vex and Mara, all at the table. */
const table = (relations: Record<string, Record<string, Relation>> = {}) => {
  const game = gameWith({
    handNumber: 4,
    relations: Object.fromEntries(
      Object.entries(relations).map(([from, to]) => [
        from,
        Object.fromEntries(Object.entries(to).map(([name, relation]) => [name, { relation, since: 1 }])),
      ]),
    ),
  });
  game.seats[2] = { ...game.seats[2], status: 'active', stack: 10_000 };
  return game;
};
const player = (name: string) => ({
  name, holeCards: null, startingStack: 9_000, streetCommitted: 0, totalCommitted: 0, folded: false, allIn: false,
});
const hand = { bigBlind: 100, players: ['Paul', 'Vex', 'Mara'].map(player) };
const paulWins = (vex: number, mara = 0) => ({
  winners: [{ name: 'Paul', amountWon: 5_000 }],
  stackDeltas: { Paul: -vex - mara, Vex: vex, Mara: mara },
});

describe('relations', () => {
  it('a painful pot is held against its winner, a smaller one is not', () => {
    const [change, ...others] = relationChanges(table(), hand, paulWins(-3_000));
    expect(others).toEqual([]);
    expect(change).toMatchObject({ name: 'Vex', toward: 'Paul', relation: 'dislikes', since: 4 });
    expect(change.text).toBe('Vex lost 3,000 to Paul and now dislikes Paul.');
    expect(relationChanges(table(), hand, paulWins(-2_900))).toEqual([]);
  });

  it('losing chips alone makes nobody hate', () => {
    expect(relationChanges(table({ Vex: { Paul: 'dislikes' } }), hand, paulWins(-5_000))).toEqual([]);
    expect(relationChanges(table({ Vex: { Paul: 'close friend' } }), hand, paulWins(-5_000))[0].relation).toBe('likes');
  });

  it('who sends somebody home makes friends and enemies', () => {
    const out = (feeling: Relation) => {
      const game = table({ Vex: { Mara: feeling, Paul: 'dislikes' } });
      game.seats[2] = { ...game.seats[2], status: 'eliminated', eliminatedInHand: 4 };
      return relationChanges(game, hand, paulWins(0, -9_000)).map((c) => `${c.name} ${c.relation}`);
    };
    expect(out('hates')).toEqual(['Vex neutral']);
    expect(out('likes')).toEqual(['Vex hates']);
    expect(out('neutral')).toEqual([]); // and Mara, who is out, feels nothing any more
  });

  it('starts with what the story says, without people and feelings that do not exist', () => {
    const start = startingRelations(
      [
        {
          name: 'Vex',
          relations: [
            { toward: 'paul', relation: ' Likes', reason: 'Paul lent Vex a coat.' },
            { toward: 'Vex', relation: 'hates', reason: '' },
            { toward: 'Nobody', relation: 'hates', reason: '' },
            { toward: 'Mara', relation: 'adores', reason: '' },
          ],
        },
        { name: 'Mara' },
      ],
      'Paul',
    );
    expect(start).toEqual({ Vex: { Paul: { relation: 'likes', since: 0, reason: 'Paul lent Vex a coat.' } }, Mara: {} });
  });

  it('tells the bot only about people who are still there and not neutral', () => {
    const game = table({ Vex: { Paul: 'hates', Mara: 'likes' } });
    expect(relationInstructions(game, 'Vex').split('\n')).toHaveLength(2);
    game.seats[2].status = 'eliminated';
    expect(relationInstructions(game, 'Vex')).toMatch(/^- You hate Paul\./);
    expect(relationInstructions(table(), 'Vex')).toBe('');
    expect(relationOf(gameWith({}), 'Vex', 'Paul')).toBe('neutral');
  });

  it('never reaches the part of the prompt that must not change', () => {
    const [calm, angry] = [table(), table({ Vex: { Paul: 'hates' } })];
    expect(buildBotSystemPrompt(angry, angry.bots[0])).toBe(buildBotSystemPrompt(calm, calm.bots[0]));
  });
});
