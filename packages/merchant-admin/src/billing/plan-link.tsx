import { ApiError } from '@vizbl/admin-api/client';
import { useReportVizblPlanLinkEvent } from '@vizbl/admin-api/generated/hooks/Billing/useReportVizblPlanLinkEvent';
import { useStartVizblSubscription } from '@vizbl/admin-api/generated/hooks/Billing/useStartVizblSubscription';
import { vizblCheckoutReasonEnum } from '@vizbl/admin-api/generated/types/VizblCheckout';
import { vizblPlanLinkEventTypeEnum } from '@vizbl/admin-api/generated/types/VizblPlanLinkEvent';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useBrandSite } from '../brand-site';
import { merchantTabStorage } from '../platform';
import { apiMessage } from '../query';
import { HINT } from '../settings/settings-list';
import { ApprovalLink, CheckoutRefusal, isAboutAutoTopUp, PaymentNote, useCheckout } from './checkout';

/**
 * The link a payment was started by (VZ-2309), kept in this tab across the trip to Shopify: the
 * page Shopify returns to knows only the payment. Nothing is kept where the browser gives an
 * embedded page no storage; the return page then has no link to tell Vizbl about.
 */
const INTENT_LINK_KEY = 'plan-link-intent';
/** A link opened in a store that is not connected yet: its checkout starts once the store is, on the way back to Billing. */
const WAITING_LINK_KEY = 'plan-link-waiting';
const HTTP_SERVER_ERROR = 500;

function rememberInTab({ key, value }: { key: string; value: string }) {
  try {
    merchantTabStorage()?.setItem(key, value);
  } catch (error) {
    // A tab's storage can be full: what the merchant is doing goes on, without what would have been remembered.
    if (error instanceof DOMException && error.name === 'QuotaExceededError') return;
    throw error;
  }
}

export const rememberPlanLink = ({ intentId, planLink }: { intentId: string; planLink: string }) =>
  rememberInTab({ key: `${INTENT_LINK_KEY}:${intentId}`, value: planLink });

export const waitingPlanLink = (): string | undefined => merchantTabStorage()?.getItem(WAITING_LINK_KEY) ?? undefined;
export const holdPlanLink = (planLink: string) => rememberInTab({ key: WAITING_LINK_KEY, value: planLink });
export const releasePlanLink = () => merchantTabStorage()?.removeItem(WAITING_LINK_KEY);

export const recallPlanLink = (intentId: string): string | undefined => merchantTabStorage()?.getItem(`${INTENT_LINK_KEY}:${intentId}`) ?? undefined;
/** The payment settled, one way or the other: there is nothing more to tell of its link. */
export const forgetPlanLink = (intentId: string) => merchantTabStorage()?.removeItem(`${INTENT_LINK_KEY}:${intentId}`);

function PlanLinkCard({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { brand } = useBrandSite();
  return (
    <Card>
      <CardContent className="grid gap-3">
        <h2 className="text-heading">{t('billing.planLink.title', { brand })}</h2>
        {children}
      </CardContent>
    </Card>
  );
}

/**
 * A plan link opened where its checkout cannot start: `direct`, in a store that pays Vizbl itself;
 * `connect`, before the store is connected to an account. It says what to do instead of failing.
 */
export function PlanLinkNote({ reason }: { reason: 'direct' | 'connect' }) {
  const { t } = useTranslation();
  const { brand } = useBrandSite();
  return (
    <PlanLinkCard>
      <p className={HINT}>{t(`billing.planLink.${reason}`, { brand })}</p>
    </PlanLinkCard>
  );
}

/**
 * The app was opened by a plan link: the plan is the link's, so the checkout starts by itself, once,
 * and the merchant goes on to Shopify's approval page. Billing takes the link out of the address as
 * it opens, so a reload or Back from Shopify shows Billing and starts nothing; this card, where the
 * browser shows the page as it was left, keeps the way on to the charge it made. A link that cannot
 * be charged says why and stays good for another try.
 */
export function PlanLinkCheckout({ planLink }: { planLink: string }) {
  const { t } = useTranslation();
  // Kept apart from the checkout's own state, which a return to this page clears for the forms.
  const [approvalUrl, setApprovalUrl] = useState<string>();
  const checkout = useCheckout({
    onCheckout: ({ intent_id, confirmation_url }) => {
      setApprovalUrl(confirmation_url);
      rememberPlanLink({ intentId: intent_id, planLink });
    },
  });
  const start = useStartVizblSubscription({ mutation: { ...checkout.handlers, meta: { inlineError: true } } });
  const { mutate: reportEvent } = useReportVizblPlanLinkEvent({ mutation: { meta: { inlineError: true } } });
  const { mutate: startCheckout } = start;
  const begin = useCallback(() => {
    setApprovalUrl(undefined);
    startCheckout({ data: { kind: 'plan', plan_link: planLink } });
  }, [startCheckout, planLink]);

  // Once per opening: React's development double run of effects must not start two checkouts.
  const opened = useRef<string>(undefined);
  useEffect(() => {
    if (opened.current === planLink) return;
    opened.current = planLink;
    reportEvent({ planLink, data: { type: vizblPlanLinkEventTypeEnum.link_opened, client_event_id: `${planLink}:opened:${crypto.randomUUID()}` } });
    begin();
  }, [planLink, reportEvent, begin]);

  // A request the server refused says what is wrong, and asking again would not change it; one it could not serve is asked again.
  const refused = start.error instanceof ApiError && start.error.status < HTTP_SERVER_ERROR;
  const failed = checkout.refusal?.reason === vizblCheckoutReasonEnum.api_error || (start.isError && !refused);
  return (
    <PlanLinkCard>
      {start.isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          {t('billing.planLink.starting')}
        </p>
      ) : checkout.refusal ? (
        <CheckoutRefusal refusal={checkout.refusal} lead={isAboutAutoTopUp(checkout.refusal) ? t('billing.plans.autoTopUpRefused') : undefined} />
      ) : start.isError ? (
        <PaymentNote>
          <p>{apiMessage(start.error)}</p>
        </PaymentNote>
      ) : approvalUrl ? (
        <p className={HINT}>{t('billing.planLink.ready')}</p>
      ) : null}
      {start.isPending ? null : failed ? (
        <div>
          <Button size="sm" variant="secondary" onClick={begin}>
            {t('common.retry')}
          </Button>
        </div>
      ) : approvalUrl ? (
        <div className="flex flex-wrap gap-2">
          <ApprovalLink href={approvalUrl} size="sm" />
          <Button size="sm" variant="outline" onClick={begin}>
            {t('billing.planLink.again')}
          </Button>
        </div>
      ) : null}
    </PlanLinkCard>
  );
}
