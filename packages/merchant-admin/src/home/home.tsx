import { useGetPlacement } from '@vizbl/admin-api/generated/hooks/Placement/useGetPlacement';
import { useGetThemeCheck } from '@vizbl/admin-api/generated/hooks/Theme/useGetThemeCheck';
import { useGetStoreProductsSummary } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetStoreProductsSummary';
import { useGetVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetVizbl';
import { Trans, useTranslation } from 'react-i18next';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import logo from '../assets/logo.svg';
import { PageHeader } from '../page';
import { apiMessage } from '../query';
import { useBrand, useShop } from '../shop';
import { Assistant } from './assistant';
import { greeting, type SetupStep, setupSteps } from './setup';
import { SetupCard } from './setup-card';

/**
 * The store's name and domain, each isolated so a right-to-left name keeps the line's order. A domain
 * has no break opportunity at its dots, so it breaks anywhere rather than widen the page (as in Settings).
 */
const STORE = { name: <bdi />, domain: <bdi className="break-all" /> };

/** Undefined until the state it is written from has loaded. */
function useGreeting(steps: SetupStep[] | undefined): string | undefined {
  const { t } = useTranslation();
  const brand = useBrand();
  if (!steps) return undefined;
  const next = greeting(steps);
  switch (next.kind) {
    case 'connect':
      return t('home.greeting.connect', { brand });
    case 'ready':
      return t('home.greeting.ready');
    case 'next':
      return t('home.greeting.next', { done: next.done, total: next.total, step: t(`home.greeting.step.${next.step}`, { brand }) });
  }
}

function SetupLoading() {
  const { t } = useTranslation();
  return (
    <Card className="py-3">
      <CardContent className="flex items-center gap-4">
        <span role="status" className="sr-only">
          {t('common.loading')}
        </span>
        <Skeleton className="h-5 w-16" aria-hidden="true" />
        <Skeleton className="h-5 w-48 max-w-full" aria-hidden="true" />
        <Skeleton className="h-5 w-40 max-w-full" aria-hidden="true" />
      </CardContent>
    </Card>
  );
}

/** Home: the setup strip, then the assistant across the page. */
export function Home() {
  const { t } = useTranslation();
  const inline = { meta: { inlineError: true } };
  const vizbl = useGetVizbl({ query: inline });
  const placement = useGetPlacement({ query: inline });
  // A theme check reads the live theme; it is slower than the rest and must not hold the strip back.
  const theme = useGetThemeCheck({ query: inline });
  // Vizbl counts the products that show a button: there is a count only once the account is connected.
  const products = useGetStoreProductsSummary({ query: { ...inline, enabled: vizbl.data?.connection.connected === true } });
  const shop = useShop();
  const steps = vizbl.data
    ? setupSteps({
        vizbl: vizbl.data,
        placement: placement.data?.placement,
        platform: shop.platform,
        theme: theme.data,
        checkingTheme: theme.isPending,
        products: products.data,
      })
    : undefined;
  const text = useGreeting(steps);
  const brand = useBrand();

  return (
    <div className="grid gap-6">
      {/* The app's home under its logo, the brand kit's file as it is (VZ-2771), and which store this is, as
          the embedding admin may not say it beside the app. The logo's alt is the heading's name. */}
      <PageHeader
        heading={<img src={logo} alt={brand} width={120} height={32} className="h-8 w-auto" />}
        title={brand}
        description={<Trans i18nKey="home.store" values={{ name: shop.name, domain: shop.domain }} components={STORE} />}
      />
      {/* Setup is a strip above; the assistant has the page's width. */}
      {vizbl.error ? (
        <Alert variant="destructive">
          <AlertDescription>{apiMessage(vizbl.error)}</AlertDescription>
          <AlertAction>
            <Button variant="secondary" size="sm" onClick={() => void vizbl.refetch()}>
              {t('common.retry')}
            </Button>
          </AlertAction>
        </Alert>
      ) : steps ? (
        <SetupCard
          steps={steps}
          // The count waits for the placement and the product count, so it never reads "0 of 3 done"
          // for a moment before the real count (the theme check may lag behind).
          counting={placement.isPending || (vizbl.data?.connection.connected === true && products.isPending)}
          queries={{
            placement: { error: placement.error, retry: () => void placement.refetch() },
            theme: { error: theme.error, retry: () => void theme.refetch() },
          }}
        />
      ) : (
        <SetupLoading />
      )}
      <Assistant greeting={text} />
    </div>
  );
}
