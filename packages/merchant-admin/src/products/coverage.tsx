import { type ReactNode, useId } from 'react';
import { Progress } from '@/components/ui/progress';

/** The count a coverage sentence stresses: `<strong>` in its translation. */
export const STRONG = { strong: <strong className="font-semibold tabular-nums" /> };

/**
 * How far the merchant is, as a sentence and a bar under it: products with a 3D object, variants
 * that show the button. The sentence names the bar for screen readers; `hint` says what it means.
 */
export function Coverage({ done, total, hint, children }: { done: number; total: number; hint?: ReactNode; children: ReactNode }) {
  const id = useId();
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p id={id}>{children}</p>
        {hint ? <p className="text-sm text-muted-foreground text-pretty">{hint}</p> : null}
      </div>
      <Progress value={percent} aria-labelledby={id} />
    </div>
  );
}
