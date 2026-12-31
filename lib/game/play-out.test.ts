import { describe, expect, it } from 'vitest';
import { PERSONAS } from '@/config/personas';
import { startHand } from '@/lib/engine/betting';
import { nightOf } from '@/lib/game/night';
import { canPlayOut, playOut } from '@/lib/game/play-out';
import { handAppeal, quickMove } from '@/lib/game/quick-move';
import { beforePayout, chipsOf, finalPlace, resultView, runOut } from '@/lib/game/result-view';
import { gameWith } from '@/lib/game/test-fixtures';
import type { Seat } from '@/models/game';

/** Paul went out in hand 4, the others share his chips. */
function table(rivals: number) {
  const names = ['Vex', 'Mara', 'Silas', 'Odette', 'Bruno'].slice(0, rivals);
  const seats: Seat[] = [
    { seatIndex: 0, name: 'Paul', isHuman: true, stack: 0, status: 'eliminated', eliminatedInHand: 4 },
    ...names.map((name, i): Seat => ({ seatIndex: i + 1, name, isHuman: false, stack: i ? 10_000 : 20_000, status: 'active' })),
  ];
  const bots = names.map((name, i) => ({ ...gameWith({}).bots[0], name, personaId: PERSONAS[i % PERSONAS.length].id }));
  return gameWith({ seats, bots });
}

describe('playOut', () => {
  it('ends every night with one winner who has all the chips', () => {
    for (let n = 0; n < 60; n++) {
      const rivals = 2 + (n % 4);
      const game = table(rivals);
      const { says, last, feel } = playOut(game);
      const left = game.seats.filter((s) => s.status === 'active');
      expect(game.status).toBe('GAME_OVER');
      expect(left).toHaveLength(1);
      expect(left[0].stack).toBe((rivals + 1) * 10_000);
      expect(finalPlace(game, 'Paul')).toBe(rivals + 1);
      expect(last.winners).toContain(left[0].name);
      expect(last.out.length).toBeGreaterThan(0);
      // Every hand is on the record, but the log only tells the ones that sent somebody home.
      expect(game.handHistory).toHaveLength(game.handNumber - 4);
      expect(says.filter((m) => m.messageType === 'HAND_RESULT').length).toBeLessThanOrEqual(rivals - 1);
      expect(says.at(-1)!.msg).toBe(`${left[0].name} takes it all. The table goes quiet.`);
      // One change for each feeling, the one that is true at the end.
      expect(new Set(feel.styles.map((c) => c.name)).size).toBe(feel.styles.length);
      for (const c of feel.styles) expect(game.playStyles![c.name].style).toBe(c.style);
      for (const c of feel.relations) expect(game.relations![c.name][c.toward].relation).toBe(c.relation);
      expect(nightOf(game).length).toBeGreaterThan(0);
    }
  });

  it('finishes a hand that is under way instead of dealing a new one', () => {
    const game = table(3);
    game.status = 'BETTING';
    game.hand = startHand(game.seats, 1, 4, 50, 100);
    playOut(game);
    expect(game.handHistory[0].handNumber).toBe(4);
  });

  it('can show the last board card by card without giving the winner away', () => {
    const game = table(3);
    playOut(game);
    const now = beforePayout(game);
    expect(resultView(now)).toBeNull();
    expect(finalPlace(now, 'Paul')).toBe(game.hand!.players.length + game.seats.filter((s) => s.status === 'eliminated' && !game.hand!.players.some((p) => p.name === s.name)).length);
    expect(game.hand!.players.every((p) => now.seats.find((s) => s.name === p.name)!.status === 'active')).toBe(true);
    const inPot = game.hand!.players.reduce((sum, p) => sum + p.totalCommitted, 0);
    expect(inPot + game.hand!.players.reduce((sum, p) => sum + chipsOf(now, p.name), 0)).toBe(40_000);
    expect(runOut(0, now.hand).at(-1)).toBe(5);
    expect(game.status).toBe('GAME_OVER');
  });

  it('ends even when nobody ever wants to play', () => {
    const game = table(2);
    playOut(game, () => 0);
    expect(game.seats.filter((s) => s.status === 'active')).toHaveLength(1);
  });

  it('never plays for a person', () => {
    const game = table(2);
    expect(canPlayOut(game)).toBe(true);
    expect(canPlayOut({ ...game, status: 'GAME_OVER' })).toBe(false);
    for (const who of [{ isHuman: true }, { isHuman: false, isGuest: true }]) {
      const seats = game.seats.map((s, i) => (i === 1 ? { ...s, ...who } : s));
      expect(canPlayOut({ ...game, seats })).toBe(false);
      expect(() => playOut({ ...game, seats })).toThrow();
    }
  });
});

describe('quickMove', () => {
  it('likes aces more than seven-deuce', () => {
    expect(handAppeal(['As', 'Ah'], [])).toBeGreaterThan(handAppeal(['7s', '2h'], []));
  });

  it('folds more when scared than when reckless', () => {
    const folds = (style: 'scared' | 'reckless') => {
      let n = 0;
      for (let i = 0; i < 400; i++) if (quickMove(startHand(table(3).seats, 1, 1, 50, 100), style).type === 'fold') n++;
      return n;
    };
    expect(folds('scared')).toBeGreaterThan(folds('reckless') + 80);
  });
});
