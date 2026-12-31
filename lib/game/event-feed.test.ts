import { describe, expect, it } from 'vitest';
import { eventFeed, isBigMoment, withSuits } from './event-feed';
import { gameWith, msg } from './test-fixtures';

const game = gameWith({
  handHistory: [{ handNumber: 1, winners: [{ name: 'Paul', amountWon: 900 }], potSize: 900, board: [], keyActions: '', eliminated: ['Mara'] }],
});
const act = (n: number, who: string, did: string) => msg(n, 'GAME_ACTION', `${who} ${did}`, who);

describe('eventFeed', () => {
  it('puts the moves of a street in one paragraph', () => {
    const feed = eventFeed(game, [
      msg(1, 'GAME_ACTION', 'Hand #1: blinds 50/100.', 'GM'),
      act(2, 'Vex', 'folds.'), act(3, 'Mara', 'folds.'), act(4, 'Zed', 'folds.'), act(5, 'Paul', 'raises to 1,300.'), act(6, 'Lou', 'calls.'),
      msg(7, 'BOARD', 'Flop: 9s Th 7d. Turn: Ac.', 'GM'),
      act(8, 'Lou', 'checks.'),
    ], true);
    expect(feed).toMatchObject([
      { kind: 'deal', hand: 1, text: 'Blinds 50/100.', raised: false },
      { kind: 'moves', text: 'Vex, Mara and Zed fold. Paul raises to 1,300. Lou calls.' },
      { kind: 'board', streets: [{ name: 'Flop', cards: ['9s', 'Th', '7d'] }, { name: 'Turn', cards: ['Ac'] }] },
      { kind: 'moves', text: 'Lou checks.' },
    ]);
  });

  it('tells a raising war in one sentence', () => {
    const war = [act(1, 'Paul', 'bets 200.'), act(2, 'Vex', 'raises to 800.'), act(3, 'Mara', 'raises to 1,600.'), act(4, 'Vex', 'raises to 3,200.'), act(5, 'Paul', 'folds.'), act(6, 'Mara', 'calls.')];
    expect(eventFeed(game, war, true)).toMatchObject([
      { kind: 'moves', text: 'Paul bets 200. Vex raises to 800, Mara to 1,600, Vex to 3,200. Paul folds. Mara calls.' },
    ]);
  });

  it('keeps the order when somebody talks in between', () => {
    const feed = eventFeed(game, [act(1, 'Vex', 'checks.'), msg(2, 'TABLE_TALK', 'Hm.'), act(3, 'Mara', 'checks.')], true);
    expect(feed.map((i) => i.kind)).toEqual(['moves', 'message', 'moves']);
  });

  it('lets an all-in and a result stand out', () => {
    const allIn = act(1, 'Vex', 'calls and is all in.');
    const result = msg(2, 'HAND_RESULT', 'Paul wins 900. Mara is out.', 'GM');
    expect(eventFeed(game, [allIn, result], true)).toMatchObject([
      { kind: 'allIn', text: 'Vex calls and is all in.' },
      { kind: 'result', result: { title: 'You win 900', out: ['Mara'] } },
    ]);
    expect([allIn, result, act(3, 'Vex', 'checks.')].map(isBigMoment)).toEqual([true, true, false]);
  });

  it('says blinds that go up, and falls back to the log when a hand has no record', () => {
    expect(eventFeed(game, [
      msg(1, 'GAME_ACTION', 'Hand #9: the blinds go up to 100/200.', 'GM', 9),
      msg(2, 'HAND_RESULT', 'Vex wins 5 with a Pair (As Td).', 'GM', 9),
    ], true)).toMatchObject([
      { kind: 'deal', text: 'The blinds go up to 100/200.', raised: true },
      { kind: 'result', result: { title: 'Vex wins 5 with a Pair (A♠ 10♦).' } },
    ]);
  });

  it('never shows how the table works inside, and only talk when events are off', () => {
    const log = [msg(1, 'GM_ROUTER_SELECTION', 'x'), msg(2, 'COMPACTION', 'x'), act(3, 'Vex', 'checks.'), msg(4, 'BOT_ANSWER', 'Hi.'), msg(5, 'PLAY_STYLE', 'y')];
    expect(eventFeed(game, log, true)).toHaveLength(3);
    expect(eventFeed(game, log, false).map((i) => i.id.slice(0, 6))).toEqual(['000004', '000005']);
  });

  it('leaves ordinary words in brackets alone', () => {
    expect(withSuits('Vex (As usual) shows (As Kd)')).toBe('Vex (As usual) shows (A♠ K♦)');
  });
});
