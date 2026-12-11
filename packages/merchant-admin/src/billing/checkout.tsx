import { type VizblCheckout, vizblCheckoutReasonEnum } from '@vizbl/admin-api/generated/types/VizblCheckout';
import type { VizblUsageCapChange } from '@vizbl/admin-api/generated/types/VizblUsageCapChange';
import { type ComponentProps, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ExternalLinkGlyph } from '../external-link';
import { linkButton } from '../link-button';

/** An amount of the offer, written the way the merchant's language writes money. */
export function formatMoney({ money, language }: { money: { amount: string; currency_code: string }; language: string }): string {
  return new Intl.NumberFormat(language, { style: 'currency', currency: money.currency_code }).format(Number(money.amount));
}

/** A number of tokens, with the digit grouping of the merchant's language. */
export function formatCount({ count, language }: { count: number; language: string }): string {
  return new Intl.NumberFormat(language).format(count);
}

export function formatDate({ at, language }: { at: string; language: string }): string {
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(at));
}

/** The platform's approval page replaces the admin: inside the Shopify admin only the top window can show it. */
const TOP_WINDOW = '_top';

type StartedCheckout = { intent_id: string; confirmation_url: string };
/** What starting a payment answers, or starting a change of the limit of auto top-up: that one has no payment of its own. */
type Started = VizblCheckout | VizblUsageCapChange;
/** Why no charge was created, or no change of the limit started, with the platform's own words where it gave any. */
type Refusal = Pick<Extract<Started, { reason: unknown }>, 'reason' | 'detail'>;

/**
 * What a started payment came to: the merchant leaves for the platform's approval page, or reads
 * why no charge was created. `approvalUrl` stays for a link, should the browser hold the redirect back.
 * `handlers` go to the mutation that starts the payment: each start begins from a clean state.
 */
export function useCheckout({ onCheckout }: { onCheckout?: (checkout: StartedCheckout) => void } = {}) {
  const [refusal, setRefusal] = useState<Refusal>();
  const [approvalUrl, setApprovalUrl] = useState<string>();
  // An answer can arrive after the merchant closed the form or left the screen: it then takes them nowhere.
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  // Back from the approval page, the browser can show this page as it was left: the payment is offered anew.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setApprovalUrl(undefined);
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, []);
  const settle = useCallback(
    (checkout: Started) => {
      if (!shown.current) return;
      if ('reason' in checkout) {
        setRefusal({ reason: checkout.reason, detail: checkout.detail });
        return;
      }
      setApprovalUrl(checkout.confirmation_url);
      // The way to the charge comes first: nothing the screen does about it afterwards may keep the merchant from it.
      window.open(checkout.confirmation_url, TOP_WINDOW);
      if ('intent_id' in checkout) onCheckout?.(checkout);
    },
    [onCheckout],
  );
  /** What is to be paid changed, or is asked for again: neither the charge nor the refusal of the last try is about it. */
  const reset = useCallback(() => {
    setRefusal(undefined);
    setApprovalUrl(undefined);
  }, []);
  const handlers = useMemo(() => ({ onMutate: reset, onSuccess: settle }), [reset, settle]);
  return { refusal, approvalUrl, reset, handlers };
}

/** The way on to the platform's approval page of a charge that exists. */
export function ApprovalLink({ href, variant, size }: Pick<ComponentProps<typeof Button>, 'variant' | 'size'> & { href: string }) {
  const { t } = useTranslation();
  return (
    <a href={href} target={TOP_WINDOW} className={linkButton({ variant, size })}>
      {t('billing.continue')}
      <ExternalLinkGlyph />
    </a>
  );
}

type CheckoutActionProps = Pick<ComponentProps<typeof Button>, 'variant' | 'size' | 'type' | 'onClick'> & {
  checkout: Pick<ReturnType<typeof useCheckout>, 'approvalUrl'>;
  pending: boolean;
  label: string;
  /** What the button says while it waits, when that is not the way to Shopify. */
  pendingLabel?: string;
};

/**
 * The button that starts a payment. Once the charge exists it is a link to the approval page: the
 * redirect is the browser's to allow, and a merchant it kept here still has a way on.
 */
export function CheckoutAction({ checkout, pending, label, pendingLabel, variant, size, type = 'button', onClick }: CheckoutActionProps) {
  const { t } = useTranslation();
  if (checkout.approvalUrl) return <ApprovalLink href={checkout.approvalUrl} variant={variant} size={size} />;
  return (
    <Button type={type} variant={variant} size={size} disabled={pending} aria-busy={pending} onClick={onClick}>
      {pending ? <Spinner data-icon="inline-start" /> : null}
      {pending ? (pendingLabel ?? t('billing.opening')) : label}
    </Button>
  );
}

const { tokens_out_of_range, tokens_not_above_threshold, balance_limit, cap_out_of_range } = vizblCheckoutReasonEnum;
/** The reasons that are about the numbers of auto top-up. A plan takes auto top-up along, so a plan can be refused for them. */
const AUTO_TOP_UP_REASONS: readonly Refusal['reason'][] = [tokens_out_of_range, tokens_not_above_threshold, balance_limit, cap_out_of_range];
export const isAboutAutoTopUp = (refusal: Refusal): boolean => AUTO_TOP_UP_REASONS.includes(refusal.reason);

/**
 * Why no charge was created, in the words of what the merchant can do about it. `lead`: what did
 * happen before it, said first. `notCreated`: what the platform refused, where that was not a charge.
 */
export function CheckoutRefusal({ refusal, lead, notCreated }: { refusal: Refusal; lead?: string; notCreated?: string }) {
  const { t } = useTranslation();
  const platformRefused = refusal.reason === vizblCheckoutReasonEnum.api_error;
  return (
    <PaymentNote>
      {lead ? <p>{lead}</p> : null}
      <p>{platformRefused && notCreated ? notCreated : t(`billing.refusal.${refusal.reason}`)}</p>
      {refusal.detail ? <p>{t('billing.refusal.detail', { message: refusal.detail })}</p> : null}
    </PaymentNote>
  );
}

/** What went wrong with a payment, where it was started: a filled note, as Settings shows a sync's problems. */
export function PaymentNote({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="grid gap-1 rounded-lg bg-destructive-subtle p-3 text-sm text-destructive text-pretty">
      {children}
    </div>
  );
}
