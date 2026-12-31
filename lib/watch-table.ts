/**
 * A page follows its table: what others do appears without a reload (docs/plan-multiplayer.md).
 *
 * After every action the server writes each player's own view (lib/live/views.ts). The browser listens to its
 * own document in Firestore. Where it can't (local play, or Firebase refuses), it asks the server for the same document.
 */
import type { Firestore } from 'firebase/firestore';
import { getGameMessages } from '@/app/actions/game-actions';
import { livePass, myView } from '@/app/actions/live-actions';
import { CAN_LISTEN, FIREBASE_WEB_CONFIG } from '@/config/firebase-client';
import { viewId, withTail, type StoredView } from '@/lib/game/live-view';
import type { Game, GameMessage } from '@/models/game';

export interface TableNow {
  game: Game;
  messages: GameMessage[];
}

type View = Pick<StoredView, 'game' | 'messages' | 'mark'>;

/** Asking the server: every second in local play, slower where it only stands in for a listener that failed. */
const ASK_MS = CAN_LISTEN ? 4000 : 1000;
/** A view the page couldn't take, because a step of its own was on the way, is offered again. */
const AGAIN_MS = 300;

/**
 * `known` are the messages the page has. `onChange` gets the player's own view and returns false when it can't take
 * it now. `onGone`: the table was deleted.
 */
export function watchTable(gameId: string, known: () => GameMessage[], onChange: (now: TableNow) => boolean, onGone: () => void): () => void {
  let stopped = false;
  let latest: View | null = null;
  let parsed: { mark: string; game: Game } | null = null;
  let taken = '';
  let had = false;
  let offering = false;
  let stopListening = () => {};
  let stopAsking: (() => void) | null = null;
  const stopSource = () => {
    stopListening();
    stopAsking?.();
  };

  /** Only the newest view counts: one that arrives meanwhile takes the place of the one that waits. */
  const offer = async () => {
    if (offering) return;
    offering = true;
    while (!stopped && latest && latest.mark !== taken) {
      const view: View = latest;
      try {
        const messages = withTail(known(), JSON.parse(view.messages)) ?? (await getGameMessages(gameId));
        if (stopped) break;
        // The same object while it is the same view, so the page can tell one that is offered again.
        if (parsed?.mark !== view.mark) parsed = { mark: view.mark, game: JSON.parse(view.game) };
        if (onChange({ game: parsed.game, messages })) {
          taken = view.mark;
          continue;
        }
      } catch {
        // The messages in between didn't come. Again in a moment.
      }
      await new Promise((r) => setTimeout(r, AGAIN_MS));
    }
    offering = false;
  };
  const arrived = (view: View | null) => {
    if (stopped) return;
    if (view) {
      had = true;
      latest = view;
      void offer();
    } else if (had) {
      stopped = true;
      stopSource();
      onGone();
    }
  };

  const ask = () => {
    if (stopAsking || stopped) return;
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const next = async () => {
      try {
        const view = await myView(gameId, latest?.mark ?? '');
        if (over) return;
        if (view) arrived(view === 'none' ? null : view);
      } catch {
        // The connection comes back, or it doesn't: the next question tells.
      }
      if (!stopped && !over) timer = setTimeout(next, ASK_MS);
    };
    timer = setTimeout(next, ASK_MS);
    stopAsking = () => {
      over = true;
      clearTimeout(timer);
      stopAsking = null;
    };
  };

  const listen = async () => {
    const client = await connect();
    if (stopped) return;
    if (!client) return ask();
    const { doc, onSnapshot } = await import('firebase/firestore');
    if (stopped) return;
    stopListening = onSnapshot(
      doc(client.db, 'poker_views', viewId(gameId, client.uid)),
      // Told of the connection, too: Firebase reports a lost or blocked one as an answer from its cache, never as an error.
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.fromCache) return ask();
        stopAsking?.();
        arrived(snapshot.exists() ? (snapshot.data() as StoredView) : null);
      },
      (error) => {
        console.warn('The table can\'t be listened to, asking the server instead', error.code);
        ask();
      },
    );
  };
  if (CAN_LISTEN) void listen().catch(ask);
  else ask();

  return () => {
    stopped = true;
    stopSource();
  };
}

/** Signed in to Firebase as this player. Kept in memory only, so nothing stays in the browser. The SDK is loaded here, not with the page. */
async function connect(): Promise<{ db: Firestore; uid: string } | null> {
  const pass = await livePass();
  if (!pass) return null;
  const [{ getApps, initializeApp }, { getAuth, inMemoryPersistence, initializeAuth, signInWithCustomToken }, { getFirestore }] =
    await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
  const running = getApps()[0];
  const app = running ?? initializeApp(FIREBASE_WEB_CONFIG);
  const auth = running ? getAuth(app) : initializeAuth(app, { persistence: inMemoryPersistence });
  if (auth.currentUser?.uid !== pass.uid) await signInWithCustomToken(auth, pass.token);
  return { db: getFirestore(app), uid: pass.uid };
}
