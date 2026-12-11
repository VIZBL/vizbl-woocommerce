import { useStartVizblTopUp } from '@vizbl/admin-api/generated/hooks/Billing/useStartVizblTopUp';
import type { VizblBilling } from '@vizbl/admin-api/generated/types/VizblBilling';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { EYEBROW, HINT } from '../settings/settings-list';
import { emptyBalanceKey } from './billing-mode';
import { CheckoutAction, CheckoutRefusal, formatCount, formatMoney, useCheckout } from './checkout';

/** The choice of an amount the merchant types, beside the packages. */
const CUSTOM = 'custom';
const CHOSEN = 'aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background';

type Catalog = VizblBilling['token_catalog'];

/** The typed amount as tokens, or undefined while it is not a whole number within the catalog's bounds. */
export function customTokens({ text, catalog }: { text: string; catalog: Pick<Catalog, 'min_tokens' | 'max_tokens'> }): number | undefined {
  if (!/^\d+$/.test(text.trim())) return undefined;
  const tokens = Number(text.trim());
  return tokens >= catalog.min_tokens && tokens <= catalog.max_tokens ? tokens : undefined;
}

/**
 * A one-time top-up: a package, or an amount of the merchant's own. The charge is Shopify's, so the
 * button leaves for its approval page; the tokens arrive once Shopify confirms.
 */
function TopUp({ catalog }: { catalog: Catalog }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const id = useId();
  const [choice, setChoice] = useState(catalog.packages[0]?.id ?? CUSTOM);
  const [custom, setCustom] = useState('');
  const [touched, setTouched] = useState(false);
  const checkout = useCheckout();
  const start = useStartVizblTopUp({ mutation: checkout.handlers });
  // The offer is read again after a payment: a package it no longer has gives way to the first, not to an amount to type.
  const pack = choice === CUSTOM ? undefined : (catalog.packages.find((entry) => entry.id === choice) ?? catalog.packages[0]);
  const tokens = customTokens({ text: custom, catalog });
  const customInvalid = !pack && touched && tokens === undefined;
  const bounds = { min: catalog.min_tokens, max: catalog.max_tokens };

  const submit = () => {
    // Enter in the field submits the form even while its button is the link to a charge already made.
    if (start.isPending || checkout.approvalUrl) return;
    if (pack) return start.mutate({ data: { package_id: pack.id } });
    setTouched(true);
    if (tokens !== undefined) start.mutate({ data: { tokens } });
  };

  return (
    <form
      className="grid gap-4 border-t px-4 py-5 sm:px-6"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h2 className="text-heading">{t('billing.topUp.title')}</h2>
      <ToggleGroup
        aria-label={t('billing.topUp.legend')}
        variant="outline"
        spacing={1.5}
        value={[pack?.id ?? CUSTOM]}
        onValueChange={(next) => {
          if (typeof next[0] !== 'string') return;
          setChoice(next[0]);
          checkout.reset();
        }}
        className="flex-wrap"
      >
        {catalog.packages.map((entry) => (
          <ToggleGroupItem key={entry.id} value={entry.id} className={cn('tabular-nums', CHOSEN)}>
            {formatCount({ count: entry.tokens, language })}
          </ToggleGroupItem>
        ))}
        <ToggleGroupItem value={CUSTOM} className={CHOSEN}>
          {t('billing.topUp.custom')}
        </ToggleGroupItem>
      </ToggleGroup>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 rounded-lg bg-muted/60 p-4">
        {pack ? (
          <div className="grid gap-0.5 tabular-nums">
            <p className="text-base font-medium">{t('settings.plan.tokens', { count: pack.tokens + pack.bonus_tokens })}</p>
            <p className={HINT}>
              {pack.bonus_tokens ? (
                <>
                  {formatCount({ count: pack.tokens, language })}{' '}
                  <span className="font-medium text-success-text">{t('billing.topUp.bonus', { count: pack.bonus_tokens })}</span>
                </>
              ) : (
                t('billing.topUp.noBonus')
              )}
            </p>
          </div>
        ) : (
          <Field data-invalid={customInvalid ? true : undefined} className="max-w-xs">
            <FieldLabel htmlFor={`${id}-tokens`}>{t('billing.topUp.customLabel')}</FieldLabel>
            <Input
              id={`${id}-tokens`}
              inputMode="numeric"
              autoComplete="off"
              className="bg-background tabular-nums"
              value={custom}
              onChange={(event) => {
                setCustom(event.target.value);
                checkout.reset();
              }}
              onBlur={() => setTouched(true)}
              aria-invalid={customInvalid ? true : undefined}
              aria-describedby={`${id}-tokens-note`}
            />
            {customInvalid ? (
              <FieldError id={`${id}-tokens-note`}>{t('billing.topUp.customError', bounds)}</FieldError>
            ) : (
              <FieldDescription id={`${id}-tokens-note`} className="text-start">
                {t('billing.topUp.customHint', bounds)}
              </FieldDescription>
            )}
          </Field>
        )}
        <div className="flex items-center gap-4">
          {pack ? <p className="text-heading tabular-nums">{formatMoney({ money: pack.price, language })}</p> : null}
          <CheckoutAction type="submit" checkout={checkout} pending={start.isPending} label={t('billing.topUp.action')} />
        </div>
      </div>
      {checkout.refusal ? <CheckoutRefusal refusal={checkout.refusal} /> : null}
      <p className={HINT}>{t('billing.viaShopify')}</p>
    </form>
  );
}

/** The token balance, and under it the way to add to it. */
export function Tokens({ balance, catalog, metered }: { balance: VizblBilling['balance']; catalog: Catalog; metered: boolean }) {
  const { t, i18n } = useTranslation();
  return (
    <Card className="gap-0 py-0">
      <div className="grid gap-1 px-4 py-6 sm:px-6">
        <p className={EYEBROW}>{t('billing.balance.eyebrow')}</p>
        <p className="text-display tabular-nums">{formatCount({ count: balance.remaining, language: i18n.language })}</p>
        {balance.remaining <= 0 ? (
          <p className="text-sm text-destructive text-pretty">{t(emptyBalanceKey(metered))}</p>
        ) : balance.reserved ? (
          <p className={cn(HINT, 'tabular-nums')}>{t('billing.balance.reserved', { count: balance.reserved })}</p>
        ) : null}
      </div>
      <TopUp catalog={catalog} />
    </Card>
  );
}
