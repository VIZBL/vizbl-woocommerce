import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { ObjectLinkKind } from './links';

/**
 * What each Vizbl product does, drawn above its name on the cards of the link dialog. The drawing
 * moves once as the cards appear and again while its card is pointed at or focused (the card is the
 * `group`), so the motion follows what the merchant does; reduced motion ends it at once (theme.css).
 */
const WHILE_ACTIVE = 'group-hover:[animation-iteration-count:infinite] group-focus-visible:[animation-iteration-count:infinite]';
/** A drawn part turns and moves about its own middle, not the drawing's corner. */
const OWN_BOX = '[transform-box:fill-box] origin-center';
const LINE = 'stroke-primary [stroke-linejoin:round] [stroke-width:1.5]';
/** The floor of a room seen from its doorway: the nearer edge wider than the farther one. */
const FLOOR = '10,70 110,70 88,30 32,30';

/** A plank row of the floor, back to front: each lands a moment after the one behind it. */
const PLANKS = [
  { points: '32,30 88,30 92.4,38 27.6,38', seam: 'M52,30 L49.6,38', tone: 'fill-primary-subtle' },
  { points: '27.6,38 92.4,38 97.9,48 22.1,48', seam: 'M72,38 L74.6,48', tone: 'fill-primary/15' },
  { points: '22.1,48 97.9,48 103.4,58 16.6,58', seam: 'M46,48 L42,58', tone: 'fill-primary-subtle' },
  { points: '16.6,58 103.4,58 110,70 10,70', seam: 'M70,58 L73,70', tone: 'fill-primary/15' },
];
const PLANK_DELAY_MS = 140;

const ART = {
  // An object in 3D, lifted off its shadow, inside the corners of a camera's view.
  'core-ar': (
    <>
      <path d="M14,20 V12 H22 M98,12 H106 V20 M106,60 V68 H98 M22,68 H14 V60" className="fill-none stroke-muted-foreground/50 [stroke-width:1.5]" />
      <ellipse cx="60" cy="70" rx="22" ry="3.5" className="fill-primary/15" />
      <g className={cn(OWN_BOX, 'animate-kind-float', WHILE_ACTIVE)}>
        <polygon points="60,14 84,26 60,38 36,26" className={cn(LINE, 'fill-primary-subtle')} />
        <polygon points="36,26 60,38 60,62 36,50" className={cn(LINE, 'fill-primary/20')} />
        <polygon points="84,26 60,38 60,62 84,50" className={cn(LINE, 'fill-primary/35')} />
      </g>
    </>
  ),
  // A rug laid down on the floor of a room.
  rugs: (
    <>
      <polygon points={FLOOR} className="fill-muted stroke-border [stroke-width:1.5]" />
      <g className={cn(OWN_BOX, 'animate-kind-place', WHILE_ACTIVE)}>
        <polygon points="34,62 86,62 78,40 42,40" className={cn(LINE, 'fill-primary-subtle')} />
        <polygon points="41,58 79,58 74,44 46,44" className="fill-none stroke-primary/50 [stroke-width:1]" />
      </g>
    </>
  ),
  // The floor itself, laid plank by plank.
  flooring: (
    <>
      <polygon points={FLOOR} className="fill-muted stroke-border [stroke-width:1.5]" />
      {PLANKS.map(({ points, seam, tone }, row) => (
        <g key={points} className={cn(OWN_BOX, 'animate-kind-lay', WHILE_ACTIVE)} style={{ animationDelay: `${row * PLANK_DELAY_MS}ms` }}>
          <polygon points={points} className={cn(LINE, tone)} />
          <path d={seam} className="stroke-primary/50 [stroke-width:1]" />
        </g>
      ))}
    </>
  ),
} satisfies Record<ObjectLinkKind, ReactNode>;

export function KindArt({ kind }: { kind: ObjectLinkKind }) {
  return (
    <span className="grid place-items-center rounded-lg bg-muted/40 py-2">
      {/* Decoration: the card's name and its line of text say the same in words. */}
      <svg viewBox="0 0 120 80" width={120} height={80} aria-hidden="true" className="h-20 w-auto max-w-full overflow-visible">
        {ART[kind]}
      </svg>
    </span>
  );
}
