/**
 * An error whose message is written for the player. Next.js replaces the message of anything a server
 * action throws in production, but it leaves a digest alone that the error already has: so the message travels
 * there, and `playerMessage` reads it on the page. Every other error stays private.
 */
const SAYS = 'say:';

export class PlayerError extends Error {
  readonly digest: string;
  constructor(message: string) {
    super(message);
    this.name = 'PlayerError';
    this.digest = SAYS + message;
  }
}

/** What to show for something a server action threw. */
export function playerMessage(error: unknown): string {
  const digest = (error as { digest?: unknown } | null)?.digest;
  if (typeof digest === 'string' && digest.startsWith(SAYS)) return digest.slice(SAYS.length);
  // In development the real message helps, and only there is it one.
  if (process.env.NODE_ENV === 'development' && error instanceof Error) return error.message;
  return 'Something went wrong on our side. Try again in a moment.';
}
