import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * A box that grows and shrinks with its content instead of jumping: a dialog whose steps differ in
 * height, a list that loads. It takes its content's height once measured, so nothing moves on the
 * first paint; reduced motion ends the change at once (theme.css).
 */
export function AnimatedHeight({ className, children }: { className?: string; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  useLayoutEffect(() => {
    const node = content.current;
    if (!node) return;
    const measure = () => setHeight(node.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // The box clips while its height follows the content: the negative margin and the content's own
  // padding (part of the height measured) give back the room focus rings need at its edges.
  return (
    <div className="-m-1 overflow-hidden transition-[height] duration-250 ease-out" style={{ height }}>
      <div ref={content} className={cn('p-1', className)}>
        {children}
      </div>
    </div>
  );
}
