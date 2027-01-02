import { describe, expect, it } from 'vitest';
import { asFarAsItGoes, heardEnough, readAnswers, talkCase, talkChanges, type Nudge, tooEarly } from './talk';
import type { PlayStyle } from './play-style';
import { gameWith, msg } from './test-fixtures';

const three = (over: Parameters<typeof gameWith>[0] = {}) => {
  const game = gameWith(over);
  game.seats[2] = { ...game.seats[2], status: 'active', stack: 5_000 };
  return game;
};
const says = (text: string, author = 'Paul') => msg(9, author === 'Paul' ? 'HUMAN_PLAYER_MESSAGE' : 'TABLE_TALK', text, author, 4);
const answer = (choice: string, probability = 0.9) => ({ choice, probabilities: { [choice]: probability }, confidence: probability });
const styled = (style: PlayStyle, push: NonNullable<Nudge['style']>['push']) =>
  talkChanges(gameWith({ playStyles: { Vex: { style, since: 1 } } }), [{ listener: 'Vex', speaker: 'Paul', style: { push, probability: 0.9 } }]).styles[0]?.style;

describe('what is asked', () => {
  it('two questions for everybody who hears somebody else, and none about people who are out', () => {
    expect(talkCase(three(), [says('Hello')], [])!.pairs.map((p) => p.listener)).toEqual(['Vex', 'Mara']);
    expect(talkCase(gameWith({}), [says('Hello')], [])!.pairs.map((p) => p.listener)).toEqual(['Vex']);
    const both = talkCase(three(), [says('Ha', 'Vex'), says('Hm', 'Mara')], [])!;
    expect(both.pairs.map((p) => `${p.speaker} to ${p.listener}`)).toEqual(['Mara to Vex', 'Vex to Mara']);
    expect(Object.keys(both.questions)).toHaveLength(4);
  });

  it('nothing when nobody spoke to a bot', () => {
    expect(talkCase(gameWith({}), [says('Alone', 'Vex')], [])).toBeNull();
    expect(talkCase(three(), [], [says('Old')])).toBeNull();
  });

  it('carries no cards', () => {
    const game = three();
    const secret = { name: 'Vex', holeCards: ['As', 'Kd'], startingStack: 1, streetCommitted: 0, totalCommitted: 0, folded: false, allIn: false };
    game.hand = { players: [secret], deck: ['2c'] } as unknown as NonNullable<typeof game.hand>;
    expect(JSON.stringify(talkCase(game, [says('Hello')], [])!.evidence)).not.toMatch(/As|Kd|2c/);
  });
});

