/**
 * The split bill of a table with several people (docs/plan-multiplayer.md). Pure.
 *
 * What the table does (the bots, the Pit Boss, the judge of table talk) is paid in equal parts by
 * everybody on the bill, each from their own balance or free play. On it are the host and every guest
 * who is still in the game and not away: who is out watches for free. The host pays when out, too,
 * but not while they are gone and a guest's page runs the table (lib/game/driver.ts): that guest does. Somebody with nothing
 * left plays on and the others cover them (Alex's rule for Werewolf, 2026-12-28). The table stops only
 * when nobody has anything left.
 *
 * lib/spend-guard.ts finds out who has nothing left, lib/cost-tracking.ts moves the money.
 */
import type { Game } from '@/models/game';

type Table = Pick<Game, 'createdBy' | 'seats' | 'driver'>;
type Billed = Table & Pick<Game, 'noMoney'>;

/** Has another person ever sat down here? Without one the host pays, as always. */
export const isShared = (game: Pick<Game, 'createdBy' | 'seats'>): boolean =>
  game.seats.some((s) => s.isHuman && !!s.player && s.player !== game.createdBy);

/** The accounts on the bill, with money left or not, the host or who stands in for them first. */
export function onTheBill(game: Table): string[] {
  const guests = game.seats.flatMap((s) => (s.isHuman && s.player && s.player !== game.createdBy && s.status === 'active' && !s.away ? [s.player] : []));
  return [...new Set([game.driver || game.createdBy, ...guests])];
}

/** Who pays now. When nobody can, it is everybody again: what was already spent has to be counted. */
export function payersOf(game: Billed): string[] {
  const all = onTheBill(game);
  const able = all.filter((email) => !game.noMoney?.includes(email));
  return able.length ? able : all;
}

export interface Purse {
  paid: boolean;
  balance: number;
}

export interface Share {
  /** The part of the model's cost. */
  costUsd: number;
  /** What it takes from the account: with the markup for a paid player, the cost itself on free play. */
  chargedUsd: number;
}

const micro = (usd: number): number => Math.round((Number(usd) || 0) * 1e6);

/**
 * `costUsd` in equal parts, exact to a millionth of a dollar; the first one takes what rounding leaves.
 * A balance that doesn't cover its part is used up, and the others share the rest. Null when nobody
 * is left to take it.
 */
export function shareOut(costUsd: number, purses: Purse[], markup: number): Share[] | null {
  const shares: Share[] = purses.map(() => ({ costUsd: 0, chargedUsd: 0 }));
  const charge = (purse: Purse, cost: number) => (purse.paid ? Math.round(cost * (1 + markup)) : cost);
  let left = micro(costUsd);
  let open = purses.map((_, i) => i);
  while (open.length) {
    const part = Math.floor(left / open.length);
    const parts = new Map(open.map((i, k) => [i, k ? part : left - part * (open.length - 1)]));
    const short = open.filter((i) => {
      const due = charge(purses[i], parts.get(i)!);
      return purses[i].paid && due > 0 && due > micro(purses[i].balance);
    });
    if (!short.length) {
      for (const [i, cost] of parts) shares[i] = { costUsd: cost / 1e6, chargedUsd: charge(purses[i], cost) / 1e6 };
      return shares;
    }
    for (const i of short) {
      const balance = Math.max(0, micro(purses[i].balance));
      const cost = Math.floor(balance / (1 + markup));
      shares[i] = { costUsd: cost / 1e6, chargedUsd: balance / 1e6 };
      left -= cost;
    }
    open = open.filter((i) => !short.includes(i));
  }
  return null;
}

/** The bill as the people at the table see it: names, never accounts. Nothing at a table with one person. */
export function billFor(game: Billed & Pick<Game, 'paidBy' | 'totalGameCost'>, email: string): Game['bill'] {
  if (!isShared(game)) return undefined;
  const nameOf = (account: string) => game.seats.find((s) => s.isHuman && (s.player ?? game.createdBy) === account)?.name ?? '';
  const all = onTheBill(game);
  const broke = (account: string) => !!game.noMoney?.includes(account);
  return {
    pays: all.filter((a) => !broke(a)).map(nameOf),
    covered: all.filter(broke).map(nameOf),
    // Until the first shared call the host has paid for everything.
    mine: game.paidBy ? (game.paidBy[email] ?? 0) : email === game.createdBy ? (game.totalGameCost ?? 0) : 0,
  };
}
