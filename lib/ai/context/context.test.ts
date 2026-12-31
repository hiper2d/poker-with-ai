import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '@/config/game';
import { resolveMove } from '@/lib/ai/bot-turn';
import { buildBotSystemPrompt, buildMoveTail, buildReplyTail } from '@/lib/ai/prompts/bot-prompts';
import { applyAction, legalActions, startHand } from '@/lib/engine/betting';
import { gameWith, msg } from '@/lib/game/test-fixtures';
import { fakeDecision } from '@/lib/local/fake-agent';
import type { Bot, Game, GameMessage, Seat } from '@/models/game';
import { buildRequest, eventLine, lastCounter, liveTokens, type BotTurnRecord } from './history';
import { buildNote, memoryStep, squashed } from './memory';

const SCHEMA_MODEL = 'gpt-mini';
const PLAIN_MODEL = 'grok';
const NAMES = ['Paul', 'Vex', 'Mara'];

function freshTable(): Game {
  const seats: Seat[] = NAMES.map((name, i) => ({ seatIndex: i, name, isHuman: i === 0, stack: 10_000, status: 'active' }));
  return gameWith({ seats, handNumber: 0, hand: null });
}

/** Plays hands the way the pump does and hands every request of `name` to `onRequest`. */
function play(game: Game, name: string, hands: number, onRequest: (text: string, bot: Bot) => void) {
  const messages: GameMessage[] = [];
  const turns: BotTurnRecord[] = [];
  const say = (type: string, text: string, author = 'GM') => messages.push(msg(messages.length + 1, type, text, author, game.handNumber));
  const bot = game.bots.find((b) => b.name === name)!;
  for (let n = 1; n <= hands; n++) {
    game.handNumber = n;
    const hand = (game.hand = startHand(game.seats, n % 3, n, 50, 100));
    say('GAME_ACTION', `Hand #${n}`);
    while (!hand.complete) {
      const who = hand.toAct!;
      const legal = legalActions(hand);
      const tail = buildMoveTail(game, hand, { ...bot, name: who }, legal);
      if (who === name) onRequest(JSON.stringify(buildRequest(bot, messages, turns, tail, SCHEMA_MODEL)), bot);
      const answer = fakeDecision(tail);
      const move = resolveMove(answer, legal)!;
      if (who === name) {
        turns.push({ bot: name, upTo: lastCounter(messages), tail, kind: 'move', at: messages.length, answer: { action: move.type, amount: move.amount ?? 0, comment: answer.comment } });
      }
      applyAction(hand, { player: who, ...move });
      say('GAME_ACTION', `${who} ${move.type}`);
      if (answer.comment) say('TABLE_TALK', answer.comment, who);
    }
    say('HAND_RESULT', `Hand #${n} is over`);
  }
  return { messages, turns, bot };
}

