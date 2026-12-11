import { getVizblBillingQueryKey } from '@vizbl/admin-api/generated/hooks/Billing/useGetVizblBilling';
import { useStartVizblSubscription } from '@vizbl/admin-api/generated/hooks/Billing/useStartVizblSubscription';
import { useStartVizblUsageCapChange } from '@vizbl/admin-api/generated/hooks/Billing/useStartVizblUsageCapChange';
import { useUpdateVizblAutoTopUp } from '@vizbl/admin-api/generated/hooks/Billing/useUpdateVizblAutoTopUp';
import type { VizblAutoTopUpChange } from '@vizbl/admin-api/generated/types/VizblAutoTopUpChange';
import { autoTopUpStateEnum, type VizblBilling } from '@vizbl/admin-api/generated/types/VizblBilling';
import { vizblAutoTopUpSchema } from '@vizbl/admin-api/generated/zod/vizblAutoTopUpSchema';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { useBrandSite } from '../brand-site';
import { HINT, StatusText } from '../settings/settings-list';
import { CheckoutAction, CheckoutRefusal, formatDate, formatMoney, PaymentNote, useCheckout } from './checkout';
import { customTokens } from './top-up';

type AutoTopUp = VizblBilling['auto_top_up'];
type Bounds = Pick<VizblBilling['token_catalog'], 'min_tokens' | 'max_tokens'>;
/** Why Vizbl changed nothing of auto top-up. */
type Refusal = Extract<VizblAutoTopUpChange, { reason: unknown }>['reason'];

/** The rules of the limit and the threshold are the API's own; the form adds only how they are typed. */
const { capped_amount, threshold_tokens } = vizblAutoTopUpSchema.shape;
const WHOLE = /^\d+$/;
/** The issue of a top-up that is not above the threshold: its field says so instead of naming its range. */
const NOT_ABOVE_THRESHOLD = 'not_above_threshold';

/** Shopify bills the app's charges in US dollars, whatever the store sells in. */
const CAP_CURRENCY = 'USD';
const currencySymbol = (language: string) =>
  new Intl.NumberFormat(language, { style: 'currency', currency: CAP_CURRENCY }).formatToParts(0).find((part) => part.type === 'currency')?.value ??
  CAP_CURRENCY;

/**
 * The form as the merchant types it; the bounds of one top-up come from the offer. A top-up adds
 * more than the balance it starts at: Vizbl takes no other, and says so only after the merchant
 * approved the charge in Shopify, so the form says it first.
 */
const autoTopUpForm = ({ min_tokens, max_tokens }: Bounds) =>
  z
    .object({
      threshold: z
        .string()
        .trim()
        .regex(WHOLE)
        .refine((text) => threshold_tokens.safeParse(Number(text)).success),
      // One top-up is an amount of the catalog, by the same rule as an amount typed on the screen.
      amount: z.string().refine((text) => customTokens({ text, catalog: { min_tokens, max_tokens } }) !== undefined),
      cap: z.string().trim().pipe(capped_amount),
    })
    .refine(({ threshold, amount }) => !WHOLE.test(threshold.trim()) || !WHOLE.test(amount.trim()) || Number(amount) > Number(threshold), {
      path: ['amount'],
      error: NOT_ABOVE_THRESHOLD,
    });
type AutoTopUpForm = z.infer<ReturnType<typeof autoTopUpForm>>;

const AUTO_TOP_UP_TONE = { off: 'neutral', needs_approval: 'danger', active: 'success', cap_reached: 'danger' } as const satisfies Record<
  AutoTopUp['state'],
  string
>;

/**
 * Auto top-up through Shopify: when the balance falls to a threshold, Vizbl adds tokens and Shopify
 * charges for them, never past the limit the merchant approved for 30 days. The limit is what the
 * merchant approves in Shopify: the first one, and each change of it, leaves for Shopify's page.
 * Under an approved limit the threshold, the size of a top-up and whether it runs at all are
 * Vizbl's own, and change here at once (VZ-2316).
 */
interface AutoTopUpProps {
  /** Auto top-up runs through this store's Shopify subscription now. */
  here: boolean;
  /** The store's subscription carries a limit the merchant approved, whether auto top-up is on or off: it changes in place, by the switch and the form. */
  approved: boolean;
  /** Auto top-up runs under the limit of another store of the account: this form starts one of this store's own. */
  elsewhere: boolean;
  /** The store pays for a plan through Shopify with no limit beside it: Shopify adds one only by approving the plan again. */
  joinsPlan: boolean;
  autoTopUp: AutoTopUp;
  subscription: VizblBilling['shopify_subscription'];
  bounds: Bounds;
}

