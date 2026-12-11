import { ApiError } from '@vizbl/admin-api/client';
import { useGetVizblBilling } from '@vizbl/admin-api/generated/hooks/Billing/useGetVizblBilling';
import { useGetVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetVizbl';
import { shopifySubscriptionStateEnum, type VizblBilling, vizblBillingBillingModeEnum } from '@vizbl/admin-api/generated/types/VizblBilling';
import { getRouteApi } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { BrandLink, useBrandSite } from '../brand-site';
import { ConnectButton } from '../connect';
import { PageHeader } from '../page';
import { apiMessage } from '../query';
import { HINT, ROW_LABEL, ROW_VALUE, SettingRow, SettingSection } from '../settings/settings-list';
import { AutoTopUpCard } from './auto-top-up';
import { billingModeOf, emptyBalanceKey } from './billing-mode';
import { holdPlanLink, PlanLinkCheckout, PlanLinkNote, releasePlanLink, waitingPlanLink } from './plan-link';
import { Tokens } from './top-up';

const route = getRouteApi('/billing');
const HTTP_NOT_FOUND = 404;

function BillingLoading() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4">
      <span role="status" className="sr-only">
        {t('common.loading')}
      </span>
      <Skeleton className="h-24 w-full" aria-hidden="true" />
      <Skeleton className="h-56 w-full" aria-hidden="true" />
      <Skeleton className="h-40 w-full" aria-hidden="true" />
    </div>
  );
}

/** Before an account is connected there is nothing to pay for: the screen offers connecting. */
function NotConnected() {
  const { t } = useTranslation();
  const { brand } = useBrandSite();
  return (
    <SettingSection id="connect" title={t('billing.balance.title')}>
      <SettingRow
        title={<span className={ROW_LABEL}>{t('billing.notConnected.title', { brand })}</span>}
        description={<p className={HINT}>{t('billing.notConnected.hint')}</p>}
      >
        <ConnectButton variant="default" />
      </SettingRow>
    </SettingSection>
  );
}

/** A subscription state the merchant has to know of before reading the sections under it; a working or absent one says nothing. */
const { pending, frozen, declined, expired, cancelled } = shopifySubscriptionStateEnum;
const SUBSCRIPTION_NOTICE = [pending, frozen, declined, expired, cancelled] as const;

function SubscriptionNotice({ state }: { state: VizblBilling['shopify_subscription']['state'] }) {
  const { t } = useTranslation();
  const notice = SUBSCRIPTION_NOTICE.find((name) => name === state);
  if (!notice) return null;
  return (
    <Alert variant={notice === frozen ? 'destructive' : 'default'}>
      <AlertDescription>{t(`billing.subscription.${notice}`)}</AlertDescription>
    </Alert>
  );
}

function Balance({ balance, metered }: { balance: VizblBilling['balance']; metered: boolean }) {
  const { t } = useTranslation();
  return (
    <SettingSection id="balance" title={t('billing.balance.title')}>
      <SettingRow
        title={<span className={ROW_LABEL}>{t('billing.balance.tokens')}</span>}
        description={balance.remaining <= 0 ? <p className="text-sm text-destructive text-pretty">{t(emptyBalanceKey(metered))}</p> : undefined}
      >
        <span className={cn(ROW_VALUE, 'tabular-nums')}>
          <span className="text-heading">{t('settings.plan.tokens', { count: balance.remaining })}</span>
          {balance.reserved ? <span className="text-muted-foreground">{t('settings.plan.reserved', { count: balance.reserved })}</span> : null}
        </span>
      </SettingRow>
    </SettingSection>
  );
}

/** A store that pays Vizbl directly (a card, an invoice) tops up in its account, not here. */
function DirectPayments({ manageUrl }: { manageUrl: string | null }) {
  const { t } = useTranslation();
  const { brand, topUp } = useBrandSite();
  return (
    <SettingSection id="payments" title={t('billing.direct.title')}>
      <SettingRow
        title={<span className={ROW_LABEL}>{t('billing.direct.row', { brand })}</span>}
        description={<p className={HINT}>{t('billing.direct.hint', { brand })}</p>}
      >
        <BrandLink href={manageUrl ?? topUp} label={t('billing.direct.open')} />
      </SettingRow>
    </SettingSection>
  );
}

