import { ImageIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { ICON } from '../icons';

/** Thumbnail sizes: a picker's row, a list's row, a page's heading. */
const SIZE = {
  sm: { box: 'size-8 rounded-md', px: 32 },
  md: { box: 'size-10 rounded-lg', px: 40 },
  lg: { box: 'size-14 rounded-xl', px: 56 },
} as const;

/** The product's first image as a thumbnail; a placeholder when it has none or it fails to load. */
export function ProductImage({ src, size = 'sm' }: { src: string | null | undefined; size?: keyof typeof SIZE }) {
  const [broken, setBroken] = useState(false);
  const { box, px } = SIZE[size];
  return (
    <span className={cn('grid shrink-0 place-items-center overflow-hidden bg-muted text-muted-foreground', box)} aria-hidden="true">
      {src && !broken ? (
        <img
          src={src}
          alt=""
          width={px}
          height={px}
          loading="lazy"
          onError={() => setBroken(true)}
          // The edge line follows the box's corners: a square one is cut off where the box rounds them.
          className="size-full rounded-[inherit] object-cover outline-1 -outline-offset-1 outline-black/10"
        />
      ) : (
        <ImageIcon {...ICON} />
      )}
    </span>
  );
}
