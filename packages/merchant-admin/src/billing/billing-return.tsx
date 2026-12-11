import { getVizblBillingQueryKey } from '@vizbl/admin-api/generated/hooks/Billing/useGetVizblBilling';
import { useGetVizblBillingIntent } from '@vizbl/admin-api/generated/hooks/Billing/useGetVizblBillingIntent';
import { useReportVizblPlanLinkEvent } from '@vizbl/admin-api/generated/hooks/Billing/useReportVizblPlanLinkEvent';
import {
  vizblBillingIntentKindEnum as KIND,
  vizblBillingIntentStatusEnum as STATUS,
  type VizblBillingIntent,
} from '@vizbl/admin-api/generated/types/VizblBillingIntent';
import { vizblPlanLinkEventTypeEnum } from '@vizbl/admin-api/generated/types/VizblPlanLinkEvent';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { CircleAlertIcon, CircleCheckIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { linkButton } from '../link-button';
import { PageHeader } from '../page';
import { apiMessage } from '../query';
import { forgetPlanLink, recallPlanLink } from './plan-link';

const route = getRouteApi('/billing/return');

/** How often the payment is asked about while Shopify has not confirmed it, and for how long before the page stops asking. */
const POLL_MS = 2000;
const POLL_LIMIT_MS = 60_000;
const REPORT_RETRIES = 2;

type Outcome = 'waiting' | 'credited' | 'autoOn' | 'planOn' | 'approved' | 'declined' | 'expired' | 'frozen' | 'mismatch' | 'failed';
const SUCCESS: readonly Outcome[] = ['credited', 'autoOn', 'planOn', 'approved'];

/**
 * What a payment came to. Shopify's approval is `active`: a subscription works from then on, while
 * a top-up is paid but its tokens are still on the way until `credited`. A payment Vizbl names no
 * kind of is approved all the same, and says so without guessing what it was for.
 */
function outcomeOf({ kind, status }: Pick<VizblBillingIntent, 'kind' | 'status'>): Outcome {
  switch (status) {
    case STATUS.created:
    case STATUS.pending:
      return 'waiting';
    case STATUS.active:
      return kind === KIND.plan_subscription ? 'planOn' : kind === KIND.usage_subscription ? 'autoOn' : kind === KIND.one_time ? 'waiting' : 'approved';
    case STATUS.credited:
      return 'credited';
    case STATUS.declined:
    case STATUS.cancelled:
      return 'declined';
    case STATUS.expired:
      return 'expired';
    case STATUS.frozen:
      return 'frozen';
    case STATUS.rejected_amount_mismatch:
      return 'mismatch';
    case STATUS.failed:
      return 'failed';
  }
}

function Result({ media, title, hint, children }: { media: ReactNode; title: string; hint: string; children?: ReactNode }) {
  return (
    <Empty className="rounded-xl border border-solid bg-card py-12">
      <EmptyHeader>
        <EmptyMedia>{media}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{hint}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>{children}</EmptyContent>
    </Empty>
  );
}

function BackToBilling({ primary }: { primary?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to="/billing" className={linkButton({ variant: primary ? 'default' : 'outline', size: 'sm' })}>
      {t('billing.back')}
    </Link>
  );
}

/**
 * Where Shopify returns the merchant after its approval page (VZ-2301). Shopify tells Vizbl of the
 * charge by itself, a moment later, so the page asks until the payment settles and says what it came to.
 */
export function BillingReturn() {
  const { t } = useTranslation();
  const { intent_id: intentId } = route.useSearch();
  const client = useQueryClient();
  const [slow, setSlow] = useState(false);
  const intent = useGetVizblBillingIntent(
    { intentId },
    {
      query: {
        enabled: Boolean(intentId),
        meta: { inlineError: true },
        refetchInterval: (query) => {
          if (slow || !query.state.data || outcomeOf(query.state.data) !== 'waiting') return false;
          return POLL_MS;
        },
      },
    },
  );
  const outcome = intent.data ? outcomeOf(intent.data) : undefined;
  // The event has its own id, so sending it again is safe: a lost request does not leave the link's sender uninformed.
  const { mutate: reportEvent } = useReportVizblPlanLinkEvent({ mutation: { retry: REPORT_RETRIES, meta: { inlineError: true } } });
  const status = intent.data?.status;
  const reported = useRef(false);

  // Shopify's notice can be minutes late: the page stops asking by itself and offers to check by hand.
  useEffect(() => {
    if (outcome !== 'waiting') return;
    const timer = window.setTimeout(() => setSlow(true), POLL_LIMIT_MS);
    return () => window.clearTimeout(timer);
  }, [outcome]);

  useEffect(() => {
    if (!outcome || outcome === 'waiting') return;
    // The balance and the plans changed, or did not: Billing reads them again either way.
    void client.invalidateQueries({ queryKey: getVizblBillingQueryKey() });
    if (!intentId) return;
    const planLink = recallPlanLink(intentId);
    // Only the merchant's own refusal is the sender's to hear of: a subscription cancelled later was not declined on the approval page.
    if (status !== STATUS.declined || !planLink) return forgetPlanLink(intentId);
    if (reported.current) return;
    reported.current = true;
    // The link is kept until Vizbl has heard: a report that failed is made again when the page is opened again.
    reportEvent(
      { planLink, data: { type: vizblPlanLinkEventTypeEnum.declined, client_event_id: `${intentId}:declined` } },
      { onSuccess: () => forgetPlanLink(intentId) },
    );
  }, [outcome, status, client, intentId, reportEvent]);

  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title={t('billing.result.title')} />
      {!intentId ? (
        <Result
          media={<CircleAlertIcon className="size-8 text-muted-foreground" aria-hidden="true" />}
          title={t('billing.result.title')}
          hint={t('billing.result.missing')}
        >
          <BackToBilling primary />
        </Result>
      ) : intent.error && !intent.data ? (
        // Shopify may have charged already: the merchant can ask again, and is not left without a way back.
        <>
          <Alert variant="destructive">
            <AlertDescription>{apiMessage(intent.error)}</AlertDescription>
            <AlertAction>
              <Button variant="secondary" size="sm" disabled={intent.isFetching} onClick={() => void intent.refetch()}>
                {t('common.retry')}
              </Button>
            </AlertAction>
          </Alert>
          <div>
            <BackToBilling />
          </div>
        </>
      ) : !outcome || !intent.data ? (
        <Result media={<Spinner className="size-8" />} title={t('billing.result.waiting.title')} hint={t('billing.result.waiting.hint')} />
      ) : outcome === 'waiting' ? (
        slow ? (
          <Result media={<Spinner className="size-8" />} title={t('billing.result.slow.title')} hint={t('billing.result.slow.hint')}>
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" disabled={intent.isFetching} onClick={() => void intent.refetch()}>
                {t('billing.result.slow.check')}
              </Button>
              <BackToBilling />
            </div>
          </Result>
        ) : (
          <div role="status">
            <Result media={<Spinner className="size-8" />} title={t('billing.result.waiting.title')} hint={t('billing.result.waiting.hint')} />
          </div>
        )
      ) : (
        <div role="status">
          <Result
            media={
              SUCCESS.includes(outcome) ? (
                <CircleCheckIcon className="size-8 text-success" aria-hidden="true" />
              ) : (
                <CircleAlertIcon className="size-8 text-destructive" aria-hidden="true" />
              )
            }
            title={t(`billing.result.${outcome}.title`)}
            hint={outcome === 'credited' ? t('billing.result.credited.hint', { count: intent.data.tokens }) : t(`billing.result.${outcome}.hint`)}
          >
            <BackToBilling primary />
          </Result>
        </div>
      )}
    </div>
  );
}
