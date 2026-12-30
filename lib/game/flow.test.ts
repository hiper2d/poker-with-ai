import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '@/config/game';
import type { Seat } from '@/models/game';
import { startHand } from '@/lib/engine/betting';
import { blindLevelForHand, nextActiveSeat, nextPositions, type Positions } from './flow';

describe('blindLevelForHand', () => {
  it('steps up every handsPerBlindLevel hands and caps at the schedule end', () => {
    const per = GAME_CONFIG.handsPerBlindLevel;
    expect(blindLevelForHand(1)).toBe(0);
    expect(blindLevelForHand(per)).toBe(0);
    expect(blindLevelForHand(per + 1)).toBe(1);
    expect(blindLevelForHand(per * 3 + 1)).toBe(3);
    expect(blindLevelForHand(per * 100)).toBe(GAME_CONFIG.blindLevels.length - 1);
  });
});

describe('nextActiveSeat', () => {
  const seats = (statuses: ('active' | 'eliminated')[]): Seat[] =>
    statuses.map((status, i) => ({
      seatIndex: i,
      name: `P${i}`,
      isHuman: i === 0,
      stack: status === 'active' ? 1000 : 0,
      status,
    }));

  it('rotates clockwise', () => {
    expect(nextActiveSeat(seats(['active', 'active', 'active']), 0)).toBe(1);
    expect(nextActiveSeat(seats(['active', 'active', 'active']), 2)).toBe(0);
  });

  it('skips eliminated seats', () => {
    expect(nextActiveSeat(seats(['active', 'eliminated', 'active']), 0)).toBe(2);
    expect(nextActiveSeat(seats(['active', 'eliminated', 'eliminated', 'active']), 3)).toBe(0);
  });

  it('wraps around past the end of the table', () => {
    expect(nextActiveSeat(seats(['eliminated', 'active', 'active']), 2)).toBe(1);
  });
});

describe('nextPositions', () => {
  /** Seats 0 to n-1, those in `out` are empty. */
  const table = (n: number, ...out: number[]): Seat[] =>
    Array.from({ length: n }, (_, i) => ({
      seatIndex: i, name: `P${i}`, isHuman: i === 0, stack: out.includes(i) ? 0 : 1000, status: out.includes(i) ? 'eliminated' : 'active',
    }));
  const at = (button: number, small: number, big: number): Positions => ({ button, small, big });

  it('moves everything one seat on while nobody goes', () => {
    expect(nextPositions(table(4), 3, null)).toEqual(at(0, 1, 2));
    expect(nextPositions(table(4), 0, at(0, 1, 2))).toEqual(at(1, 2, 3));
  });

  it('the big blind went out: nobody posts the small one', () => {
    const seats = table(4, 2);
    const next = nextPositions(seats, 0, at(0, 1, 2));
    expect(next).toEqual(at(1, 2, 3));
    const hand = startHand(seats, next.button, 2, 50, 100, true);
    expect(hand.posted).toEqual({ big: 'P3' });
    expect(hand.toAct).toBe('P0');
    expect(hand.players.reduce((sum, p) => sum + p.totalCommitted, 0)).toBe(100);
  });

  it('the small blind went out: the button lies at the empty seat', () => {
    const seats = table(4, 1);
    const next = nextPositions(seats, 0, at(0, 1, 2));
    expect(next).toEqual(at(1, 2, 3));
    expect(startHand(seats, next.button, 2, 50, 100).posted).toEqual({ small: 'P2', big: 'P3' });
  });

  it('with two left the button is the small blind, and nobody pays the big one twice', () => {
    expect(nextPositions(table(3, 1), 0, at(0, 1, 2))).toEqual(at(2, 2, 0));
    expect(nextPositions(table(3, 0), 0, at(0, 1, 2))).toEqual(at(2, 2, 1));
    expect(nextPositions(table(3, 2), 0, at(0, 1, 2))).toEqual(at(1, 1, 0));
    expect(nextPositions(table(2), 1, null)).toEqual(at(0, 0, 1));
  });

  it('whoever goes out when, the big blind never comes to the same player twice in a row or passes one over', () => {
    for (let round = 0; round < 300; round++) {
      const n = 3 + (round % 4);
      const out: number[] = [];
      let now = nextPositions(table(n), round % n, null);
      while (n - out.length > 1) {
        const seats = table(n, ...out);
        const active = seats.filter((s) => s.status === 'active');
        const dead = !active.some((s) => s.seatIndex === now.small);
        const { posted } = startHand(seats, now.button, 1, 50, 100, dead);
        expect(posted).toEqual({ ...(dead ? {} : { small: `P${now.small}` }), big: `P${now.big}` });
        const before = now.big;
        if (Math.random() < 0.3) out.push(active[Math.floor(Math.random() * active.length)].seatIndex);
        const left = table(n, ...out);
        if (n - out.length < 2) break;
        now = nextPositions(left, now.button, now);
        expect(now.big).toBe(nextActiveSeat(left, before));
        expect(now.big).not.toBe(before);
      }
    }
  });
});