/**
 * What saving the form asks for under an approved limit: the settings when the merchant changed
 * them or auto top-up is off (saving turns it on), and another limit when the amount is another one.
 */
function approvedChanges({
  values,
  autoTopUp,
  cap,
}: {
  values: { threshold_tokens: number; top_up_tokens: number; capped_amount: string };
  autoTopUp: AutoTopUp;
  cap: string | undefined;
}) {
  const { threshold_tokens, top_up_tokens, capped_amount } = values;
  const settings = autoTopUp.state === autoTopUpStateEnum.off || threshold_tokens !== autoTopUp.threshold_tokens || top_up_tokens !== autoTopUp.top_up_tokens;
  return {
    settings: settings ? { enabled: true, threshold_tokens, top_up_tokens } : undefined,
    cap: Number(capped_amount) === Number(cap) ? undefined : { capped_amount },
  };
}

/** The offer is read again whatever came of a change: a request that failed may have reached Vizbl, and a refusal says the offer shown is stale. */
function useOfferRefresh() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: getVizblBillingQueryKey() });
}

/**
 * Auto top-up changed at Vizbl alone. `whenRead`: the change is not over until the offer is read
 * again, so what shows it — the switch, the card behind a form that closes — never shows what it had.
 * A save that goes on to ask for the limit does not wait: the limit is asked for the moment the
 * numbers are saved.
 */
function useAutoTopUpSettings({ whenRead }: { whenRead: boolean }) {
  const refreshOffer = useOfferRefresh();
  return useUpdateVizblAutoTopUp({ mutation: { onSettled: whenRead ? refreshOffer : () => void refreshOffer() } });
}

