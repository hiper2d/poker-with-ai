/**
 * Finds accounts that belong to one person, and lets them share one free allowance. Server-only.
 *
 * `poker_devices/{id}` is one browser: the accounts seen on it, and hashes of its computer and its
 * address. An account that turns out to be a duplicate gets `sharesWith`, the email of the oldest
 * account of that person. Nobody is locked out and nothing is moved: lib/spend-guard.ts adds up
 * what the whole group spent (`freeGroup`).
 *
 * A wrong link is put right by hand on `poker_users/{email}`: delete `sharesWith`, set
 * `sharesWithNobody: true`. Such an account is never linked again.
 */
import { createHmac } from 'node:crypto';
import { COLLECTIONS, db, stripUndefined } from '@/lib/firebase/server';
import { logger } from '@/lib/logging/logger';
import type { SpendingUser } from '@/lib/spend-limits';
import { samePerson, type Device, type LinkReason, type Person } from './rules';
import { cleanSignals, machineKey, machineKind } from './signals';

const DEVICE_TTL_MS = 180 * 24 * 60 * 60 * 1000;
/** The newest accounts of one browser. */
const MAX_ACCOUNTS = 20;

interface StoredDevice extends Device {
  accounts: string[];
}

type Account = SpendingUser & { sharesWith?: string; sharesWithNobody?: boolean; createdAt?: number };

const users = () => db.collection(COLLECTIONS.users);
const devices = () => db.collection(COLLECTIONS.devices);

/** Keyed, so that an address can't be found again by hashing all of them. Without a secret there is no key. */
function hash(value: string | null | undefined): string | undefined {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  return value && secret ? createHmac('sha256', secret).update(value).digest('hex').slice(0, 32) : undefined;
}

export async function noteDevice(input: { id: string; email: string; ip?: string; signals: unknown; now?: number }): Promise<void> {
  const now = input.now ?? Date.now();
  const signals = cleanSignals(input.signals);
  const mine: Device = {
    machine: hash(machineKey(signals)),
    kind: machineKind(signals),
    ip: hash(input.ip),
    system: signals.platform,
    timezone: signals.timezone,
    seenAt: now,
  };
  const ref = devices().doc(input.id);
  const known = ((await ref.get()).data() as StoredDevice | undefined)?.accounts ?? [];
  const accounts = [...known.filter((a) => a !== input.email), input.email].slice(-MAX_ACCOUNTS);
  // `expireAt` stays a Date: Firestore's TTL ignores anything else.
  await ref.set({ ...stripUndefined({ ...mine, accounts }), expireAt: new Date(now + DEVICE_TTL_MS) });

  const me = await account(input.email);
  if (!me || me.sharesWithNobody) return;
  const found = new Map<string, LinkReason>(known.filter((a) => a !== input.email).map((a) => [a, 'browser']));
  const alike = await Promise.all(
    (['machine', 'ip'] as const).map(async (key) => (mine[key] ? (await devices().where(key, '==', mine[key]).get()).docs : [])),
  );
  for (const doc of alike.flat()) {
    if (doc.id === input.id) continue;
    const theirs = doc.data() as StoredDevice;
    for (const email of theirs.accounts) {
      if (email === input.email || found.has(email)) continue;
      const other = await account(email);
      const reason = other && samePerson(person(input.email, me), mine, person(email, other), theirs);
      if (reason) found.set(email, reason);
    }
  }
  if (found.size) await link(input.email, found);
}

const account = async (email: string): Promise<Account | undefined> => (await users().doc(email).get()).data() as Account | undefined;
const person = (email: string, a: Account): Person => ({ email, createdAt: a.createdAt ?? 0 });

/** All these accounts and whoever shares with them already: one group, under the oldest account. */
async function link(email: string, found: Map<string, LinkReason>): Promise<void> {
  const group = new Map<string, Account>();
  for (const name of [email, ...found.keys()]) {
    for (const [member, data] of await groupOf(name)) if (!data.sharesWithNobody) group.set(member, data);
  }
  const [oldest, ...others] = [...group].map(([name, data]) => ({ ...person(name, data), sharesWith: data.sharesWith })).sort((a, b) => a.createdAt - b.createdAt || a.email.localeCompare(b.email));
  const moved = others.filter((o) => o.sharesWith !== oldest.email);
  if (!moved.length) return;
  const batch = db.batch();
  if (oldest.sharesWith) batch.update(users().doc(oldest.email), { sharesWith: null });
  for (const o of moved) batch.update(users().doc(o.email), { sharesWith: oldest.email, sharesSince: Date.now() });
  await batch.commit();
  logger.info('accounts share one free allowance', { accounts: group.size, reasons: [...new Set(found.values())] });
}

/** The account, the one it shares with, and everybody else who does. An account by itself is a group of one. */
async function groupOf(email: string): Promise<Map<string, Account>> {
  const me = await account(email);
  if (!me) return new Map();
  const owner = me.sharesWith || email;
  const [first, sharing] = await Promise.all([
    owner === email ? me : account(owner),
    users().where('sharesWith', '==', owner).get(),
  ]);
  return new Map([
    [email, me],
    ...(first ? [[owner, first] as const] : []),
    ...sharing.docs.map((d) => [d.id, d.data() as Account] as const),
  ]);
}

/** The other accounts whose free play counts together with this one's. */
export async function sharedWith(email: string): Promise<SpendingUser[]> {
  const group = await groupOf(email);
  group.delete(email);
  return [...group.values()];
}
