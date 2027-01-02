const SUIT_SYMBOL: Record<string, string> = { h: '♥', d: '♦', c: '♣', s: '♠' };

export interface PlayingCardProps {
  /** Two-char code like "Ah", "Td" — or "back" for a face-down card. */
  card: string;
  size?: 'sm' | 'lg';
}

/** Themed playing card: a large rank and suit top-left, a larger suit below, on theme card stock (red suits use --t-red). */
export default function PlayingCard({ card, size = 'sm' }: PlayingCardProps) {
  const dims = size === 'lg' ? 'h-[74px] w-[52px] text-[21px]' : 'h-[64px] w-[46px] text-[19px]';
  if (card === 'back') return <div className={`card-back ${dims}`} />;
  const suit = card[1];
  const red = suit === 'h' || suit === 'd';
  return (
    // card-suit-* lets themes color the whole card stock per suit (bauhaus blocks)
    <div className={`card-face relative whitespace-nowrap card-suit-${suit} ${dims} ${red ? 'card-face-red' : ''}`}>
      {card[0] === 'T' ? '10' : card[0]}
      <span className="card-suit text-[0.8em]">{SUIT_SYMBOL[suit] ?? suit}</span>
      <span aria-hidden className={`absolute bottom-1 right-1.5 leading-none ${size === 'lg' ? 'text-[30px]' : 'text-[26px]'}`}>{SUIT_SYMBOL[suit] ?? suit}</span>
    </div>
  );
}
