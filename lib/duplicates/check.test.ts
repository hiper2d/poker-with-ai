import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

vi.mock('@/lib/firebase/server', async () => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  return {
    db: new MemoryDb(),
    FREE_POOL_DOC: 'freePlay',
    stripUndefined: (v: unknown) => JSON.parse(JSON.stringify(v)),
    COLLECTIONS: { users: 'poker_users', ledgers: 'poker_ledgers', config: 'config', devices: 'poker_devices' },
  };
});
vi.mock('@/lib/logging/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { db as realDb } from '@/lib/firebase/server';
import { assertCanSpend } from '@/lib/spend-guard';
import { updateUserMonthlySpending } from '@/lib/user-balance';
import { assertDeviceSeen, noteDevice, withSharers } from './check';

const db = realDb as unknown as MemoryDb;
const PC = { gpu: 'NVIDIA RTX 4070', screenW: 2560, screenH: 1440, timezone: 'Europe/Berlin', platform: 'Windows' };
const read = async (path: string, id: string) => (await db.collection(path).doc(id).get()).data() as Record<string, unknown>;
const owner = async (email: string) => (await read('poker_users', email)).sharesWith ?? null;

/** Own names, browsers and addresses for every test. */
let run = 0;
const p = (name: string) => `${name}.${run}@x.test`;
const join = (name: string, createdAt: number, over = {}) => db.collection('poker_users').doc(p(name)).set({ tier: 'free', createdAt, ...over });
const visit = (name: string, browser: string, ip = `ip-${browser}`, signals: unknown = {}) =>
  noteDevice({ id: `${browser}-${run}`, email: p(name), ip: `${ip}-${run}`, signals });

beforeEach(async () => {
  vi.stubEnv('AUTH_SECRET', 'test');
  run++;
  await db.collection('poker_ledgers').doc('freePlay').delete();
  await join('ada', 1);
  await join('bea', 2);
  await join('cleo', 3);
});

describe('two accounts of one person', () => {
  it('share one allowance, the oldest account has it, and nobody is locked out before it is spent', async () => {
    await visit('bea', 'b1');
    await visit('ada', 'b1');
    expect([await owner(p('ada')), await owner(p('bea'))]).toEqual([null, p('ada')]);

    await updateUserMonthlySpending(p('ada'), 1.5, 'free');
    await assertCanSpend(p('bea'));
    await updateUserMonthlySpending(p('bea'), 1.5, 'free');
    for (const name of ['ada', 'bea']) {
      await expect(assertCanSpend(p(name))).rejects.toMatchObject({ scope: 'day', message: expect.stringContaining('Your accounts share') });
    }
    await assertCanSpend(p('cleo'));
  });

  it('join groups that were found apart', async () => {
    await join('dora', 4);
    await visit('bea', 'b1');
    await visit('dora', 'b1');
    await visit('ada', 'b2');
    await visit('cleo', 'b2');
    expect(await owner(p('dora'))).toBe(p('bea'));
    await visit('dora', 'b2');
    expect(await Promise.all(['ada', 'bea', 'cleo', 'dora'].map((n) => owner(p(n))))).toEqual([null, p('ada'), p('ada'), p('ada')]);
    expect((await withSharers(p('cleo'))).others).toHaveLength(3);
  });

  it('are found in another browser of the same computer at home', async () => {
    await visit('ada', 'b1', 'home', PC);
    await visit('bea', 'b2', 'home', PC);
    await visit('cleo', 'b3', 'home', { ...PC, gpu: 'Intel UHD 620' });
    expect([await owner(p('bea')), await owner(p('cleo'))]).toEqual([p('ada'), null]);
  });

  it('stay apart once somebody has separated them by hand', async () => {
    await join('bea', 2, { sharesWithNobody: true });
    await visit('ada', 'b1');
    await visit('bea', 'b1');
    await visit('ada', 'b1');
    expect([await owner(p('ada')), await owner(p('bea'))]).toEqual([null, null]);
  });
});

describe('a wrong link', () => {
  it('is undone with one field, on the oldest account as well as on the younger', async () => {
    for (const name of ['ada', 'bea', 'cleo']) await visit(name, 'b1');
    await updateUserMonthlySpending(p('bea'), 3, 'free');
    await expect(assertCanSpend(p('ada'))).rejects.toMatchObject({ scope: 'day' });
    await db.collection('poker_users').doc(p('ada')).update({ sharesWithNobody: true });
    await assertCanSpend(p('ada'));
    await expect(assertCanSpend(p('cleo'))).rejects.toMatchObject({ scope: 'day' });

    await visit('cleo', 'b1');
    expect([await owner(p('ada')), await owner(p('bea')), await owner(p('cleo'))]).toEqual([null, null, p('bea')]);
    await assertCanSpend(p('ada'));
  });
});

describe('checks at the same moment', () => {
  it('leave one group and no chain', async () => {
    await visit('ada', 'b1');
    await visit('bea', 'b2');
    await Promise.all([visit('bea', 'b1'), visit('cleo', 'b2')]);
    expect([await owner(p('bea')), await owner(p('cleo'))]).toEqual([p('ada'), p('ada')]);
  });
});

describe('a free table', () => {
  it('needs a recent check', async () => {
    await expect(assertDeviceSeen(p('ada'))).rejects.toThrow('device check');
    await visit('ada', 'b1');
    await assertDeviceSeen(p('ada'));
    await expect(assertDeviceSeen(p('ada'), Date.now() + 3 * 86_400_000)).rejects.toThrow('device check');
  });
});

describe('what is kept of a browser', () => {
  it('is hashes, no address and no hardware, with a date to forget it', async () => {
    await visit('ada', 'b1', '203.0.113.7', PC);
    const stored = await read('poker_devices', `b1-${run}`);
    expect(JSON.stringify(stored)).not.toMatch(/203\.0|RTX|2560/);
    expect(stored).toMatchObject({ kind: 'pc', system: 'Windows', accounts: [p('ada')], expireAt: expect.any(Date) });
  });

  it('has no keys without a secret, so nobody is linked by them', async () => {
    vi.stubEnv('AUTH_SECRET', undefined);
    vi.stubEnv('NEXTAUTH_SECRET', undefined);
    await visit('ada', 'b1', 'home', PC);
    await visit('bea', 'b2', 'home', PC);
    expect(await owner(p('bea'))).toBeNull();
    expect(await read('poker_devices', `b1-${run}`)).not.toHaveProperty('ip');
  });
});
