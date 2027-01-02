import { describe, expect, it } from 'vitest';
import type { GameMessage, HandRecord } from '@/models/game';
import { lastWords, nightOf, wordsThatLanded } from './night';
import { gameWith, msg } from './test-fixtures';

const record = (handNumber: number, name: string, amountWon: number, over: Partial<HandRecord> = {}): HandRecord => ({
  handNumber, winners: [{ name, amountWon, hand: "Pair, A's" }], potSize: amountWon, board: [], keyActions: '', eliminated: [], showdown: [], ...over,
});

describe('nightOf', () => {
  it('has nothing to say about an empty night', () => {
    expect(nightOf(gameWith({}))).toEqual([]);
  });

  it('names your biggest pot, and the biggest one when it was somebody else\'s', () => {
    const handHistory = [record(1, 'Paul', 900), record(2, 'Paul', 2_000, { showdown: undefined }), record(3, 'Vex', 5_000)];
    expect(nightOf(gameWith({ status: 'GAME_OVER', handHistory }))).toEqual([
      { label: 'Your biggest pot', text: '2,000, and nobody called' },
      { label: 'Biggest pot of the night', text: "Vex: 5,000 with Pair, A's" },
    ]);
    expect(nightOf(gameWith({ handHistory: handHistory.slice(0, 2) })).map((l) => l.label)).toEqual(['Biggest pot so far']);
  });

  it('remembers that the biggest pot was double or nothing, and why', () => {
    const handHistory = [record(12, 'Paul', 18_700, { duel: { name: 'Vex', style: 'bold' } })];
    expect(nightOf(gameWith({ status: 'GAME_OVER', handHistory }))[0].text).toBe("18,700 with Pair, A's. Double or nothing, and Vex was bold");
  });

  it('tells who went home after you, and drops your small pots', () => {
    const game = gameWith({
      status: 'GAME_OVER',
      handHistory: [record(2, 'Paul', 300), record(4, 'Vex', 9_000), record(7, 'Vex', 8_000), record(9, 'Silas', 7_000)],
    });
    const out = (name: string, hand: number) => ({ seatIndex: hand, name, isHuman: name === 'Paul', stack: 0, status: 'eliminated' as const, eliminatedInHand: hand });
    game.seats = [out('Paul', 4), out('Vex', 9), out('Mara', 7), { seatIndex: 1, name: 'Silas', isHuman: false, stack: 40_000, status: 'active' }];
    expect(nightOf(game)).toEqual([
      { label: 'After you left', text: "Vex sent Mara home and Silas sent Vex home, with Pair, A's." },
      { label: 'Biggest pot of the night', text: "Vex: 9,000 with Pair, A's" },
    ]);
    game.handHistory[2] = record(7, 'Silas', 8_000);
    expect(nightOf(game)[0].text).toBe("Silas sent Mara and Vex home, with Pair, A's.");
  });

  it('says what the sign in your last hand meant', () => {
    const game = gameWith({ looks: [{ by: 'Paul', bot: 'Vex', sign: 'leans', had: 'good', hand: 4 }] });
    game.seats[0].eliminatedInHand = 4;
    expect(nightOf(game)).toContainEqual({ label: 'In your last hand', text: 'Vex leaned back and had top pair or better then.' });
  });

  it('tells what you found out about somebody', () => {
    const look = { by: 'Paul', bot: 'Vex', sign: 'hums' as const, had: 'weak' as const };
    expect(nightOf(gameWith({ looks: [{ ...look, hand: 1 }, { ...look, hand: 3 }] }))).toEqual([
      { label: 'What you found out', text: "Vex hummed a few notes and had a weak hand, twice. That won't change by the next night." },
    ]);
  });

  it('knows whom you sent home and who will remember you', () => {
    const game = gameWith({
      handHistory: [record(4, 'Paul', 900)],
      relations: {
        Vex: { Paul: { relation: 'hates', since: 2, reason: 'Paul laughed.' } },
        Mara: { Paul: { relation: 'likes', since: 0 }, Vex: { relation: 'hates', since: 1 } },
      },
    });
    game.seats[2].eliminatedInHand = 4;
    expect(nightOf(game).slice(1)).toEqual([
      { label: 'You sent home', text: 'Mara' },
      { label: 'Won\'t forget you', relation: 'hates', text: 'Vex hates you. Paul laughed.' },
      { label: 'On your side', relation: 'likes', text: 'Mara likes you.' },
    ]);
  });
});

