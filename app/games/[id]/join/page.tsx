import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { tableToJoin } from '@/app/actions/join-actions';
import { auth, signIn } from '@/auth';
import JoinForm from '@/components/JoinForm';

export const metadata: Metadata = { title: 'Your seat is waiting', robots: { index: false } };

function Notice({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-start justify-center gap-4 px-5 py-9">
      <h1 className="font-serif text-4xl leading-tight text-cream">{title}</h1>
      <p className="text-[15px] leading-relaxed text-sage">{text}</p>
      {children}
    </main>
  );
}

export default async function JoinPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ key?: string }> }) {
  const { id } = await params;
  const { key = '' } = await searchParams;
  const session = await auth();
  if (!session?.user) {
    const back = `/games/${encodeURIComponent(id)}/join?key=${encodeURIComponent(key)}`;
    return (
      <Notice title="A friend has kept you a seat" text="Sign in to see the table and pick your place. What the AI characters cost is shared equally by the players, and a free account has free play every day.">
        <div className="flex flex-wrap gap-3">
          {(['google', 'github'] as const).map((provider) => (
            <form key={provider} action={async () => { 'use server'; await signIn(provider, { redirectTo: back }); }}>
              <button className={`${provider === 'google' ? 'btn-gold' : 'btn-moss'} flex min-h-[52px] items-center px-6 text-sm`}>
                Sit down with {provider === 'google' ? 'Google' : 'GitHub'}
              </button>
            </form>
          ))}
        </div>
      </Notice>
    );
  }
  const table = await tableToJoin(id, key);
  if (table?.seated) redirect(`/games/${id}`);
  if (!table || !table.places.length) {
    return (
      <Notice
        title={table ? 'Every seat is taken' : 'This invite is not valid any more'}
        text={table ? 'There is no character left whose place you could take.' : 'Ask your friend for a new link, or open a table of your own.'}
      >
        <Link href="/games/new" className="btn-gold inline-flex min-h-[46px] items-center px-5 text-[13px]">Host a table</Link>
      </Notice>
    );
  }
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-9">
      <p className="mb-1.5 text-[13px] text-sage">{table.host} invites you to</p>
      <h1 className="font-serif text-4xl leading-tight text-cream md:text-5xl">{table.theme}</h1>
      <p className="mt-4 max-w-[62ch] font-serif text-lg italic leading-relaxed text-body">{table.scene}</p>
      <JoinForm gameId={id} inviteKey={key} places={table.places} paid={table.paid} />
    </main>
  );
}