describe('the request', () => {
  it('starts with the whole request before it, all game long', () => {
    let before = '';
    let calls = 0;
    play(freshTable(), 'Vex', 12, (text) => {
      const open = before.slice(0, -1); // without the closing bracket of the JSON list
      expect(text.startsWith(open)).toBe(true);
      before = text;
      calls++;
    });
    expect(calls).toBeGreaterThan(5);
  });

  it('has a system prompt that nothing in the game can change', () => {
    const game = freshTable();
    const start = buildBotSystemPrompt(game, game.bots[0]);
    play(game, 'Vex', 3, () => {});
    game.seats[2].status = 'eliminated';
    game.seats[0].stack = 5;
    game.bots[0].summaries = ['Paul bluffs.'];
    expect(buildBotSystemPrompt(game, game.bots[0])).toBe(start);
    expect(start).not.toContain('human');
  });

  it('shows a bot its own cards and nobody else\'s', () => {
    const game = freshTable();
    const mine: string[] = [];
    const theirs: string[] = [];
    let last = '';
    play(game, 'Vex', 1, (text) => {
      for (const p of game.hand!.players) (p.name === 'Vex' ? mine : theirs).push(p.holeCards!.join(' '));
      last = text;
    });
    if (!last) return; // Vex had no turn in this hand
    expect(last).toContain(mine[0]);
    for (const cards of theirs) expect(last).not.toContain(cards);
  });

  it('replays words as JSON or as plain text, whichever the model answers with', () => {
    const game = freshTable();
    const turn: BotTurnRecord = { bot: 'Vex', upTo: 1, tail: 'Q', kind: 'words', at: 1, answer: { action: '', amount: 0, comment: 'Evening.' } };
    const log = [msg(1, 'GAME_ACTION', 'Hand #1'), msg(2, 'BOT_ANSWER', 'Evening.', 'Vex'), msg(3, 'BOT_ANSWER', 'Hello.', 'Mara')];
    const plain = buildRequest(game.bots[0], log, [turn], 'tail', PLAIN_MODEL);
    expect(plain.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(plain[1].content).toBe('Evening.');
    expect(plain[2].content).toBe('## What happened\nMara says: "Hello."\n\ntail');
    expect(JSON.parse(buildRequest(game.bots[0], log, [turn], 'tail', SCHEMA_MODEL)[1].content).comment).toBe('Evening.');
  });

  it('hides the pit boss, the memory events and what the bot said itself', () => {
    expect(eventLine(msg(1, 'GM_ROUTER_SELECTION', 'x'), 'Vex')).toBeNull();
    expect(eventLine(msg(1, 'COMPACTION', 'x'), 'Vex')).toBeNull();
    expect(eventLine(msg(1, 'TABLE_TALK', 'x', 'Vex'), 'Vex')).toBeNull();
    expect(eventLine(msg(1, 'BOARD', 'Flop: 2s 3s 4s.'), 'Vex')).toBe('Flop: 2s 3s 4s.');
  });
});

describe('memory', () => {
  it('compacts by size, and starts the next request from the note', () => {
    const game = freshTable();
    const { messages, turns, bot } = play(game, 'Vex', 40, () => {});
    expect(memoryStep(bot, messages.slice(0, 5), [])).toBeNull();
    expect(liveTokens(bot, messages, turns)).toBeGreaterThan(GAME_CONFIG.memory.liveTokens);
    expect(memoryStep(bot, messages, turns)).toBe('compact');

    const cut = lastCounter(messages);
    bot.summaries = [buildNote(game, bot, messages, cut, 'Paul folds too much.')];
    bot.chatWatermark = cut;
    expect(memoryStep(bot, messages, turns)).toBeNull();
    const next = buildRequest(bot, [...messages, msg(cut + 1, 'GAME_ACTION', 'Hand #41')], turns, 'tail', SCHEMA_MODEL);
    expect(next).toHaveLength(1);
    expect(next[0].content).toMatch(/^## Your notes from earlier tonight\n### Note 1\n[\s\S]*Paul folds too much\.[\s\S]*## What happened\nHand #41\n\ntail$/);
  });

  it('writes down the finished hands and, in the middle of one, that hand so far', () => {
    const game = freshTable();
    game.handNumber = 2;
    game.hand = startHand(game.seats, 0, 2, 50, 100);
    game.handHistory = [{ handNumber: 1, winners: [{ name: 'Mara', amountWon: 300, shownCards: ['As', 'Ad'] }], potSize: 300, board: ['2h', '3h', '4h'], keyActions: '', eliminated: [], showdown: [{ name: 'Mara', cards: ['As', 'Ad'] }, { name: 'Paul', cards: ['7c', '2d'] }] }];
    const log = [msg(1, 'HAND_RESULT', 'Mara wins', 'GM', 1), msg(2, 'GAME_ACTION', 'Paul calls.', 'Paul', 2)];
    const note = buildNote(game, game.bots[0], log, 2, 'W');
    expect(note).toContain('Hand #1: Mara won 300 showing As Ad; Paul showed 7c 2d; board 2h 3h 4h');
    expect(note).toContain(`you hold ${game.hand.players.find((p) => p.name === 'Vex')!.holeCards!.join(' ')}:\nPaul calls.`);
  });

  it('merges the oldest notes at seven and keeps the last three', () => {
    const bot = { ...freshTable().bots[0], summaries: ['1', '2', '3', '4', '5', '6', '7'] };
    expect(memoryStep(bot, [], [])).toBe('squash');
    expect(squashed(bot.summaries, 'merged')).toEqual(['merged', '5', '6', '7']);
  });
});

describe('a reply', () => {
  it('names who is answered, and treats a result as a fact', () => {
    const game = freshTable();
    expect(buildReplyTail(game, game.bots[0], { author: 'Paul', text: 'Nice hat.' }, 'F')).toContain('Paul said: "Nice hat." Answer.');
    expect(buildReplyTail(game, game.bots[0], { author: 'GM', text: 'Mara wins 300.' }, 'F')).toContain('The hand is over: Mara wins 300.');
  });

  it('asks somebody who is out for their last words, to the one who sent them home', () => {
    const game = freshTable();
    const bot = game.bots[0];
    const other = game.seats.find((s) => s.name !== bot.name)!.name;
    game.seats = game.seats.map((s) => (s.name === bot.name ? { ...s, stack: 0, status: 'eliminated' as const, eliminatedInHand: 3 } : s));
    game.handHistory = [{ handNumber: 3, winners: [{ name: other, amountWon: 900 }], potSize: 900, board: [], keyActions: '', eliminated: [bot.name] }];
    const tail = buildReplyTail(game, bot, { author: 'GM', text: `${other} wins 900.` }, 'FORMAT');
    expect(tail).toContain(`${other} sent you home`);
    expect(tail).toMatch(/last words[\s\S]*FORMAT$/);
    // An answer to somebody is still an answer.
    expect(buildReplyTail(game, bot, { author: other, text: 'Bye.' }, 'F')).not.toContain('last words');
  });
});