function AutoTopUpForm({
  here,
  approved,
  joinsPlan,
  autoTopUp,
  subscription,
  bounds,
  onSaved,
  onBusyChange,
}: AutoTopUpProps & { onSaved: () => void; onBusyChange: (busy: boolean) => void }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const checkout = useCheckout();
  const refreshOffer = useOfferRefresh();
  const start = useStartVizblSubscription({ mutation: checkout.handlers });
  // The answer about the limit is shown at once; the offer is read again beside it, not before it.
  const changeCap = useStartVizblUsageCapChange({ mutation: { ...checkout.handlers, onSettled: () => void refreshOffer() } });
  const settingsOnly = useAutoTopUpSettings({ whenRead: true });
  const settingsThenLimit = useAutoTopUpSettings({ whenRead: false });
  /** What Vizbl refused of the threshold and the size. */
  const [refused, setRefused] = useState<Refusal>();
  /** This save changed the threshold and the size before it asked for the limit: a limit that came to nothing is told with that. */
  const [settingsSaved, setSettingsSaved] = useState(false);
  const saving = settingsOnly.isPending || settingsThenLimit.isPending;
  const pending = start.isPending || changeCap.isPending || saving;
  useEffect(() => onBusyChange(pending), [pending, onBusyChange]);
  const form = useForm<AutoTopUpForm>({
    resolver: zodResolver(autoTopUpForm(bounds)),
    defaultValues: {
      threshold: String(autoTopUp.threshold_tokens),
      amount: String(autoTopUp.top_up_tokens || bounds.min_tokens),
      // A limit of a subscription that is not this store's, or not in force, is not the merchant's own here: the field starts empty.
      cap: approved || here ? (subscription.capped_amount?.amount ?? '') : '',
    },
  });
  const { errors } = form.formState;
  const range = { min: bounds.min_tokens, max: bounds.max_tokens };

  /** What is asked for changed, or is asked again: nothing said about the last try is about it. */
  const clear = () => {
    // Nothing is typed while a save runs: its answer is about the numbers it was sent with.
    if (pending) return;
    checkout.reset();
    changeCap.reset();
    setRefused(undefined);
    setSettingsSaved(false);
  };

  const submit = (typed: AutoTopUpForm) => {
    // Enter in a field submits the form even while its button is the link to a charge already made.
    if (pending || checkout.approvalUrl) return;
    clear();
    const values = { threshold_tokens: Number(typed.threshold), top_up_tokens: Number(typed.amount), capped_amount: typed.cap };
    if (!approved) {
      start.mutate({ data: { kind: 'auto_top_up', ...values } });
      return;
    }
    const changes = approvedChanges({ values, autoTopUp, cap: subscription.capped_amount?.amount });
    const askForLimit = ({ saved }: { saved: boolean }) => {
      if (changes.cap) {
        setSettingsSaved(saved);
        changeCap.mutate({ data: changes.cap });
        return;
      }
      if (saved) toast.add({ title: t('billing.auto.saved'), type: 'success' });
      onSaved();
    };
    if (!changes.settings) {
      askForLimit({ saved: false });
      return;
    }
    // The threshold and the size go first: Vizbl takes a limit only if it covers a top-up of the saved size.
    (changes.cap ? settingsThenLimit : settingsOnly).mutate(
      { data: changes.settings },
      {
        onSuccess: (change) => {
          if ('reason' in change) setRefused(change.reason);
          else askForLimit({ saved: true });
        },
      },
    );
  };

  return (
    <form className="grid gap-4" noValidate onChange={clear} onSubmit={(event) => void form.handleSubmit(submit)(event)}>
      {(approved || here) && autoTopUp.state === autoTopUpStateEnum.cap_reached ? (
        <p className="text-sm text-destructive text-pretty">{t('billing.auto.capReached')}</p>
      ) : null}
      <div className="grid gap-4">
        <Field data-invalid={errors.threshold ? true : undefined}>
          <FieldLabel htmlFor={`${id}-threshold`}>{t('billing.auto.threshold')}</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id={`${id}-threshold`}
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              // A top-up is checked against the threshold: changing the threshold checks it again.
              {...form.register('threshold', { deps: ['amount'] })}
              readOnly={pending}
              aria-invalid={errors.threshold ? true : undefined}
              aria-describedby={`${id}-threshold-note`}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>{t('billing.auto.tokensUnit')}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          {errors.threshold ? (
            <FieldError id={`${id}-threshold-note`}>{t('billing.auto.wholeNumber')}</FieldError>
          ) : (
            <FieldDescription id={`${id}-threshold-note`}>{t('billing.auto.thresholdHint')}</FieldDescription>
          )}
        </Field>
        <Field data-invalid={errors.amount ? true : undefined}>
          <FieldLabel htmlFor={`${id}-amount`}>{t('billing.auto.amount')}</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id={`${id}-amount`}
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              {...form.register('amount')}
              readOnly={pending}
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={`${id}-amount-note`}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>{t('billing.auto.tokensUnit')}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          {errors.amount ? (
            <FieldError id={`${id}-amount-note`}>
              {errors.amount.message === NOT_ABOVE_THRESHOLD ? t('billing.auto.amountAboveThreshold') : t('billing.auto.amountError', range)}
            </FieldError>
          ) : (
            <FieldDescription id={`${id}-amount-note`}>{t('billing.auto.amountHint', range)}</FieldDescription>
          )}
        </Field>
        <Field data-invalid={errors.cap ? true : undefined}>
          <FieldLabel htmlFor={`${id}-cap`}>{t('billing.auto.cap')}</FieldLabel>
          <InputGroup>
            <InputGroupAddon>
              <InputGroupText>{currencySymbol(i18n.language)}</InputGroupText>
            </InputGroupAddon>
            <InputGroupInput
              id={`${id}-cap`}
              inputMode="decimal"
              autoComplete="off"
              className="tabular-nums"
              {...form.register('cap')}
              readOnly={pending}
              aria-invalid={errors.cap ? true : undefined}
              aria-describedby={`${id}-cap-note`}
            />
          </InputGroup>
          {errors.cap ? (
            <FieldError id={`${id}-cap-note`}>{t('billing.auto.capError')}</FieldError>
          ) : (
            <FieldDescription id={`${id}-cap-note`}>{t('billing.auto.capHint')}</FieldDescription>
          )}
        </Field>
      </div>
      {refused ? (
        <PaymentNote>
          <p>{t(`billing.refusal.${refused}`)}</p>
        </PaymentNote>
      ) : null}
      {checkout.refusal ? (
        <CheckoutRefusal
          refusal={checkout.refusal}
          lead={settingsSaved ? t('billing.auto.limitNotChanged') : undefined}
          // A limit is changed on a charge that exists: Shopify refusing it created no charge to speak of.
          notCreated={changeCap.isSuccess ? t('billing.auto.limitNotStarted') : undefined}
        />
      ) : null}
      {/* The request for the limit failed outright: the failure is told by the screen's notice, and what was saved before it here. */}
      {settingsSaved && changeCap.isError ? (
        <PaymentNote>
          <p>{t('billing.auto.limitNotChanged')}</p>
        </PaymentNote>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className={HINT}>{approved ? t('billing.auto.approvedHint') : joinsPlan ? t('billing.auto.withPlanHint') : t('billing.viaShopify')}</p>
        <CheckoutAction
          type="submit"
          variant="outline"
          checkout={checkout}
          pending={pending}
          pendingLabel={saving ? t('common.saving') : undefined}
          label={here ? t('billing.auto.update') : t('billing.auto.turnOn')}
        />
      </div>
    </form>
  );
}

/** Auto top-up as its state and the numbers it works by; changing them opens the form in a dialog. */
export function AutoTopUpCard(props: AutoTopUpProps) {
  const { t, i18n } = useTranslation();
  const { brand } = useBrandSite();
  const language = i18n.language;
  const { here, approved, elsewhere, autoTopUp, subscription } = props;
  const [open, setOpen] = useState(false);
  /** The form is saving: closing it now would leave the save half done, the limit never asked for. */
  const [saving, setSaving] = useState(false);
  const settings = useAutoTopUpSettings({ whenRead: true });
  const on = autoTopUp.state !== autoTopUpStateEnum.off;
  /** Off and on again under the approved limit, at the numbers Vizbl has saved. */
  const turn = (enabled: boolean) =>
    settings.mutate(
      { data: { enabled } },
      {
        onSuccess: (change) => {
          if ('reason' in change) {
            toast.add({ title: t(`billing.refusal.${change.reason}`), type: 'error' });
            return;
          }
          // On, and yet nothing will be charged: the merchant reads why at once, not when the balance runs out.
          const held = change.auto_top_up.state === autoTopUpStateEnum.cap_reached;
          toast.add({ title: t(!enabled ? 'billing.auto.switchedOff' : held ? 'billing.auto.switchedOnHeld' : 'billing.auto.switchedOn'), type: 'success' });
        },
      },
    );
  // Running, and not through this store: under the limit of another store of the account, or — `active` with no
  // limit anywhere — as the card top-up of the account, set in Vizbl and not by this form.
  const byCard = !here && !elsewhere && autoTopUp.state === autoTopUpStateEnum.active;
  // The numbers shown are this store's own: those of its limit, approved or (for a backend that names no store) running.
  const shown = approved || here;
  const facts = [
    { name: t('billing.auto.startsAt'), value: t('settings.plan.tokens', { count: autoTopUp.threshold_tokens }) },
    { name: t('billing.auto.adds'), value: t('settings.plan.tokens', { count: autoTopUp.top_up_tokens }) },
    ...(subscription.capped_amount ? [{ name: t('billing.auto.cap'), value: formatMoney({ money: subscription.capped_amount, language }) }] : []),
  ];
  return (
    <Card className="gap-0 px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="text-heading">{t('billing.auto.title')}</h2>
        <StatusText tone={elsewhere || byCard ? 'neutral' : AUTO_TOP_UP_TONE[autoTopUp.state]}>
          {elsewhere ? t('billing.auto.otherStore') : byCard ? t('billing.auto.elsewhere', { brand }) : t(`billing.auto.state.${autoTopUp.state}`)}
        </StatusText>
      </div>
      {shown ? (
        <dl className="mt-3 divide-y divide-border/60 text-sm">
          {facts.map((fact) => (
            <div key={fact.name} className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground">{fact.name}</dt>
              <dd className="font-medium tabular-nums">{fact.value}</dd>
            </div>
          ))}
          {subscription.used_in_cycle ? (
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground">{t('billing.auto.charged')}</dt>
              <dd className="grid justify-items-end font-medium tabular-nums">
                {formatMoney({ money: subscription.used_in_cycle, language })}
                {subscription.cycle_ends_at ? (
                  <span className="font-normal whitespace-nowrap text-muted-foreground">
                    {t('billing.auto.until', { date: formatDate({ at: subscription.cycle_ends_at, language }) })}
                  </span>
                ) : null}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : (
        <p className={cn(HINT, 'mt-2')}>{t('billing.auto.intro')}</p>
      )}
      <div className="mt-auto flex items-center justify-between gap-4 pt-4">
        <Dialog open={open} onOpenChange={(next) => (next || !saving ? setOpen(next) : undefined)}>
          <DialogTrigger render={<Button size="sm" variant="outline" />}>{shown ? t('billing.auto.change') : t('billing.auto.setUp')}</DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('billing.auto.title')}</DialogTitle>
              <DialogDescription>{t('billing.auto.dialogHint')}</DialogDescription>
            </DialogHeader>
            <AutoTopUpForm {...props} onSaved={() => setOpen(false)} onBusyChange={setSaving} />
          </DialogContent>
        </Dialog>
        {approved ? <Switch aria-label={t('billing.auto.title')} checked={on} disabled={settings.isPending} onCheckedChange={turn} /> : null}
      </div>
    </Card>
  );
}
