import type { PlayStyle } from '@/lib/game/play-style';
import { PlayStyleFace } from './Faces';
import Avatar, { type AvatarProps } from './Avatar';

export interface SeatPillProps {
  name: string;
  stack: number;
  /** Legacy per-character color — themed avatars are accent-colored. */
  avatarColor?: string;
  isHuman?: boolean;
  /** e.g. the model display name for bots */
  tag?: string;
  /** last action this street, e.g. "raise 600" */
  lastAction?: string;
  folded?: boolean;
  /** it's this seat's turn — pulsing accent outline */
  active?: boolean;
  dimmed?: boolean;
  /** no chips left, gone from the game */
  out?: boolean;
  /** show the dealer badge */
  dealer?: boolean;
  /** blind posted this hand */
  blind?: 'SB' | 'BB';
  /** drawn portrait for the seat avatar, once ready */
  portrait?: AvatarProps['portrait'];
  /** how a bot is playing right now, as a small face */
  playStyle?: PlayStyle;
  /** just said something */
  speaking?: boolean;
  /** On a phone: bigger letters and face, and the amount of a bet only on the felt. */
  compact?: boolean;
}

/** A player at the table — themed seat plate. Position it absolutely from the parent. */
export default function SeatPill({
  name,
  stack,
  isHuman = false,
  tag,
  lastAction,
  folded = false,
  active = false,
  dimmed = false,
  out = false,
  dealer = false,
  blind,
  portrait,
  playStyle,
  speaking = false,
  compact = false,
}: SeatPillProps) {
  const action = compact && !lastAction?.startsWith('all in') ? lastAction?.split(' ')[0] : lastAction;
  const line = out ? 'out' : folded ? 'folded' : action || stack.toLocaleString();
  return (
    <div className="relative">
      {/* seat-* classes are theme styling hooks — bauhaus rebuilds the plate from them */}
      <div
        className={`seat-pill ${active ? 'seat-pill-active' : ''} ${
          dimmed ? 'seat-pill-dim opacity-40' : ''
        }`}
      >
        <span className="seat-avatar">
          <Avatar name={name} size="sm" portrait={portrait} />
        </span>
        <div className={`seat-meta min-w-0 ${playStyle ? (compact ? 'pr-2.5' : 'pr-1.5') : ''}`}>
          <div className="seat-title flex items-baseline gap-1.5 leading-tight">
            <span className={`${compact ? 'text-[15px]' : 'text-[14px]'} text-cream`}>{name}</span>
            {isHuman && <span className="text-[10px] text-sage">you</span>}
            {tag && !isHuman && <span className="seat-tag hidden text-[9px] text-sage sm:inline">{tag}</span>}
          </div>
          <div className={`seat-line ${compact ? 'text-[13px]' : 'text-[12.5px]'} leading-tight tabular-nums text-sage`}>
            {line}
            {!out && !folded && lastAction && !lastAction.startsWith('all in') ? ` · ${stack.toLocaleString()}` : ''}
          </div>
        </div>
      </div>
      {playStyle && (
        <span key={playStyle} className={`mood-pop absolute ${compact ? '-right-2.5 -top-3.5' : '-bottom-3 -right-3'} ${dimmed ? 'opacity-50' : ''}`}>
          <PlayStyleFace style={playStyle} size={compact ? 28 : 27} />
        </span>
      )}
      {speaking && (
        <span className="chip-rise absolute -bottom-2 left-1 flex gap-0.5 rounded-full border border-line bg-cream px-1.5 py-1" aria-label="speaking">
          {[0, 1, 2].map((dot) => (
            <span key={dot} className="h-1 w-1 rounded-full bg-black/70" />
          ))}
        </span>
      )}
      {dealer && (
        <span className={`r-sm absolute -right-1.5 ${compact ? '-bottom-2' : '-top-1.5'} flex h-4.5 min-w-4.5 items-center justify-center bg-gold px-1 text-[9px] font-bold text-[color:var(--t-acc-ink)]`}>
          D
        </span>
      )}
      {blind && (
        <span className="r-sm absolute -left-1.5 -top-1.5 flex h-4.5 items-center justify-center border border-line bg-panel px-1 text-[9px] font-bold text-sage">
          {blind}
        </span>
      )}
    </div>
  );
}