describe('what is made of the answers', () => {
  const { pairs } = talkCase(gameWith({}), [says('You coward')], [])!;

  it('only sure answers count', () => {
    expect(readAnswers(pairs, { style_0_0: answer('provokes'), relation_0_0: answer('colder', 0.5) })).toEqual([
      { listener: 'Vex', speaker: 'Paul', style: { push: 'provokes', probability: 0.9 } },
    ]);
    expect(readAnswers(pairs, { style_0_0: answer('nothing'), relation_0_0: undefined })).toEqual([]);
    expect(readAnswers(pairs, { style_0_0: answer('invented') })).toEqual([]);
  });

  it('one step in the direction of the words', () => {
    expect(styled('steady', 'provokes')).toBe('bold');
    expect(styled('bold', 'provokes')).toBe('reckless');
    expect(styled('steady', 'frightens')).toBe('cautious');
    expect(styled('reckless', 'calms')).toBe('bold');
    expect(styled('scared', 'calms')).toBe('cautious');
    expect(styled('steady', 'calms')).toBeUndefined();
    expect(styled('bold', 'encourages')).toBeUndefined();
    expect(styled('scared', 'encourages')).toBe('cautious');
  });

  it('says why', () => {
    const { styles, relations } = talkChanges(gameWith({}), [
      { listener: 'Vex', speaker: 'Paul', style: { push: 'provokes', probability: 0.9 }, relation: 'colder' },
    ]);
    expect(styles[0]).toMatchObject({ text: "Paul got under Vex's skin: Vex is bold now.", reason: "Paul got under Vex's skin in hand #4.", talk: 4 });
    expect(relations[0].text).toBe("Vex didn't like what Paul said and now dislikes Paul.");
  });

  it('says what is over on the way back to the middle', () => {
    const { styles, relations } = talkChanges(
      gameWith({ playStyles: { Vex: { style: 'cautious', since: 1 } }, relations: { Vex: { Paul: { relation: 'likes', since: 1 } } } }),
      [{ listener: 'Vex', speaker: 'Paul', style: { push: 'provokes', probability: 0.9 }, relation: 'colder' }],
    );
    expect(styles[0].text).toBe("Paul got under Vex's skin: Vex is no longer cautious.");
    expect(relations[0].text).toBe("Vex didn't like what Paul said and no longer likes Paul.");
    // The seat card has only the reason, beside "Playing steady".
    expect(styles[0].reason).toBe("Paul got under Vex's skin in hand #4: Vex is no longer cautious.");
    expect(relations[0].reason).toBe("Vex didn't like what Paul said in hand #4 and no longer likes Paul.");
    const softer = talkChanges(gameWith({ relations: { Vex: { Paul: { relation: 'hates', since: 1 } } } }), [
      { listener: 'Vex', speaker: 'Paul', relation: 'warmer' },
    ]);
    expect(softer.relations[0].text).toBe('Vex liked what Paul said and no longer hates Paul.');
  });

  it('once per hand, and the clearest words win', () => {
    const nudge: Nudge = { listener: 'Vex', speaker: 'Paul', style: { push: 'provokes', probability: 0.7 }, relation: 'colder' };
    const done = gameWith({
      playStyles: { Vex: { style: 'bold', since: 4, talk: 4 } },
      relations: { Vex: { Paul: { relation: 'dislikes', since: 4, talk: 4 } } },
    });
    expect(talkChanges(done, [nudge])).toEqual({ styles: [], relations: [] });
    expect(heardEnough(done, [nudge])).toEqual(['Vex']);
    expect(heardEnough(gameWith({}), [nudge])).toEqual([]);
    done.handNumber = 5;
    expect(talkChanges(done, [nudge]).relations[0].relation).toBe('hates');
    const two = talkChanges(three(), [nudge, { listener: 'Vex', speaker: 'Mara', style: { push: 'frightens', probability: 0.95 } }]);
    expect(two.styles.map((s) => s.style)).toEqual(['cautious']);
  });
});

it('tells who cannot be pushed any further', () => {
  const nudge: Nudge = { listener: 'Vex', speaker: 'Paul', style: { push: 'provokes', probability: 0.9 }, relation: 'colder' };
  const at = (style: PlayStyle, relation: 'dislikes' | 'hates', talk?: number) =>
    gameWith({ playStyles: { Vex: { style, since: 1, talk } }, relations: { Vex: { Paul: { relation, since: 1 } } } });
  expect(asFarAsItGoes(at('reckless', 'hates'), [nudge])).toEqual(['Vex']);
  expect(asFarAsItGoes(at('reckless', 'dislikes'), [nudge])).toEqual([]);
  expect(asFarAsItGoes(at('bold', 'hates'), [nudge])).toEqual([]);
  // Moved in this hand already: that has its own line.
  expect(asFarAsItGoes(at('reckless', 'hates', 4), [nudge])).toEqual([]);
  expect(asFarAsItGoes(gameWith({}), [])).toEqual([]);
});

describe('a close friendship', () => {
  it('takes more than one kind word, also when the story began with a friend', () => {
    const kind: Nudge = { listener: 'Vex', speaker: 'Paul', relation: 'warmer' };
    const at = (handNumber: number, since: number) => gameWith({ handNumber, relations: { Vex: { Paul: { relation: 'likes', since } } } });
    expect(talkChanges(at(1, 0), [kind]).relations).toEqual([]);
    expect(tooEarly(at(1, 0), [kind])).toEqual(['Vex']);
    // They did hear it, so it isn't as far as words go.
    expect(asFarAsItGoes(at(1, 0), [kind])).toEqual([]);
    expect(talkChanges(at(3, 0), [kind]).relations[0].relation).toBe('close friend');
    expect(tooEarly(at(3, 0), [kind])).toEqual([]);
    expect(talkChanges(at(6, 4), [kind]).relations).toEqual([]);
    expect(talkChanges(at(7, 4), [kind]).relations[0].relation).toBe('close friend');
    // Unkind words work at once.
    expect(talkChanges(at(5, 4), [{ ...kind, relation: 'colder' }]).relations[0].relation).toBe('neutral');
  });
});
