import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

vi.mock('@/lib/firebase/server', async () => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  return {
    db: new MemoryDb(),
    COLLECTIONS: { games: 'poker_games' },
    stripUndefined: <T,>(value: T): T => JSON.parse(JSON.stringify(value)),
  };
});

import { db as realDb } from '@/lib/firebase/server';
import { fetchMessages } from '@/lib/actions/messages';
import { updateFeelings } from './feelings';
import { talkChanges, type Nudge } from './talk';
import { gameWith } from './test-fixtures';

const db = realDb as unknown as MemoryDb;
const insult: Nudge[] = [{ listener: 'Vex', speaker: 'Paul', style: { push: 'provokes', probability: 0.9 }, relation: 'colder' }];

beforeEach(async () => {
  await db.collection('poker_games').doc('g').set(gameWith({ id: 'g' }) as never);
});

describe('updateFeelings', () => {
  it('stores the step and says why in the log', async () => {
    const stored = await updateFeelings('g', (now) => talkChanges(now, insult));
    expect(stored.playStyles?.Vex.style).toBe('bold');
    expect(stored.relations?.Vex.Paul.relation).toBe('dislikes');
    expect((await fetchMessages('g')).map((m) => m.messageType)).toEqual(['PLAY_STYLE', 'RELATION']);
  });

  it('the same words judged in two tabs count once', async () => {
    await Promise.all([1, 2].map(() => updateFeelings('g', (now) => talkChanges(now, insult))));
    const stored = await updateFeelings('g', () => ({ styles: [], relations: [] }));
    expect(stored.relations?.Vex.Paul.relation).toBe('dislikes');
    expect(await fetchMessages('g')).toHaveLength(2);
  });

  it('a pot later in the hand keeps the mark that words already counted', async () => {
    await updateFeelings('g', (now) => talkChanges(now, insult));
    const lost = { name: 'Vex', style: 'reckless' as const, since: 4, reason: 'r', text: 't' };
    const stored = await updateFeelings('g', () => ({ styles: [lost], relations: [] }));
    expect(stored.playStyles?.Vex).toEqual({ style: 'reckless', since: 4, reason: 'r', talk: 4 });
  });
});
