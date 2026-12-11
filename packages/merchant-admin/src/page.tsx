import { type ReactNode, useEffect } from 'react';

/**
 * A page's title and, when the title alone does not say it, what the page is for; actions sit at the end of
 * the row. `heading` stands in the page for the title's text (the home shows the logo there); the browser tab
 * still says `title`.
 */
export function PageHeader({ title, heading, description, children }: { title: string; heading?: ReactNode; description?: ReactNode; children?: ReactNode }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 items-center gap-4">
        <div className="grid min-w-0 gap-1">
          <h1 className="text-title text-balance break-words">{heading ?? title}</h1>
          {description ? <div className="max-w-prose text-muted-foreground text-pretty">{description}</div> : null}
        </div>
      </div>
      {children}
    </header>
  );
}
