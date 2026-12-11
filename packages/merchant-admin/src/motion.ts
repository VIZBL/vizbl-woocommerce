/**
 * A collapsible panel grows to its content and shrinks back (Base UI sets the height variable and
 * the starting and ending states). It clips only while it moves, so the card shadows inside it show
 * once it is open. Reduced motion ends the transition at once (theme.css).
 */
export const PANEL_MOTION =
  'h-(--collapsible-panel-height) transition-[height] duration-200 ease-out data-starting-style:h-0 data-starting-style:overflow-hidden data-ending-style:h-0 data-ending-style:overflow-hidden';
