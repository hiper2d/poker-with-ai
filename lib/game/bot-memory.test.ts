import { expect, it, vi } from 'vitest';
import type { MemoryDb } from '@/lib/local/memory-db';

vi.mock('@/lib/firebase/server', async () => {
  const { MemoryDb } = await import('@/lib/local/memory-db');
  return { db: new MemoryDb(), COLLECTIONS: { games: 'poker_games', turns: 'poker_turns' }, stripUndefined: (v: unknown) => JSON.parse(JSON.stringify(v)) };
});

import type { BotTurnRecord } from '@/lib/ai/context/history';
import { fetchMessages } from '@/lib/actions/messages';
import { db as realDb } from '@/lib/firebase/server';
import type { Game } from '@/models/game';
import { fetchTurns, saveSpoken } from './bot-memory';
import { gameWith } from './test-fixtures';

const db = realDb as unknown as MemoryDb;
const queue = [{ kind: 'REPLY', actor: 'Vex' }, { kind: 'REPLY', actor: 'Mara' }] as unknown as Game['chatQueue'];
const turn = { bot: 'Vex' } as unknown as BotTurnRecord;
const words = { recipientName: 'ALL', authorName: 'Vex', msg: 'Hm.', messageType: 'BOT_ANSWER' as const, handNumber: 1 };
const game = db.collection('poker_games').doc('g');
const now = async () => [(await fetchMessages('g')).map((m) => m.msg), (await fetchTurns('g', gameWith({}).bots[0])).length, ((await game.get()).data() as unknown as Game | undefined)?.chatQueue.length];

it('saves the words, the turn and the queue together, and nothing for a table that is gone', async () => {
  await expect(saveSpoken('g', turn, words)).rejects.toThrow('not found');
  expect(await now()).toEqual([[], 0, undefined]);
  await game.set({ ...(gameWith({ id: 'g', chatQueue: queue }) as unknown as Record<string, unknown>) });
  expect(await saveSpoken('g', turn, words)).toMatchObject([{ actor: 'Mara' }]);
  expect(await now()).toEqual([['Hm.'], 1, 1]);
  expect(await saveSpoken('g', turn, null)).toEqual([]);
  expect(await now()).toEqual([['Hm.'], 2, 0]);
});
