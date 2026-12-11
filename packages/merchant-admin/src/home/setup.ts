import type { Placement } from '@vizbl/admin-api/generated/types/Placement';
import { type ShopOverviewPlatformEnumKey, shopOverviewPlatformEnum } from '@vizbl/admin-api/generated/types/ShopOverview';
import type { StoreProductsSummary } from '@vizbl/admin-api/generated/types/StoreProductsSummary';
import type { ThemeCheck } from '@vizbl/admin-api/generated/types/ThemeCheck';
import type { ThemeReport } from '@vizbl/admin-api/generated/types/ThemeReport';
import type { VizblCheck } from '@vizbl/admin-api/generated/types/VizblCheck';
import type { VizblStatus } from '@vizbl/admin-api/generated/types/VizblStatus';

/**
 * The three rows of the setup card, in order: what the merchant does to get a button in front of
 * shoppers. Each is a separate truth: a row is done only on evidence. What the merchant cannot act
 * on (the catalog's own sync, a storefront check that no server runs yet) has no row.
 */
export type StepStatus = 'done' | 'todo' | 'problem' | 'unknown';
/** What still keeps a connected account's widgets from opening: a key not issued, a failed check, a check not run. */
type WidgetIssue = 'missing' | 'unchecked' | 'failed';

export type SetupStep =
  | {
      id: 'account';
      status: StepStatus;
      connected: boolean;
      company?: string;
      issue?: WidgetIssue;
      failure?: VizblCheck['code'];
      unchecked: string[];
      host: string;
    }
  | { id: 'objects'; status: StepStatus; objects: number; products: number; review: number }
  | { id: 'storefront'; status: StepStatus; placement: Placement | null | undefined; report: ThemeReport | undefined; checking: boolean };
type SetupStepId = SetupStep['id'];
type AccountStep = Extract<SetupStep, { id: 'account' }>;

const OK: VizblCheck['code'] = 'ok';

/** A theme report, or nothing when the platform cannot read its theme. */
export function themeReport(theme: ThemeCheck): ThemeReport | undefined {
  return 'available' in theme ? undefined : theme;
}

/**
 * The account is set up when it is connected and every active widget can open: a sync with the account
 * issues the keys and allows the domain, so a widget that cannot open is the account's to fix.
 */
function accountStep(vizbl: VizblStatus): SetupStep {
  const { connection } = vizbl;
  // The storefront's host goes with the step, for the fix a failed check names ("allow maison.test").
  const base: Pick<AccountStep, 'id' | 'connected' | 'company' | 'unchecked' | 'host'> = {
    id: 'account',
    connected: connection.connected,
    company: connection.account?.company.name,
    unchecked: [],
    host: vizbl.host,
  };
  if (!connection.connected) return { ...base, status: 'todo' };
  const active = vizbl.widgets.filter((widget) => widget.status === 'active');
  if (active.some((widget) => !widget.has_key)) return { ...base, status: 'todo', issue: 'missing' };
  const failure = active.map((widget) => vizbl.checks[widget.key_id]?.code).find((code) => code !== undefined && code !== OK);
  if (failure) return { ...base, status: 'problem', issue: 'failed', failure };
  const unchecked = [...new Set(active.filter((widget) => !vizbl.checks[widget.key_id]).map((widget) => widget.key_id))];
  if (unchecked.length) return { ...base, status: 'todo', issue: 'unchecked', unchecked };
  return { ...base, status: 'done' };
}

/**
 * The place the merchant chose, or undefined while there is none. A hosted store always answers a place,
 * its default until the merchant chooses one (`confirmed`). A WooCommerce store answers none until then
 * (VZ-2300), so any place it answers is the merchant's, also one saved before choices were confirmed.
 */
export function chosenPlacement({ placement, platform }: { placement: Placement | null | undefined; platform: ShopOverviewPlatformEnumKey }) {
  if (!placement) return undefined;
  return placement.confirmed || platform === shopOverviewPlatformEnum.woocommerce ? placement : undefined;
}

/**
 * Where the button shows is the merchant's choice of three positions, and the step is done once the theme
 * shows the buttons there: each position needs something switched on in the theme editor, so the choice
 * alone would leave a store with a finished setup and no button. A theme the app cannot read is taken at
 * the merchant's word. While the place is not known (its answer pending or failed) the step is unknown:
 * nothing is offered that would write over a choice the screen cannot see.
 */
function storefrontStep({
  placement,
  platform,
  theme,
  checking,
}: {
  placement: Placement | null | undefined;
  platform: ShopOverviewPlatformEnumKey;
  theme: ThemeCheck | undefined;
  checking: boolean;
}): SetupStep {
  const report = theme && themeReport(theme);
  if (placement === undefined) return { id: 'storefront', status: 'unknown', placement, report, checking };
  const unreadable = theme !== undefined && !report;
  const shows = unreadable || (report?.works === true && report.as_chosen);
  const status = chosenPlacement({ placement, platform }) && shows ? 'done' : 'todo';
  return { id: 'storefront', status, placement, report, checking };
}

/**
 * Products are linked once some product shows a button and none waits for the merchant: a store
 * rarely has a 3D object for every product, so the rest are not a step left undone. Vizbl keeps the
 * links, so the counts are its own, unknown while the account is not connected.
 */
function productsStep(products: StoreProductsSummary | undefined): SetupStep {
  if (!products) return { id: 'objects', status: 'todo', objects: 0, products: 0, review: 0 };
  const status: StepStatus = products.needs_review > 0 ? 'problem' : products.linked > 0 ? 'done' : 'todo';
  return { id: 'objects', status, objects: products.linked, products: products.products, review: products.needs_review };
}

/**
 * `placement`, `theme` and `products` are undefined until their answers arrive (or when they fail); `placement`
 * is null while a WooCommerce store has none chosen (VZ-2300); `checkingTheme` says the theme's is on its way.
 */
export function setupSteps({
  vizbl,
  placement,
  platform,
  theme,
  checkingTheme,
  products,
}: {
  vizbl: VizblStatus;
  placement: Placement | null | undefined;
  platform: ShopOverviewPlatformEnumKey;
  theme: ThemeCheck | undefined;
  checkingTheme: boolean;
  products: StoreProductsSummary | undefined;
}): SetupStep[] {
  return [accountStep(vizbl), productsStep(products), storefrontStep({ placement, platform, theme, checking: checkingTheme })];
}

/** The step to do now: the first one that is not done and that the merchant can act on. */
export function nextStep(steps: SetupStep[]): SetupStep | undefined {
  return steps.find((step) => step.status === 'todo' || step.status === 'problem');
}

/**
 * The assistant's first message, written from the state without calling the model (spec v3, 4.1):
 * connect first; everything that can be checked is done; or the next step.
 */
type Greeting = { kind: 'connect' } | { kind: 'ready' } | { kind: 'next'; done: number; total: number; step: SetupStepId };

export function greeting(steps: SetupStep[]): Greeting {
  const account = steps.find((step): step is AccountStep => step.id === 'account');
  if (!account?.connected) return { kind: 'connect' };
  // Ready only when every step is: a step not known yet is not taken as done.
  const next = nextStep(steps) ?? steps.find((step) => step.status !== 'done');
  if (!next) return { kind: 'ready' };
  return { kind: 'next', done: steps.filter((step) => step.status === 'done').length, total: steps.length, step: next.id };
}
