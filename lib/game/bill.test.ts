import { describe, expect, it } from 'vitest';
import type { Seat } from '@/models/game';
import { billFor, isShared, onTheBill, payersOf, shareOut } from './bill';

const HOST = 'host@x.test';
const seat = (name: string, player?: string, over: Partial<Seat> = {}): Seat => ({ seatIndex: 0, name, isHuman: !!player, player, stack: 1, status: 'active', ...over });
const table = (over: Partial<Seat> = {}, noMoney?: string[]) => ({
  createdBy: HOST, noMoney,
  seats: [seat('Alex', HOST), seat('Vex'), seat('Rita', 'rita@x.test', over), seat('Bo', 'bo@x.test')],
});
const free = { paid: false, balance: 0 };
const paid = (balance: number) => ({ paid: true, balance });

describe('who is on the bill', () => {
  it('the host and every guest who is in the game', () => {
    expect(onTheBill(table())).toEqual([HOST, 'rita@x.test', 'bo@x.test']);
    expect(onTheBill(table({ status: 'eliminated' }))).toEqual([HOST, 'bo@x.test']);
    expect(onTheBill(table({ away: true }))).toEqual([HOST, 'bo@x.test']);
  });

  it('the host pays when out of the game, too, and alone at a table from before', () => {
    expect(onTheBill({ createdBy: HOST, seats: [seat('Alex', HOST, { status: 'eliminated' })] })).toEqual([HOST]);
    const old = { createdBy: HOST, seats: [{ ...seat('Alex'), isHuman: true }, seat('Vex')] };
    expect([onTheBill(old), isShared(old)]).toEqual([[HOST], false]);
  });

  it('the guest who runs the table while the host is gone, out of the game or not', () => {
    expect(onTheBill({ ...table(), driver: 'bo@x.test' })).toEqual(['bo@x.test', 'rita@x.test']);
    expect(onTheBill({ ...table({ status: 'eliminated' }), driver: 'rita@x.test' })).toEqual(['rita@x.test', 'bo@x.test']);
  });

  it('not somebody with nothing left, unless nobody has anything', () => {
    expect(payersOf(table({}, [HOST]))).toEqual(['rita@x.test', 'bo@x.test']);
    expect(payersOf(table({}, [HOST, 'rita@x.test', 'bo@x.test']))).toHaveLength(3);
  });

  it('is shown with names and one\'s own sum only', () => {
    const game = { ...table({}, ['bo@x.test']), paidBy: { [HOST]: 2, 'rita@x.test': 1 } };
    expect(billFor(game, 'rita@x.test')).toEqual({ pays: ['Alex', 'Rita'], covered: ['Bo'], mine: 1 });
    expect(billFor({ createdBy: HOST, seats: [seat('Alex', HOST)] }, HOST)).toBeUndefined();
    expect([HOST, 'bo@x.test'].map((who) => billFor({ ...table(), totalGameCost: 3 }, who)!.mine)).toEqual([3, 0]);
  });
});

describe('the parts', () => {
  it('add up to the cost, whatever the rounding', () => {
    expect(shareOut(0.00001, [free, free, free], 0.3)!.map((s) => s.costUsd)).toEqual([0.000004, 0.000003, 0.000003]);
    expect(shareOut(1, [free], 0.3)).toEqual([{ costUsd: 1, chargedUsd: 1 }]);
  });

  it('carry the markup for paid players only', () => {
    expect(shareOut(2, [paid(10), free], 0.3)).toEqual([{ costUsd: 1, chargedUsd: 1.3 }, { costUsd: 1, chargedUsd: 1 }]);
  });

  it('use up a balance that is too small, and the others take the rest', () => {
    expect(shareOut(2, [free, paid(0.13)], 0.3)).toEqual([{ costUsd: 1.9, chargedUsd: 1.9 }, { costUsd: 0.1, chargedUsd: 0.13 }]);
    // The bigger rest is now too much for the second one as well.
    expect(shareOut(3, [free, paid(0), paid(1.5)], 0)!.map((s) => s.costUsd)).toEqual([1.5, 0, 1.5]);
    expect(shareOut(3, [free, paid(0), paid(1.2)], 0)!.map((s) => s.costUsd)).toEqual([1.8, 0, 1.2]);
  });

  it('are refused when nobody can take them, and nothing costs nothing', () => {
    expect(shareOut(1, [paid(1), paid(0.1)], 0.3)).toBeNull();
    expect(shareOut(0, [paid(0)], 0.3)).toEqual([{ costUsd: 0, chargedUsd: 0 }]);
  });
});
