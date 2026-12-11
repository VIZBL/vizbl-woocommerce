import { type VizblBilling, vizblBillingBillingModeEnum } from '@vizbl/admin-api/generated/types/VizblBilling';

/**
 * How the account pays for its widgets (VZ-2516): a metered store has them counted, not charged, and keeps its tokens
 * for generations. A backend that does not name the mode reads `tokens`. The app shows no plan (VZ-2622).
 */
export const billingModeOf = (billing: VizblBilling) => billing.billing_mode ?? vizblBillingBillingModeEnum.tokens;

/** An empty balance stops the widgets only in `tokens` mode; a metered store's widgets go on. */
export const emptyBalanceKey = (metered: boolean) => (metered ? 'billing.balance.emptyMetered' : 'billing.balance.empty');
