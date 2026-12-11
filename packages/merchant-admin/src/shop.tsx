import { useGetShopOverview } from '@vizbl/admin-api/generated/hooks/Shop/useGetShopOverview';
import type { ShopOverview } from '@vizbl/admin-api/generated/types/ShopOverview';
import { createContext, type ReactNode, use } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { apiMessage } from './query';

const ShopContext = createContext<ShopOverview | null>(null);

/**
 * Every screen names the brand (it comes from configuration, never from code) and some depend on
 * the platform, so the shop loads once before any screen renders.
 */
export function ShopGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const shop = useGetShopOverview({ query: { meta: { inlineError: true } } });
  if (shop.error)
    return (
      <Alert variant="destructive">
        <AlertDescription>{apiMessage(shop.error)}</AlertDescription>
        <AlertAction>
          <Button variant="secondary" size="sm" onClick={() => void shop.refetch()}>
            {t('common.retry')}
          </Button>
        </AlertAction>
      </Alert>
    );
  if (!shop.data)
    return (
      <div className="grid gap-3">
        <span role="status" className="sr-only">
          {t('common.loading')}
        </span>
        <Skeleton className="h-8 w-48" aria-hidden="true" />
        <Skeleton className="h-4 w-80 max-w-full" aria-hidden="true" />
      </div>
    );
  return <ShopContext value={shop.data}>{children}</ShopContext>;
}

export function useShop(): ShopOverview {
  const shop = use(ShopContext);
  if (!shop) throw new Error('useShop is used outside ShopGate');
  return shop;
}

/** The public product name, for `{{brand}}` in UI strings. */
export function useBrand(): string {
  return useShop().brand.name;
}
