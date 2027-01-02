import { describe, expect, it } from 'vitest';
import { dealDuel, duelOf } from '@/lib/game/duel';
import { eventLine } from '@/lib/ai/context/history';
import { eventFeed, headline, newestBanner } from '@/lib/game/event-feed';
import { payOut } from '@/lib/game/hand-step';
import type { PlayStyle } from '@/lib/game/play-style';
import { runOut } from '@/lib/game/result-view';
import { gameWith, msg } from '@/lib/game/test-fixtures';
import type { Game, Seat } from '@/models/game';

const seat = (seatIndex: number, name: string, stack: number, isHuman = false): Seat => ({ seatIndex, name, isHuman, stack, status: stack ? 'active' : 'eliminated' });
const two = (mine: number, theirs: number, style: PlayStyle = 'steady'): Game =>
  gameWith({ seats: [seat(0, 'Paul', mine, true), seat(1, 'Vex', theirs), seat(2, 'Mara', 0)], playStyles: { Vex: { style, since: 1 } } });

describe('duelOf', () => {
  it('is for a person and a character who are the last two, between hands', () => {
    expect(duelOf(two(5000, 5000), 'Paul')).toMatchObject({ rival: 'Vex', stake: 5000, left: 0, rivalLeft: 0 });
    expect(duelOf({ ...two(5000, 5000), status: 'BETTING' }, 'Paul')).toBeNull();
    expect(duelOf(two(0, 5000), 'Paul')).toBeNull();
    const three = two(5000, 5000);
    three.seats[2] = seat(2, 'Mara', 100);
    expect(duelOf(three, 'Paul')).toBeNull();
    const small = two(5000, 5000);
    small.seats.pop();
    expect(duelOf({ ...small, handNumber: 9 }, 'Paul')).toBeNull();
    expect(duelOf({ ...small, handNumber: 10 }, 'Paul')).not.toBeNull();
    const friends = two(5000, 5000);
    friends.bots = friends.bots.filter((b) => b.name !== 'Vex');
    expect(duelOf(friends, 'Paul')).toBeNull();
  });

  it('depends on the mood, and a yes is easier the further apart the stacks are', () => {
    const yes = (mine: number, theirs: number) =>
      (['scared', 'cautious', 'steady', 'bold', 'reckless'] as const).filter((s) => duelOf(two(mine, theirs, s), 'Paul')!.accepts);
    expect(yes(1200, 28_800)).toEqual(['cautious', 'steady', 'bold', 'reckless']);
    expect(yes(5000, 25_000)).toEqual(['steady', 'bold', 'reckless']);
    expect(yes(10_000, 20_000)).toEqual(['bold', 'reckless']);
    expect(yes(13_000, 17_000)).toEqual(['reckless']);
    expect(yes(15_000, 15_000)).toEqual(['bold', 'reckless']);
    expect(yes(18_000, 12_000)).toEqual(['bold', 'reckless']);
    expect(yes(25_000, 5000)).toEqual(['steady', 'bold', 'reckless']);
    expect(yes(28_800, 1200)).toEqual(['cautious', 'steady', 'bold', 'reckless']);
  });

  it('says why not, and what would do', () => {
    expect(duelOf(two(10_000, 20_000), 'Paul')).toMatchObject({ answer: 'Vex is steady and says no: 10,000 is too much to risk while ahead. If Vex were bold, it would be a yes.', hint: expect.stringContaining('can change a mood') });
    expect(duelOf(two(13_000, 17_000, 'bold'), 'Paul')).toMatchObject({ answer: 'Vex is bold and says no: 13,000 is too much to risk while ahead. If Vex were reckless, it would be a yes.', hint: "Praise won't get Vex that far. An insult might." });
    expect(duelOf(two(20_000, 10_000, 'scared'), 'Paul')!.answer).toBe('Vex is scared and says no: there is still too much to lose. If Vex were bold, it would be a yes.');
    expect(duelOf(two(25_000, 5000), 'Paul')).toMatchObject({ answer: 'Vex is steady, is behind, and says yes.', hint: '' });
    expect(duelOf(two(13_000, 17_000, 'reckless'), 'Paul')!.answer).toBe('Vex is reckless, is ahead of you, and says yes.');
    expect(duelOf(two(1200, 28_800), 'Paul')!.answer).toBe('Vex is steady, can spare 1,200, and says yes.');
  });

  it('comes again only after three ordinary hands', () => {
    const after = (hands: number) => duelOf({ ...two(5000, 25_000, 'reckless'), handNumber: 20 + hands, handHistory: [{ handNumber: 20, winners: [], potSize: 0, board: [], keyActions: '', eliminated: [], duel: { name: 'Vex', style: 'reckless' } }] }, 'Paul')!;
    expect(after(0)).toMatchObject({ accepts: false, hint: '', answer: 'Vex has just done that, and wants to play some poker first. Ask again in 3 hands.' });
    expect(after(2).answer).toContain('Ask again after the next hand.');
    expect(after(3).accepts).toBe(true);
  });

  it('is asked for by a hot character, once', () => {
    const call = (style: PlayStyle, since: number, mine = 5000) => duelOf({ ...two(mine, 25_000), playStyles: { Vex: { style, since } } }, 'Paul')!.call;
    expect(call('reckless', 4)).toBe('Vex is reckless and wants double or nothing.');
    expect(call('reckless', 3)).toBeUndefined();
    expect(call('steady', 4)).toBeUndefined();
    expect(call('bold', 4, 20_000)).toBeUndefined();
    const game = two(5000, 25_000, 'bold');
    game.seats[2].eliminatedInHand = game.handNumber;
    expect(duelOf(game, 'Paul')!.call).toBe('Vex is bold and wants double or nothing.');
  });
});

