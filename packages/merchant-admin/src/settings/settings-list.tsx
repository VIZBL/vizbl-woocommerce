import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { ICON } from '../icons';

/** A group name in small caps, for a few rows of a section that belong together. */
export const EYEBROW = 'text-caption font-semibold tracking-[0.05em] text-muted-foreground uppercase';
/** What a row is: a field's or a value's name, or an action's or a check's with a description under it. */
export const ROW_LABEL = 'text-base leading-snug font-normal text-foreground';
export const HINT = 'text-sm text-muted-foreground text-pretty';
/** A section's head: its name at the start, an action on the whole section at the end. */
const SECTION_HEAD = 'flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-6';
const SECTION_TITLE = 'text-heading';
/** Room above and below each row, the same in every section. */
export const ROW_INSET = 'py-4 sm:py-5';
/** Light lines between rows, inside the card's padding rather than from edge to edge. */
const ROW_LINES = 'divide-y divide-border/60';
/**
 * A section's rows, straight under its head (the head's own spacing parts them), and the container they
 * measure to put their ends beside or under their names. Lines part the rows only.
 */
const ROWS = `@container/rows mx-4 sm:mx-6 ${ROW_LINES}`;
/** A value at a row's end: under its name on a narrow card, flush with the row's end beside it. */
export const ROW_VALUE = 'grid min-w-0 justify-items-start text-start @lg/rows:justify-items-end @lg/rows:text-end';

/** A section of Settings: its name and an optional action, then its rows one under another. */
export function SettingSection({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6">
      <Card className="gap-0 py-0">
        <div className={SECTION_HEAD}>
          <h2 id={`${id}-title`} className={SECTION_TITLE}>
            {title}
          </h2>
          {action}
        </div>
        <div className={ROWS}>{children}</div>
      </Card>
    </section>
  );
}

/**
 * One row: what it is at the start (a label, or a title with a description under it), its value,
 * control or actions at the end. A narrow card puts the end under the start; `inline` keeps a small
 * control (a switch) on the name's line at any width.
 */
export function SettingRow({
  id,
  inline,
  title,
  description,
  children,
}: {
  id?: string;
  inline?: boolean;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      id={id}
      className={cn(
        'flex scroll-mt-6 gap-x-8 gap-y-3',
        inline ? 'items-center justify-between' : 'flex-col @lg/rows:flex-row @lg/rows:items-center @lg/rows:justify-between',
        ROW_INSET,
      )}
    >
      <div className={cn('grid min-w-0 gap-1', inline ? 'flex-1' : '@lg/rows:flex-1')}>
        {title}
        {description}
      </div>
      {children ? <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

const TONE = {
  success: { className: 'text-success-text [&>svg]:text-success', icon: CircleCheckIcon },
  danger: { className: 'text-destructive', icon: CircleAlertIcon },
  neutral: { className: 'text-muted-foreground', icon: CircleDashedIcon },
} as const;

/** A state in a few words with an icon of its meaning, in the text under a row's title; the words carry the state. */
export function StatusText({ tone, children }: { tone: keyof typeof TONE; children: ReactNode }) {
  const { className, icon: Icon } = TONE[tone];
  return (
    <span className={cn('flex items-center gap-1.5 text-sm font-medium', className)}>
      <Icon {...ICON} className="shrink-0" />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