describe('wordsThatLanded', () => {
  const line = (messageType: GameMessage['messageType'], msg: string, authorName = 'GM', handNumber = 3): GameMessage => ({
    messageType, msg, authorName, handNumber, recipientName: 'ALL', timestamp: 0,
  });
  const you = (msg: string, hand = 3) => line('HUMAN_PLAYER_MESSAGE', msg, 'Paul', hand);

  it('quotes the words that did the most, and says what they did', () => {
    expect(wordsThatLanded('Paul', [
      you('You play like a coward'),
      line('PLAY_STYLE', "Paul got under Vex's skin: Vex is bold now."),
      line('RELATION', "Vex didn't like what Paul said and dislikes Paul now."),
      you('Nice hand, Mara.', 5),
      line('RELATION', 'Mara liked what Paul said and likes Paul now.', 'GM', 5),
    ])).toBe(`"You play like a coward." It got under Vex's skin. Vex didn't like it.`);
  });

  it('is silent when nothing the player said did anything', () => {
    expect(wordsThatLanded('Paul', [
      you('Hello.'),
      line('PLAY_STYLE', 'Mara lost a big pot: Mara is cautious now.'),
      line('PLAY_STYLE', "Vex is bold and raises, because Paul got under Vex's skin."),
      line('RELATION', "Vex didn't like what Mara said and dislikes Mara now."),
      line('HUMAN_PLAYER_MESSAGE', 'Coward!', 'Rita'),
      line('PLAY_STYLE', "Rita got under Vex's skin: Vex is reckless now."),
    ])).toBeNull();
  });

  it('cuts a speech at a word', () => {
    const text = wordsThatLanded('Paul', [you('word '.repeat(60)), line('PLAY_STYLE', 'Paul made Mara nervous: Mara is scared now.')])!;
    expect(text).toMatch(/word\.\.\." It made Mara nervous\.$/);
    expect(text.length).toBeLessThan(130);
  });
});

describe('lastWords', () => {
  const game = gameWith({ status: 'GAME_OVER', handHistory: [record(4, 'Paul', 900)] });
  game.seats[2].eliminatedInHand = 4;
  const log = [
    msg(1, 'BOT_ANSWER', 'You are bluffing.', 'Mara', 4),
    msg(2, 'HAND_RESULT', 'Paul wins 900. Mara is out.', 'GM', 4),
    msg(3, 'BOT_ANSWER', 'Good riddance.', 'Vex', 4),
  ];

  it('is what somebody says after the hand that sent them home', () => {
    expect(lastWords(game, log).size).toBe(0);
    const words = msg(4, 'BOT_ANSWER', 'Keep the coat.', 'Mara', 4);
    expect([...lastWords(game, [...log, words])]).toEqual([['Mara', words]]);
    expect(nightOf(game, [...log, words])).toContainEqual({ label: 'You sent home', text: 'Mara, whose last words were "Keep the coat."' });
  });
});

describe('words and moods at the end', () => {
  it('has another name for words that stirred up whoever sent you home', () => {
    const game = gameWith({ status: 'GAME_OVER', handHistory: [record(4, 'Vex', 900)] });
    game.seats[0] = { ...game.seats[0], status: 'eliminated', stack: 0, eliminatedInHand: 4 };
    const log = [msg(1, 'HUMAN_PLAYER_MESSAGE', 'Coward!', 'Paul', 3), msg(2, 'PLAY_STYLE', "Paul got under Vex's skin: Vex is reckless now.", 'GM', 3)];
    expect(nightOf(game, log)).toContainEqual({ label: 'Words you may regret', text: '"Coward!" It got under Vex\'s skin.' });
    game.handHistory = [record(4, 'Mara', 900)];
    expect(nightOf(game, log).map((l) => l.label)).toContain('Your words that landed');
  });

  it('tells what a mood was worth', () => {
    const game = gameWith({ handHistory: [record(1, 'Paul', 900, { tell: { name: 'Vex', style: 'reckless', put: 600, by: 'Paul' } })] });
    expect(nightOf(game)).toContainEqual({ label: 'What moods were worth', text: 'Vex lost 600 to you in a mood that was your doing.' });
  });
});
