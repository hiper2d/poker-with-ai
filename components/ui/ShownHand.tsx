import PlayingCard from './PlayingCard';

/** What a player had to show at the end of a hand, and what it was worth. */
export default function ShownHand({ cards, hand, won }: { cards: string[]; hand?: string; /** Not known while the board is still coming. */ won?: boolean }) {
  return (
    <div className={`chip-rise flex flex-col items-center gap-1 ${won === false ? 'brightness-[0.8]' : ''}`}>
      {cards.length > 0 && (
        <div className={`flex gap-1 ${won ? 'rounded-lg ring-2 ring-gold ring-offset-2 ring-offset-transparent' : ''}`}>
          {cards.map((card) => (
            <PlayingCard key={card} card={card} />
          ))}
        </div>
      )}
      {hand && (
        <span
          className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] leading-tight ${
            won ? 'bg-gold font-semibold text-[color:var(--t-acc-ink)]' : 'border border-line bg-panel text-cream'
          }`}
        >
          {hand}
        </span>
      )}
    </div>
  );
}
