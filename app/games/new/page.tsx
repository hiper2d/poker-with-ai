import { auth } from '@/auth';
import Link from 'next/link';
import { newTableProblem } from '@/app/actions/game-actions';
import NewGameForm from '@/components/NewGameForm';

export default async function NewGamePage() {
  const session = await auth();
  if (!session?.user) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <p className="text-sm text-sage">Sign in to host a table.</p>
      </main>
    );
  }
  const problem = await newTableProblem();
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-9">
      <div className="label-caps mb-1.5">Host</div>
      <h1 className="mb-7 font-serif text-5xl leading-none text-cream">Build the table</h1>
      {problem ? (
        <div className="r-md border border-line bg-panel p-5">
          <p className="text-[15px] leading-relaxed text-cream">{problem}</p>
          <Link href="/games" className="btn-gold mt-4 inline-flex min-h-[46px] items-center px-5 text-[13px]">
            Back to your tables
          </Link>
        </div>
      ) : (
        <NewGameForm />
      )}
    </main>
  );
}
