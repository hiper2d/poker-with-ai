import { describe, expect, it } from 'vitest';
import { eventFeed, headline, isBigMoment, newestBanner, withSuits } from './event-feed';
import { gameWith, msg } from './test-fixtures';
import type { Game } from '@/models/game';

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

describe('headline', () => {
  const result = (over: object, text = 'the long line') => {
    const record = { handNumber: 2, winners: [{ name: 'Vex', amountWon: 21_500 }], potSize: 0, board: [], keyActions: '', eliminated: [], ...over };
    return headline(gameWith({ handHistory: [record] }), msg(9, 'HAND_RESULT', text, 'GM', 2));
  };
  const showdown = [{ name: 'Vex', cards: ['Jd', 'Ks'], hand: "Two Pair, J's & 3's" }];

  it('has the news of a result, without what lies on the table', () => {
    expect(result({ showdown, winners: [{ name: 'Vex', amountWon: 21_500, hand: "Two Pair, J's & 3's" }], eliminated: ['Paul'] }))
      .toBe("Vex wins 21,500 with Two Pair, J's & 3's. You are out.");
    expect(result({ winners: [{ name: 'Paul', amountWon: 100 }] })).toBe('You win 100. Everybody else folded.');
    expect(result({ showdown, winners: [{ name: 'Vex', amountWon: 50 }, { name: 'Paul', amountWon: 50 }] })).toBe('Vex 50 · You 50. The pot is shared.');
  });

  it('starts a hand with the blinds, and leaves every other line alone', () => {
    expect(headline(game, msg(1, 'GAME_ACTION', 'Hand #7: blinds 50/100. The small blind has left the table, so nobody posts it.', 'GM'))).toBe('Blinds 50/100.');
    expect(headline(game, msg(1, 'GAME_ACTION', 'Hand #9: the blinds go up to 100/200.', 'GM'))).toBe('The blinds go up to 100/200.');
    expect(headline(game, act(2, 'Vex', 'raises to 900 and is all in.'))).toBe('Vex raises to 900 and is all in.');
    // A result whose hand is no longer known.
    expect(headline(game, msg(3, 'HAND_RESULT', 'Vex wins 90 with Pair (Ts 9h).', 'GM', 77))).toBe('Vex wins 90 with Pair (10♠ 9♥).');
  });
});

it('tells shown cards as the player reads them', () => {
  const shown = msg(1, 'SHOWN', 'Paul shows nothing (7c 2d). It was a bluff.', 'GM');
  expect(eventFeed(game, [shown], true)).toMatchObject([{ kind: 'shown', text: 'Paul shows nothing (7♣ 2♦). It was a bluff.' }]);
  expect(eventFeed(game, [shown], false)).toEqual([]);
  expect(headline(game, shown)).toBe('You show nothing (7♣ 2♦). It was a bluff.');
  expect(headline(game, msg(2, 'SHOWN', 'Vex shows nothing (7c 2d). It was a bluff.', 'GM'))).toBe('Vex shows nothing (7♣ 2♦). It was a bluff.');
});

it('names the bet that a fold or a call answers', () => {
  const hand = { handNumber: 2, complete: false, street: 'flop', actionLog: [
    { player: 'Vex', type: 'raise', amount: 900, street: 'preflop' }, { player: 'Paul', type: 'bet', amount: 400, street: 'flop' },
  ] } as unknown as Game['hand'];
  const folds = msg(9, 'GAME_ACTION', 'Mara folds.', 'Mara', 2);
  expect(headline(gameWith({ hand }), folds)).toBe('You bet 400. Mara folds.');
  expect(headline(gameWith({ hand: { ...hand!, street: 'preflop' } }), folds)).toBe('Vex raised to 900. Mara folds.');
  expect(headline(gameWith({ hand: { ...hand!, street: 'turn' } }), folds)).toBe('Mara folds.');
  expect(headline(gameWith({ hand: { ...hand!, complete: true } }), folds)).toBe('Mara folds.');
});

describe('newestBanner', () => {
  const bets = act(1, 'Mara', 'bets 400.');
  const mood = msg(2, 'PLAY_STYLE', "Paul got under Mara's skin: Mara is reckless now.", 'GM');
  it('tells of a mood that words changed during a hand, until the next move', () => {
    expect(newestBanner([bets, mood, msg(3, 'BOT_ANSWER', 'What?', 'Mara')])).toBe(mood);
    const next = act(4, 'Vex', 'folds.');
    expect(newestBanner([bets, mood, next])).toBe(next);
  });
  it('tells of new cards until somebody moves, but not instead of a mood that has just shown', () => {
    const turn = msg(3, 'BOARD', 'Turn: Ac.', 'GM');
    expect(newestBanner([bets, turn])).toBe(turn);
    expect(newestBanner([bets, mood, turn])).toBe(mood);
    const next = act(4, 'Vex', 'folds.');
    expect(newestBanner([bets, turn, next])).toBe(next);
  });
  it('keeps the result while it is the news', () => {
    const result = msg(2, 'HAND_RESULT', 'Paul wins 900.', 'GM');
    expect(newestBanner([bets, result, { ...mood, id: '000003-GM-to-ALL' }])).toBe(result);
    expect(newestBanner([])).toBeUndefined();
  });
});

describe('the headline of new cards', () => {
  const on = (log: { player: string; type: string; street: string }[]) =>
    headline({ ...game, hand: { handNumber: 1, street: 'turn', actionLog: log, complete: false } as unknown as Game['hand'] }, msg(3, 'BOARD', 'Turn: Tc.', 'GM'));
  it('names the move that brought them', () => {
    const bet = { player: 'Mara', type: 'bet', street: 'flop' };
    expect(on([bet, { player: 'Paul', type: 'call', street: 'flop' }])).toBe('You called. Turn: 10♣');
    expect(on([bet, { player: 'Vex', type: 'fold', street: 'flop' }])).toBe('Vex folded. Turn: 10♣');
    expect(on([{ player: 'Mara', type: 'check', street: 'flop' }, { player: 'Paul', type: 'check', street: 'flop' }])).toBe('Everybody checked. Turn: 10♣');
  });
});
