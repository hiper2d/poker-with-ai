import type { PlayStyle } from '@/lib/game/play-style';

/** Brows, mouth and colour for each play style. The word is in the title and for screen readers. */
const FACES: Record<PlayStyle, { color: string; brows: string; mouth: string; open?: boolean }> = {
  scared: { color: '#8fb8e8', brows: 'M5 7.5 8.5 5.5M19 7.5 15.5 5.5', mouth: 'M9 17a3 3 0 0 1 6 0Z', open: true },
  cautious: { color: '#a9cfc6', brows: 'M5.5 7 8.5 6M18.5 7 15.5 6', mouth: 'M8.5 17q3.5-2 7 0' },
  steady: { color: '#d9d3bd', brows: '', mouth: 'M8.5 16h7' },
  bold: { color: '#f0bd5b', brows: 'M6 6.5h4M14.5 6q2-1.5 4 0', mouth: 'M7.5 14.5q4.5 4.5 9 0' },
  reckless: { color: '#ec7a5c', brows: 'M5 5 9.5 8M19 5 14.5 8', mouth: 'M7 14h10a5 5 0 0 1-10 0Z', open: true },
};

export default function PlayStyleFace({ style, size = 20 }: { style: PlayStyle; size?: number }) {
  const face = FACES[style];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={style} className="block">
      <title>{style}</title>
      <circle cx="12" cy="12" r="11" fill={face.color} stroke="#1b1b1b" strokeWidth="1.5" />
      <circle cx="8.5" cy="10.5" r="1.5" fill="#1b1b1b" />
      <circle cx="15.5" cy="10.5" r="1.5" fill="#1b1b1b" />
      <g fill="none" stroke="#1b1b1b" strokeWidth="1.8" strokeLinecap="round">
        <path d={face.brows} />
        <path d={face.mouth} fill={face.open ? '#1b1b1b' : 'none'} />
      </g>
    </svg>
  );
}
