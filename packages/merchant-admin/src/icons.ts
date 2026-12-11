import type { LucideProps } from 'lucide-react';

/**
 * Icons beside 14px text: 16px with a 1.5px stroke whatever the drawing size, to match the text's
 * weight. Decorative: the label next to an icon carries its meaning.
 */
export const ICON = { size: 16, strokeWidth: 1.5, absoluteStrokeWidth: true, 'aria-hidden': true } satisfies LucideProps;
