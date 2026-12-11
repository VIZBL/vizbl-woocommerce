import { CheckIcon, CircleAlertIcon, CircleDashedIcon, CircleIcon, LoaderIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { ICON } from '../icons';
import type { ProductState } from './links';

/** The label carries the state; color and icon only repeat it, in the v3 mockup's tones. */
const STATE_LOOK = {
  linked: { className: 'bg-success-subtle text-success-text [&>svg]:text-success', icon: <CheckIcon {...ICON} data-icon="inline-start" /> },
  preparing: { className: 'bg-primary-subtle text-primary', icon: <LoaderIcon {...ICON} data-icon="inline-start" /> },
  needs_review: { className: 'bg-warning-subtle text-warning', icon: <CircleAlertIcon {...ICON} data-icon="inline-start" /> },
  disabled: { className: 'bg-muted text-muted-foreground', icon: <CircleDashedIcon {...ICON} data-icon="inline-start" /> },
  unlinked: { className: 'bg-muted text-muted-foreground', icon: <CircleIcon {...ICON} data-icon="inline-start" /> },
} satisfies Record<ProductState, { className: string; icon: ReactNode }>;

export function ProductStateBadge({ state }: { state: ProductState }) {
  const { t } = useTranslation();
  const { className, icon } = STATE_LOOK[state];
  return (
    <Badge variant="outline" className={cn('border-transparent', className)}>
      {icon}
      {t(`products.state.${state}`)}
    </Badge>
  );
}
