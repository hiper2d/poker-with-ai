/**
 * An error whose message is written for the player. Next.js replaces the message of anything a
 * server action throws in production, so an action that wants to say something has to return it:
 * catch this class and hand its message back as data. Every other error stays private.
 */
export class PlayerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlayerError';
  }
}
