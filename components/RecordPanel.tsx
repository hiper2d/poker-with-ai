import { CapsLabel, Panel } from '@/components/ui';
import { nameFor, nextName, type PlayerRecord } from '@/lib/game/record';
import { nameList, ordinal } from '@/lib/game/result-view';

/** What a player has made of their nights: the name, the sums, and on the profile the last tables. */
export default function RecordPanel({ record, nights = 0, className = '' }: { record: PlayerRecord; /** How many of the last nights to list. */ nights?: number; className?: string }) {
  const next = nextName(record.dares);
  const sums: [string, number][] = [['Nights', record.nights], ['Won', record.won], ['Rivals out', record.sentHome], ['Dares', record.dares]];
  return (
    <Panel className={`p-4.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div>
          <CapsLabel>They call you</CapsLabel>
          <div className="mt-1 font-serif text-2xl leading-tight text-cream">{nameFor(record.dares)}</div>
          <div className="mt-0.5 text-xs text-sage">
            {next ? `${next.missing} more ${next.missing === 1 ? 'dare' : 'dares'} and you are ${next.name}. New tables hear about it.` : 'Every new table has heard of you.'}
          </div>
        </div>
        <dl className="flex w-full justify-between gap-4 sm:w-auto sm:gap-8">
          {sums.map(([label, n]) => (
            <div key={label}>
              <dt className="whitespace-nowrap text-[10px] uppercase tracking-[0.14em] text-sage">{label}</dt>
              <dd className="font-serif text-2xl tabular-nums text-parchment">{n.toLocaleString('en-US')}</dd>
            </div>
          ))}
        </dl>
      </div>
      {nights > 0 && record.best && (
        <p className="mt-4 border-t border-line pt-3.5 text-[13px] leading-snug text-sage">
          Your biggest pot: <span className="tabular-nums text-parchment">{record.best.won.toLocaleString('en-US')}</span>
          {record.best.hand && ` with ${record.best.hand}`} at {record.best.theme}{!record.best.hand && ', and nobody called'}
        </p>
      )}
      {nights > 0 && (
        <ul className="mt-4 grid gap-2 border-t border-line pt-3.5 text-[13px]">
          {record.recent.slice(0, nights).map((n) => (
            <li key={n.id} className="flex items-baseline justify-between gap-4">
              <span className="min-w-0 truncate text-parchment">{n.theme}{n.night ? `, night ${n.night}` : ''}</span>
              <span className="flex-none text-right text-sage">
                <span className={n.place === 1 ? 'text-gold' : ''}>{n.place === 1 ? 'won' : `${ordinal(n.place)} of ${n.seats}`}</span>
                {n.sentHome.length > 0 && <span className="hidden sm:inline"> · sent {nameList(n.sentHome)} home</span>}
                {n.dares > 0 && ` · ${n.dares} ${n.dares === 1 ? 'dare' : 'dares'}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
