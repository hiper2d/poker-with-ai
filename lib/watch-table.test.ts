import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { msg } from '@/lib/game/test-fixtures';
import type { GameMessage } from '@/models/game';

type Snap = { exists: () => boolean; data: () => unknown; metadata: { fromCache: boolean } };
const fire = vi.hoisted(() => ({
  next: null as null | ((s: unknown) => void),
  fail: null as null | ((e: { code: string }) => void),
  path: [] as string[],
  off: vi.fn(),
  pass: vi.fn(),
  myView: vi.fn(),
  all: vi.fn(),
}));
vi.mock('@/config/firebase-client', () => ({ CAN_LISTEN: true, FIREBASE_WEB_CONFIG: {} }));
vi.mock('@/app/actions/live-actions', () => ({ livePass: fire.pass, myView: fire.myView }));
vi.mock('@/app/actions/game-actions', () => ({ getGameMessages: fire.all }));
vi.mock('firebase/app', () => ({ getApps: () => [], initializeApp: () => ({}) }));
vi.mock('firebase/auth', () => ({ getAuth: vi.fn(), inMemoryPersistence: {}, initializeAuth: () => ({ currentUser: null }), signInWithCustomToken: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  getFirestore: () => ({}),
  doc: (_db: unknown, ...path: string[]) => (fire.path = path),
  onSnapshot: (_doc: unknown, _options: unknown, next: (s: unknown) => void, fail: (e: { code: string }) => void) => {
    Object.assign(fire, { next, fail });
    return fire.off;
  },
}));

import { watchTable } from './watch-table';

const log = (...n: number[]) => n.map((i) => msg(i, 'GAME_ACTION', `m${i}`));
const view = (mark: string, ...n: number[]) => ({ mark, game: JSON.stringify({ id: mark }), messages: JSON.stringify(log(...n)) });
const there = (v: unknown): Snap => ({ exists: () => true, data: () => v, metadata: { fromCache: false } });
const missing = (fromCache = false): Snap => ({ exists: () => false, data: () => undefined, metadata: { fromCache } });

let stop = () => {};
let known: GameMessage[];
const onChange = vi.fn();
const onGone = vi.fn();
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
async function start(listens = true) {
  stop = watchTable('g', () => known, onChange, onGone);
  // The SDK is imported on demand, which takes a few turns of the loop.
  await vi.waitFor(() => expect(listens ? fire.next : fire.pass.mock.settledResults[0]).toBeTruthy());
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.assign(fire, { next: null, fail: null });
  known = log(1, 2);
  fire.pass.mockResolvedValue({ token: 't', uid: 'poker_me' });
  fire.myView.mockResolvedValue(null);
  onChange.mockReturnValue(true);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe('listening to a table', () => {
  it('listens to its own document and hands on the view with all messages', async () => {
    await start();
    expect(fire.path).toEqual(['poker_views', 'g__poker_me']);
    fire.next!(there(view('a', 2, 3)));
    await settle();
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ game: { id: 'a' }, messages: log(1, 2, 3) });
    expect(fire.myView).not.toHaveBeenCalled();
  });
  it('fetches the whole log when messages in between are missing', async () => {
    fire.all.mockResolvedValue(log(1, 2, 3, 4, 5));
    await start();
    fire.next!(there(view('a', 5)));
    await settle();
    expect(onChange.mock.calls[0][0].messages).toEqual(log(1, 2, 3, 4, 5));
  });
  it('offers a refused view again, and only the newest one', async () => {
    onChange.mockReturnValueOnce(false);
    await start();
    fire.next!(there(view('a')));
    await settle();
    fire.next!(there(view('b')));
    await settle(1000);
    expect(onChange.mock.calls.map(([now]) => now.game.id)).toEqual(['a', 'b']);
  });
  it('says when the table is deleted, but not for one without a view or without a connection', async () => {
    await start();
    fire.next!(missing());
    fire.next!(there(view('a')));
    fire.next!(missing(true));
    await settle();
    expect(onGone).not.toHaveBeenCalled();
    fire.next!(missing());
    expect(onGone).toHaveBeenCalledOnce();
  });
  it('asks the server when Firebase refuses', async () => {
    await start();
    fire.myView.mockResolvedValueOnce(view('a', 3));
    fire.fail!({ code: 'permission-denied' });
    await settle(4100);
    expect(onChange).toHaveBeenCalledOnce();
  });
  it('asks the server while the connection is lost, and stops when it is back', async () => {
    await start();
    fire.next!(missing(true));
    await settle(8100);
    expect(fire.myView).toHaveBeenCalledTimes(2);
    fire.next!(there(view('a', 3)));
    await settle(8100);
    expect(fire.myView).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledOnce();
  });
  it('asks the server when there is no pass', async () => {
    fire.pass.mockResolvedValue(null);
    await start(false);
    fire.myView.mockResolvedValueOnce(view('a', 3)).mockResolvedValueOnce('none');
    await settle(4100);
    expect(onChange).toHaveBeenCalledOnce();
    await settle(4100);
    expect(onGone).toHaveBeenCalledOnce();
  });
  it('is quiet after the page is left', async () => {
    await start();
    stop();
    expect(fire.off).toHaveBeenCalled();
    fire.next!(there(view('a')));
    await settle(5000);
    expect(onChange).not.toHaveBeenCalled();
  });
});
