import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Button styles for a link. The kit's `buttonVariants` joins classes without merging them, so a
 * variant's border loses to the base's `border-transparent`; merged here, as `Button` merges them.
 */
export const linkButton = (options: Parameters<typeof buttonVariants>[0]) => cn(buttonVariants(options));
