import type { PlayStyle } from '@/lib/game/play-style';
import type { Relation } from '@/lib/game/relations';

interface Look {
  color: string;
  brows: string;
  mouth: string;
  /** The mouth is filled. */
  open?: boolean;
  /** Hearts for eyes. */
  hearts?: boolean;
}

/** Brows, mouth and colour. The word is in the title and for screen readers. */
const STYLES: Record<PlayStyle, Look> = {
  scared: { color: '#8fb8e8', brows: 'M5 7.5 8.5 5.5M19 7.5 15.5 5.5', mouth: 'M9 17a3 3 0 0 1 6 0Z', open: true },
  cautious: { color: '#a9cfc6', brows: 'M5.5 7 8.5 6M18.5 7 15.5 6', mouth: 'M8.5 17q3.5-2 7 0' },
  steady: { color: '#d9d3bd', brows: '', mouth: 'M8.5 16h7' },
  bold: { color: '#f0bd5b', brows: 'M6 6.5h4M14.5 6q2-1.5 4 0', mouth: 'M7.5 14.5q4.5 4.5 9 0' },
  reckless: { color: '#ec7a5c', brows: 'M5 5 9.5 8M19 5 14.5 8', mouth: 'M7 14h10a5 5 0 0 1-10 0Z', open: true },
};

const RELATIONS: Record<Relation, Look> = {
  hates: { color: '#e0604c', brows: 'M5 5.5 10 8M19 5.5 14 8', mouth: 'M7.5 17.5q4.5-4.5 9 0' },
  dislikes: { color: '#e3a06a', brows: 'M5.5 7.5h4M14.5 7.5h4', mouth: 'M8 17q4-2.5 8 0' },
  neutral: { color: '#d9d3bd', brows: '', mouth: 'M8.5 16h7' },
  likes: { color: '#a8cc7e', brows: '', mouth: 'M7.5 14.5q4.5 4 9 0' },
  'close friend': { color: '#f0a3b5', brows: '', mouth: 'M7 14h10a5 5 0 0 1-10 0Z', open: true, hearts: true },
};

const heart = (x: number) => `M${x} 12.8l-2.6-2.6a1.5 1.5 0 0 1 2.6-1.7 1.5 1.5 0 0 1 2.6 1.7Z`;

function Face({ look, label, size }: { look: Look; label: string; size: number }) {
  return (
    // As a style and not as attributes, which a zoomed felt would enlarge in Chrome.
    <svg style={{ width: size, height: size }} viewBox="0 0 24 24" role="img" aria-label={label} className="block flex-none">
      <title>{label}</title>
      <circle cx="12" cy="12" r="11" fill={look.color} stroke="#1b1b1b" strokeWidth="1.5" />
      {look.hearts ? (
        <path d={heart(8) + heart(16)} fill="#b3263f" />
      ) : (
        <>
          <circle cx="8.5" cy="10.5" r="1.5" fill="#1b1b1b" />
          <circle cx="15.5" cy="10.5" r="1.5" fill="#1b1b1b" />
        </>
      )}
      <g fill="none" stroke="#1b1b1b" strokeWidth="1.8" strokeLinecap="round">
        <path d={look.brows} />
        <path d={look.mouth} fill={look.open ? '#1b1b1b' : 'none'} />
      </g>
    </svg>
  );
}

export const PlayStyleFace = ({ style, size = 20 }: { style: PlayStyle; size?: number }) => (
  <Face look={STYLES[style]} label={style} size={size} />
);

export const RelationFace = ({ relation, size = 20 }: { relation: Relation; size?: number }) => (
  <Face look={RELATIONS[relation]} label={relation} size={size} />
);
