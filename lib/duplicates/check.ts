/**
 * Finds accounts that belong to one person, and lets them share one free allowance. Server-only.
 *
 * `poker_devices/{id}` is one browser: the accounts seen on it, and hashes of its computer and its
 * address. An account that turns out to be a duplicate gets `sharesWith`, the email of the oldest
 * account of that person. Nobody is locked out and nothing is moved: lib/spend-guard.ts adds up
 * what the whole group spent (`freeGroup`).
 *
 * A wrong link is put right by hand: `sharesWithNobody: true` on the account that should be alone, in
 * `poker_users/{email}`. It counts for itself from then on, whatever else is stored, and is never linked.
 */
import { createHmac } from 'node:crypto';
import { COLLECTIONS, db, stripUndefined } from '@/lib/firebase/server';
import { logger } from '@/lib/logging/logger';
import { PlayerError } from '@/lib/player-error';
import type { SpendingUser } from '@/lib/spend-limits';
import type { PokerUser } from '@/models/user';
import { numberedStem, samePerson, type Device, type LinkReason, type Person } from './rules';
import { cleanSignals, machineKey, machineKind } from './signals';

const DEVICE_TTL_MS = 180 * 24 * 60 * 60 * 1000;
/** The newest accounts of one browser. */
const MAX_ACCOUNTS = 20;
/** Browsers looked at per check: an address can have hundreds behind it. */
const MAX_ALIKE = 60;

interface StoredDevice extends Device {
  accounts: string[];
}

type Account = SpendingUser & Pick<Partial<PokerUser>, 'sharesWith' | 'sharesWithNobody' | 'createdAt' | 'deviceSeenAt'>;
type Read = Pick<FirebaseFirestore.Transaction, 'get'>;

const users = () => db.collection(COLLECTIONS.users);
const devices = () => db.collection(COLLECTIONS.devices);

/** Keyed, so that an address can't be found again by hashing all of them. Without a secret there is no key. */
function hash(value: string | null | undefined): string | undefined {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  return value && secret ? createHmac('sha256', secret).update(value).digest('hex').slice(0, 32) : undefined;
}

export async function noteDevice(input: { id: string; email: string; ip?: string; signals: unknown; now?: number }): Promise<void> {
  const { id, email, now = Date.now() } = input;
  const signals = cleanSignals(input.signals);
  const mine: Device = {
    machine: hash(machineKey(signals)),
    kind: machineKind(signals),
    ip: hash(input.ip),
    system: signals.platform,
    timezone: signals.timezone,
    seenAt: now,
  };
  const ref = devices().doc(id);
  const known = await db.runTransaction(async (tx) => {
    const before = ((await tx.get(ref)).data() as StoredDevice | undefined)?.accounts ?? [];
    const accounts = [...before.filter((a) => a !== email), email].slice(-MAX_ACCOUNTS);
    // `expireAt` stays a Date: Firestore's TTL ignores anything else.
    tx.set(ref, { ...stripUndefined({ ...mine, accounts }), expireAt: new Date(now + DEVICE_TTL_MS) });
    return before.filter((a) => a !== email);
  });

  const me = (await users().doc(email).get()).data() as Account | undefined;
  await users().doc(email).set({ deviceSeenAt: now }, { merge: true });
  if (me?.sharesWithNobody) return;
  const found = new Map<string, LinkReason>(known.map((a) => [a, 'browser']));
  const self = person(email, me);

  // The computer alone is only asked for where it can link: a PC and a numbered name (rules.ts).
  const alike = await Promise.all([
    mine.ip ? devices().where('ip', '==', mine.ip).limit(MAX_ALIKE).get() : null,
    mine.machine && mine.kind === 'pc' && numberedStem(email) ? devices().where('machine', '==', mine.machine).limit(MAX_ALIKE).get() : null,
  ]);
  const candidates = new Map<string, StoredDevice[]>();
  for (const doc of alike.flatMap((result) => result?.docs ?? [])) {
    if (doc.id === id) continue;
    const theirs = doc.data() as StoredDevice;
    for (const other of theirs.accounts) {
      if (other === email || found.has(other)) continue;
      // Most neighbours fall out here, before their account is read. The date is checked below.
      if (!samePerson(self, mine, { ...self, email: other }, theirs)) continue;
      candidates.set(other, [...(candidates.get(other) ?? []), theirs]);
    }
  }
  await Promise.all(
    [...candidates].map(async ([other, seen]) => {
      const account = (await users().doc(other).get()).data() as Account | undefined;
      const reason = account && seen.map((theirs) => samePerson(self, mine, person(other, account), theirs)).find(Boolean);
      if (reason) found.set(other, reason);
    }),
  );
  if (found.size) await link(email, found);
}

