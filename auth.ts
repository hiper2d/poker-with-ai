import NextAuth, { type Session } from 'next-auth';
import GitHub from 'next-auth/providers/github';
import Google from 'next-auth/providers/google';
import { isLocalPlay, localUser } from '@/lib/local/mode';

/**
 * NextAuth v5. The session email is the user key (poker_users/{email} in Firestore),
 * same model as werewolf. User upsert happens in the signIn event; the import is dynamic
 * so the Firebase Admin SDK never loads in edge/middleware contexts.
 */
const nextAuth = NextAuth({
  providers: [
    GitHub({
      clientId: process.env.GITHUB_ID!,
      clientSecret: process.env.GITHUB_SECRET!,
    }),
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
  ],
  events: {
    async signIn({ user }) {
      if (!user.email) return;
      const { upsertUser } = await import('@/app/actions/user-actions');
      await upsertUser(user.email, user.name ?? null);
    },
  },
});

export const { handlers, signIn, signOut } = nextAuth;

/** The session, read on the server. Local play (lib/local) is always signed in. */
export async function auth(): Promise<Session | null> {
  if (isLocalPlay()) {
    const { cookies } = await import('next/headers');
    return { user: localUser((await cookies()).get('local-player')?.value), expires: '2999-01-01T00:00:00.000Z' };
  }
  return nextAuth.auth();
}
