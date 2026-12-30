import { FieldValue } from 'firebase-admin/firestore';
import { describe, expect, it } from 'vitest';
import { MemoryDb } from './memory-db';

describe('MemoryDb', () => {
  it('returns copies, so nobody edits the stored document by accident', async () => {
    const ref = new MemoryDb().collection('games').doc('a');
    await ref.set({ seats: [{ stack: 1 }], when: new Date(5) });
    const read = (await ref.get()).data()!;
    (read.seats as { stack: number }[])[0].stack = 99;
    expect((await ref.get()).data()).toEqual({ seats: [{ stack: 1 }], when: new Date(5) });
  });

  it('updates dotted paths, applies field values, and refuses a missing document', async () => {
    const ref = new MemoryDb().collection('games').doc('a');
    await expect(ref.update({ x: 1 })).rejects.toThrow(/NOT_FOUND/);
    await ref.set({ images: { status: 'pending' }, old: 1 });
    await ref.update({ 'images.status': 'ready', 'images.refusals': FieldValue.arrayUnion('r1'), old: FieldValue.delete() });
    expect((await ref.get()).data()).toEqual({ images: { status: 'ready', refusals: ['r1'] } });
  });

  it('merges a set, and keeps a subcollection out of its parent collection', async () => {
    const db = new MemoryDb();
    const ref = db.collection('users').doc('u');
    await ref.set({ tier: 'free', a: { b: 1 } });
    await ref.set({ a: { c: 2 } }, { merge: true });
    expect((await ref.get()).data()).toEqual({ tier: 'free', a: { b: 1, c: 2 } });
    await ref.collection('messages').doc('2').set({ n: 2 });
    await ref.collection('messages').doc('1').set({ n: 1 });
    expect((await db.collection('users').get()).size).toBe(1);
    const messages = await ref.collection('messages').orderBy('__name__').get();
    expect(messages.docs.map((d) => d.data()?.n)).toEqual([1, 2]);
    await db.recursiveDelete(ref);
    expect((await ref.collection('messages').get()).empty).toBe(true);
  });

  it('runs a transaction again when what a query found has changed', async () => {
    const db = new MemoryDb();
    const all = db.collection('c').where('k', '==', 1);
    let runs = 0;
    const seen = await db.runTransaction(async (tx) => {
      const found = await tx.get(all);
      if (++runs === 1) await db.collection('c').doc('late').set({ k: 1 });
      return found.size;
    });
    expect([runs, seen]).toEqual([2, 1]);
    await db.collection('c').doc('more').set({ k: 1 });
    expect((await all.limit(1).get()).size).toBe(1);
  });

  it('loses no increment when transactions overlap', async () => {
    const db = new MemoryDb();
    const ref = db.collection('c').doc('n');
    await ref.set({ n: 0 });
    const add = () =>
      db.runTransaction(async (tx) => {
        const n = (await tx.get(ref)).data()!.n as number;
        await Promise.resolve();
        tx.update(ref, { n: n + 1 });
      });
    await Promise.all([add(), add(), add()]);
    expect((await ref.get()).data()).toEqual({ n: 3 });
  });

  it('writes nothing when the transaction throws, and insists on reads first', async () => {
    const db = new MemoryDb();
    const ref = db.collection('c').doc('n');
    await ref.set({ n: 0 });
    await expect(db.runTransaction(async (tx) => { tx.update(ref, { n: 1 }); throw new Error('no'); })).rejects.toThrow('no');
    await expect(db.runTransaction(async (tx) => { tx.update(ref, { n: 1 }); await tx.get(ref); })).rejects.toThrow(/reads/);
    expect((await ref.get()).data()).toEqual({ n: 0 });
  });
});