describe('dealDuel', () => {
  it('is the headline while the board runs out', () => {
    const game = two(9000, 21_000, 'reckless');
    const log = dealDuel(game, 'Paul', duelOf(game, 'Paul')!).map((m, i) => msg(i, m.messageType, m.msg as string, 'GM', m.handNumber));
    expect(headline(game, newestBanner(log)!)).toBe('Double or nothing: 9,000 each');
    expect(eventFeed(game, log, true).map((i) => i.kind)).toEqual(['deal', 'allIn', 'board']);
    // The characters read it, too.
    expect(eventLine(log[1], 'Vex')).toBe('Paul offers double or nothing, and Vex, reckless, takes it. 9,000 each on one hand, before anybody has seen a card.');
  });

  it('puts the same in for both, whatever the stacks and blinds are, and about half are won', () => {
    let won = 0;
    let decided = 0;
    for (let i = 0; i < 600; i++) {
      const stacks = [[3000, 27_000], [27_000, 3000], [15_000, 15_000], [60, 29_940], [29_940, 60], [130, 29_870]][i % 6];
      const game = two(stacks[0], stacks[1], 'reckless');
      game.buttonSeat = i % 2;
      const duel = duelOf(game, 'Paul')!;
      const says = dealDuel(game, 'Paul', duel);
      const hand = game.hand!;
      expect(hand.complete).toBe(true);
      expect(hand.board).toHaveLength(5);
      // Only blinds bigger than all the chips of one of them can make it more.
      expect(hand.players.reduce((sum, p) => sum + p.totalCommitted, 0)).toBeLessThanOrEqual(Math.max(duel.stake * 2, duel.stake + hand.bigBlind));
      expect(runOut(0, hand)).toEqual([0, 3, 4, 5]);
      expect(says.map((m) => m.messageType)).toEqual(['GAME_ACTION', 'GAME_ACTION', 'BOARD']);
      const { result } = payOut(game, hand);
      expect(Math.abs(result.stackDeltas.Paul)).toBe(result.winners.length > 1 ? 0 : duel.stake);
      expect(game.seats[0].stack + game.seats[1].stack).toBe(30_000);
      // Cards that nobody had seen say nothing about a mood.
      expect(game.handHistory.at(-1)!.tell).toBeUndefined();
      expect(game.handHistory.at(-1)!.duel).toEqual({ name: 'Vex', style: 'reckless' });
      if (result.stackDeltas.Paul) decided++;
      if (result.stackDeltas.Paul > 0) won++;
    }
    expect(won / decided).toBeGreaterThan(0.4);
    expect(won / decided).toBeLessThan(0.6);
  });
});