/**
 * VZ-2622 (Fedor, 2.12): the app sells no plans and offers no choice of one — Billing is the token balance and its
 * top-up. A Shopify store buys tokens through Shopify Billing here (and may top up by itself); any other store tops up
 * in its Vizbl account. A plan the account still has elsewhere (an owner-assigned fixed plan) is not shown here.
 */
function Offer({ billing }: { billing: VizblBilling }) {
  const metered = billingModeOf(billing) === vizblBillingBillingModeEnum.metered;
  if (!billing.can_pay_here)
    return (
      <>
        <Balance balance={billing.balance} metered={metered} />
        <DirectPayments manageUrl={billing.manage_url} />
      </>
    );
  return (
    <>
      <SubscriptionNotice state={billing.shopify_subscription.state} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Tokens balance={billing.balance} catalog={billing.token_catalog} metered={metered} />
        <AutoTopUpCard
          here={billing.auto_top_up_here}
          approved={billing.usage_charge_here}
          elsewhere={billing.auto_top_up_elsewhere}
          joinsPlan={billing.auto_top_up_joins_plan}
          autoTopUp={billing.auto_top_up}
          subscription={billing.shopify_subscription}
          bounds={billing.token_catalog}
        />
      </div>
    </>
  );
}

/** What the screen says it is for: tokens, or tokens for generations where the widgets are counted, not charged. */
const descriptionOf = (billing: VizblBilling | undefined) =>
  billing && billingModeOf(billing) === vizblBillingBillingModeEnum.metered ? 'billing.descriptionMetered' : 'billing.description';

/**
 * Billing (VZ-2301, VZ-2622): the token balance, a top-up and auto top-up. Vizbl keeps
 * the prices and the balance; a Shopify store pays through Shopify Billing, any other in its Vizbl
 * account. Opened by a plan link (VZ-2309), the screen starts that plan's checkout first.
 */
export function Billing() {
  const { t } = useTranslation();
  const { brand } = useBrandSite();
  const { plan_link: linkInAddress } = route.useSearch();
  const navigate = route.useNavigate();
  // The link is taken once, as the app is opened by it, and leaves the address: a reload, Back from
  // Shopify or a click in the navigation then opens Billing, and does not start the link's checkout again.
  // A link opened before the store was connected waited in this tab for the connection.
  const [planLink] = useState(() => linkInAddress ?? waitingPlanLink());
  useEffect(() => {
    // The host's own parameters stay: the navigation's links carry them on.
    if (linkInAddress) void navigate({ to: '/billing', search: (address) => ({ ...address, plan_link: undefined }), replace: true });
  }, [linkInAddress, navigate]);
  const inline = { meta: { inlineError: true } };
  const vizbl = useGetVizbl({ query: inline });
  const connected = vizbl.data?.connection.connected;
  useEffect(() => {
    if (!planLink || connected === undefined) return;
    if (connected) releasePlanLink();
    else holdPlanLink(planLink);
  }, [planLink, connected]);
  const billing = useGetVizblBilling({ query: { ...inline, enabled: connected === true } });
  // Vizbl has no billing through the app for this account (not opened yet): the screen says where it is, and is not an error.
  const elsewhere = billing.error instanceof ApiError && billing.error.status === HTTP_NOT_FOUND;
  const error = vizbl.error ?? (elsewhere ? null : billing.error);
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title={t('billing.title')} description={t(descriptionOf(billing.data), { brand })} />
      {error ? (
        // Beside what is already on the screen: an answer that failed to refresh takes no started payment away.
        <Alert variant="destructive">
          <AlertDescription>{apiMessage(error)}</AlertDescription>
          <AlertAction>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void vizbl.refetch();
                // Without a connection there is no offer to read: it is asked for by itself once the account is connected.
                if (connected) void billing.refetch();
              }}
            >
              {t('common.retry')}
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
      {connected === false ? (
        <>
          {planLink ? <PlanLinkNote reason="connect" /> : null}
          <NotConnected />
        </>
      ) : billing.data ? (
        <>
          {!planLink ? null : billing.data.can_pay_here ? <PlanLinkCheckout planLink={planLink} /> : <PlanLinkNote reason="direct" />}
          <Offer billing={billing.data} />
        </>
      ) : elsewhere ? (
        <DirectPayments manageUrl={null} />
      ) : error ? null : (
        <BillingLoading />
      )}
    </div>
  );
}
