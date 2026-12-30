'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { joinTable, type OpenTable } from '@/app/actions/join-actions';
import { Avatar, Button } from '@/components/ui';
import { NAME_MAX_LENGTH } from '@/lib/game/join';

/** Pick a character, say who you are, sit down in their place. */
export default function JoinForm({ gameId, inviteKey, places, paid }: { gameId: string; inviteKey: string } & Pick<OpenTable, 'places' | 'paid'>) {
  const router = useRouter();
  const [place, setPlace] = useState(places[0].name);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const sit = () =>
    start(async () => {
      setProblem(null);
      try {
        const wrong = await joinTable(gameId, inviteKey, { name, place });
        if (wrong) setProblem(wrong);
        else router.push(`/games/${gameId}`);
      } catch {
        setProblem('That didn\'t work. Try again in a moment.');
      }
    });

  return (
    <form
      className="mt-8 flex flex-col gap-7"
      onSubmit={(e) => {
        e.preventDefault();
        sit();
      }}
    >
      <fieldset>
        <legend className="mb-3 font-serif text-2xl text-cream">Whose place do you take?</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {places.map((p) => (
            <label
              key={p.name}
              className={`r-md flex cursor-pointer gap-3 border bg-panel p-4 transition focus-within:border-gold-pale ${place === p.name ? 'border-gold' : 'border-line hover:border-gold-dark'}`}
            >
              <input type="radio" name="place" value={p.name} checked={place === p.name} onChange={() => setPlace(p.name)} className="sr-only" />
              <Avatar name={p.name} size="sm" />
              <span className="min-w-0">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-serif text-xl leading-tight text-cream">{p.name}</span>
                  <span className="flex-none text-[13px] tabular-nums text-gold">{p.chips.toLocaleString('en-US')}</span>
                </span>
                <span className="mt-1 line-clamp-3 text-[13px] leading-snug text-sage">{p.story}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="join-name" className="mb-2 block font-serif text-2xl text-cream">Your name at the table</label>
        <input
          id="join-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={NAME_MAX_LENGTH}
          placeholder="Rita"
          className="r-sm w-full max-w-sm border border-line bg-transparent px-4 py-2.5 text-[16px] text-cream outline-none placeholder:text-sage focus:border-gold"
        />
      </div>
      <p className="max-w-[58ch] text-[14px] leading-relaxed text-sage">
        The players share what the AI characters cost in equal parts. Your part comes from {paid ? 'your balance' : 'your free play'}, as long as
        you are in the game. Somebody with nothing left plays on, and the others cover it.
      </p>
      {problem && <p role="alert" className="text-[14px] text-loss">{problem}</p>}
      <Button type="submit" variant="gold" size="lg" disabled={busy || !name.trim()} className="self-start">
        {busy ? 'Sitting down...' : `Sit down for ${place}`}
      </Button>
    </form>
  );
}
