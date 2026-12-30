import { describe, expect, it } from 'vitest';
import type { HandState } from '@/lib/engine/types';
import type { Game } from '@/models/game';
import { canTakeOver, DEAL_MS, mayDrive, overdueAt, STEP_MS } from './driver';
import { viewGame } from './players';
import { gameWith } from './test-fixtures';

const HOST = 'host@x.test';
const RITA = 'rita@x.test';
const table = (toAct: string | null, over: Partial<Game> = {}): Game =>
  gameWith({
    createdBy: HOST, status: 'BETTING', movedAt: 1000,
    seats: [
      { seatIndex: 0, name: 'Alex', isHuman: true, player: HOST, stack: 1, status: 'active' },
      { seatIndex: 1, name: 'Vex', isHuman: false, stack: 1, status: 'active' },
      { seatIndex: 2, name: 'Rita', isHuman: true, player: RITA, stack: 1, status: 'active' },
    ],
    hand: { toAct, complete: !toAct, players: [], deck: [] } as unknown as HandState,
    ...over,
  });

describe('a table whose host is gone', () => {
  it('waits for a bot\'s turn, a payout and the next hand, but not for a person', () => {
    expect(overdueAt(table('Vex'))).toBe(1000 + STEP_MS);
    expect(overdueAt(table(null))).toBe(1000 + STEP_MS);
    expect(overdueAt(table(null, { status: 'HAND_RESULTS' }))).toBe(1000 + DEAL_MS);
    expect(overdueAt(table('Alex'))).toBeNull();
    expect(overdueAt(table('Rita'))).toBeNull();
  });

  it('is the same on the page of a guest as on the server', () => {
    for (const toAct of ['Alex', 'Vex', 'Rita', null]) expect(overdueAt(viewGame(table(toAct), RITA))).toBe(overdueAt(table(toAct)));
  });

  it('is not one that stopped or is over', () => {
    expect(overdueAt(table('Vex', { status: 'GAME_OVER' }))).toBeNull();
    expect(overdueAt(table('Vex', { gameError: { message: '', details: '', failedAction: '', retryable: true, timestamp: 0 } }))).toBeNull();
  });

  it('can be taken over by a guest, once, when no model is at work', () => {
    const late = 1000 + STEP_MS;
    expect(canTakeOver(table('Vex'), RITA, late)).toBe(true);
    expect(canTakeOver(table('Vex'), RITA, late - 1)).toBe(false);
    expect(canTakeOver(table('Vex'), HOST, late)).toBe(false);
    expect(canTakeOver(table('Vex'), 'other@x.test', late)).toBe(false);
    expect(canTakeOver(table('Vex', { leases: { Vex: { token: 't', until: late + 1 } } }), RITA, late)).toBe(false);
    expect(canTakeOver(table('Vex', { driver: RITA }), RITA, late)).toBe(false);
  });

  it('lets the guest go on, says so in their view only, and names no account', () => {
    const taken = table('Vex', { driver: RITA });
    expect([mayDrive(taken, RITA), mayDrive(taken, HOST), mayDrive(table('Vex'), RITA)]).toEqual([true, true, false]);
    expect(viewGame(taken, RITA)).toMatchObject({ drives: true, driver: undefined });
    expect(viewGame(taken, HOST).drives).toBeUndefined();
  });
});
