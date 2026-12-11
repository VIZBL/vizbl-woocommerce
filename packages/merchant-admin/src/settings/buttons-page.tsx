import { useListButtons } from '@vizbl/admin-api/generated/hooks/Buttons/useListButtons';
import { useGetPlacement } from '@vizbl/admin-api/generated/hooks/Placement/useGetPlacement';
import { useGetVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetVizbl';
import { useTranslation } from 'react-i18next';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { selectVizblButtons } from '../buttons';
import { PageHeader } from '../page';
import { apiMessage } from '../query';
import { useBrand } from '../shop';
import { ButtonSettings } from './button-settings';

function ButtonsLoading() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4">
      <span role="status" className="sr-only">
        {t('common.loading')}
      </span>
      <Skeleton className="h-56 w-full" aria-hidden="true" />
      <Skeleton className="h-40 w-full" aria-hidden="true" />
    </div>
  );
}

/** Buttons: which buttons shoppers see and what each says, then the look and the position all of them share. */
export function Buttons() {
  const { t } = useTranslation();
  const brand = useBrand();
  const inline = { meta: { inlineError: true } };
  const buttons = useListButtons({ query: { ...inline, select: selectVizblButtons } });
  const placement = useGetPlacement({ query: inline });
  const vizbl = useGetVizbl({ query: inline });
  const error = buttons.error ?? placement.error ?? vizbl.error;
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title={t('settings.button.title')} description={t('settings.button.description', { brand })} />
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{apiMessage(error)}</AlertDescription>
          <AlertAction>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void buttons.refetch();
                void placement.refetch();
                void vizbl.refetch();
              }}
            >
              {t('common.retry')}
            </Button>
          </AlertAction>
        </Alert>
      ) : !buttons.data || !placement.data || !vizbl.data ? (
        <ButtonsLoading />
      ) : (
        <ButtonSettings buttons={buttons.data} placement={placement.data.placement} connected={vizbl.data.connection.connected} />
      )}
    </div>
  );
}
