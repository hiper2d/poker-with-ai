/**
 * A page follows its table: what others do appears without a reload (docs/plan-multiplayer.md).
 * This is the local stand-in, which asks the server every second. In production the browser will listen to its
 * own document in Firestore instead, behind the same function.
 */
import { tableNow, type TableNow } from '@/app/actions/join-actions';

const ASK_MS = 1000;

/** `onChange` gets the player's own view. It returns false when it can't take it now, and gets it again. `onGone`: the table was deleted. */
export function watchTable(gameId: string, onChange: (now: TableNow) => boolean, onGone: () => void): () => void {
  let stopped = false;
  let seen = '';
  let timer: ReturnType<typeof setTimeout>;
  const ask = async () => {
    try {
      const now = await tableNow(gameId, seen);
      if (stopped) return;
      if (now === 'gone') return onGone();
      if (now && onChange(now)) seen = now.mark;
    } catch {
      // The connection comes back, or it doesn't: the next question tells.
    }
    if (!stopped) timer = setTimeout(ask, ASK_MS);
  };
  timer = setTimeout(ask, ASK_MS);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