const person = (email: string, a: Account | undefined): Person => ({ email, createdAt: a?.createdAt ?? 0 });

/** All these accounts and whoever shares with them already: one group, under the oldest account. */
async function link(email: string, found: Map<string, LinkReason>): Promise<void> {
  const size = await db.runTransaction(async (tx) => {
    const group = new Map<string, Account>();
    for (const name of [email, ...found.keys()]) {
      const data = (await tx.get(users().doc(name))).data() as Account | undefined;
      if (data) for (const [member, account] of await groupOf(name, data, tx)) group.set(member, account);
    }
    const all = [...group].filter(([, a]) => !a.sharesWithNobody).map(([name, a]) => ({ ...person(name, a), sharesWith: a.sharesWith }));
    const [oldest, ...others] = all.sort((a, b) => a.createdAt - b.createdAt || a.email.localeCompare(b.email));
    const moved = others.filter((o) => o.sharesWith !== oldest.email);
    if (!moved.length) return 0;
    if (oldest.sharesWith) tx.update(users().doc(oldest.email), { sharesWith: null });
    for (const o of moved) tx.update(users().doc(o.email), { sharesWith: oldest.email, sharesSince: Date.now() });
    return all.length;
  });
  if (size) logger.info('accounts share one free allowance', { accounts: size, reasons: [...new Set(found.values())] });
}

const sharersOf = (owner: string) => users().where('sharesWith', '==', owner);

/**
 * The account, the one it shares with, and everybody else who does. An account by itself is a group
 * of one, and one that was separated by hand is always by itself.
 */
async function groupOf(email: string, me: Account, read: Read, sharers?: Promise<FirebaseFirestore.QuerySnapshot>): Promise<Map<string, Account>> {
  const group = new Map([[email, me]]);
  if (me.sharesWithNobody) return group;
  const owner = me.sharesWith || email;
  if (owner !== email) {
    const first = (await read.get(users().doc(owner))).data() as Account | undefined;
    if (first) group.set(owner, first);
  }
  const sharing = await (owner === email && sharers ? sharers : read.get(sharersOf(owner)));
  for (const doc of sharing.docs) group.set(doc.id, doc.data() as Account);
  for (const [name, account] of group) if (account.sharesWithNobody) group.delete(name);
  return group;
}

/**
 * The account and the others whose free play counts together with it. This runs before every model
 * call, so for an account that owns its allowance everything is asked at once.
 */
export async function withSharers(email: string): Promise<{ user: SpendingUser | undefined; others: SpendingUser[] }> {
  const sharers = sharersOf(email).get();
  const [user] = await Promise.all([users().doc(email).get(), sharers]);
  const me = user.data() as Account | undefined;
  if (!me) return { user: undefined, others: [] };
  const direct = { get: (ref: { get(): Promise<unknown> }) => ref.get() } as unknown as Read;
  const group = await groupOf(email, me, direct, sharers);
  group.delete(email);
  return { user: me, others: [...group.values()] };
}

/** How long a check is good for. The page repeats it every day and whenever the new table page opens. */
const CHECK_MS = 2 * 24 * 60 * 60 * 1000;

/** A free table needs the check: without this, blocking one request would be enough to get around it. */
export async function assertDeviceSeen(email: string, now: number = Date.now()): Promise<void> {
  const seen = ((await users().doc(email).get()).data() as Account | undefined)?.deviceSeenAt ?? 0;
  if (now - seen > CHECK_MS) throw new PlayerError('Free play needs the device check, and it could not run in this browser. Reload the page. If you block scripts or cookies here, allow them for this site.');
}
