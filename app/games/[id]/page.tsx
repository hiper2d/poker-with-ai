import { getGame, getGameMessages } from '@/app/actions/game-actions';
import { auth } from '@/auth';
import GameRoom from '@/components/GameRoom';
import { INVITES_OPEN } from '@/config/game';

export default async function GamePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <p className="text-zinc-400">Sign in to view this game.</p>
      </main>
    );
  }
  const [game, messages] = await Promise.all([getGame(id), getGameMessages(id)]);
  return (
    <main className="flex flex-1 flex-col">
      {/* A rematch leads from one table to the next: nothing of the old page may stay. */}
      <GameRoom key={id} game={game} messages={messages} shared={INVITES_OPEN} />
    </main>
  );
}
