import { useGetVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetVizbl';
import { useTranslation } from 'react-i18next';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '../page';
import { apiMessage } from '../query';
import { useBrand } from '../shop';
import { AccountSettings } from './account';
import { HelpSection, WidgetStatusSection } from './advanced';

function AccountLoading() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4">
      <span role="status" className="sr-only">
        {t('common.loading')}
      </span>
      <Skeleton className="h-40 w-full" aria-hidden="true" />
      <Skeleton className="h-24 w-full" aria-hidden="true" />
    </div>
  );
}

/**
 * Account: the three things a merchant comes here for, one under another. Which Vizbl account the store
 * uses; whether its buttons can open for shoppers and what fixes one that cannot; where to get help.
 */
export function Account() {
  const { t } = useTranslation();
  const brand = useBrand();
  const vizbl = useGetVizbl({ query: { meta: { inlineError: true } } });
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title={t('settings.title')} description={t('settings.description', { brand })} />
      {vizbl.error ? (
        <Alert variant="destructive">
          <AlertDescription>{apiMessage(vizbl.error)}</AlertDescription>
          <AlertAction>
            <Button variant="secondary" size="sm" onClick={() => void vizbl.refetch()}>
              {t('common.retry')}
            </Button>
          </AlertAction>
        </Alert>
      ) : !vizbl.data ? (
        <AccountLoading />
      ) : (
        <>
          <AccountSettings connection={vizbl.data.connection} />
          {/* Without an account there is nothing of it to check yet. */}
          {vizbl.data.connection.connected ? <WidgetStatusSection vizbl={vizbl.data} /> : null}
          <HelpSection />
        </>
      )}
    </div>
  );
}
