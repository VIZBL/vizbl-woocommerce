import { getVizblBillingIntentPathParamsSchema } from '@vizbl/admin-api/generated/zod/Billing/getVizblBillingIntentSchema';
import { createRootRoute, createRoute, createRouter, Link, lazyRouteComponent, Outlet, redirect } from '@tanstack/react-router';
import { createElement } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { Home } from './home/home';
import { shopBridge } from './platform';
import { QueryProvider } from './query';
import { SECTIONS } from './sections';
import { ShopGate } from './shop';

/** The app's address inside the Shopify admin (`packages/shopify/src/app.ts`); App Bridge links are relative to the app URL. */
const SHOPIFY_BASE = '/shopify';

/** The page column, one width for every screen; the app's navigation starts on the same edge. */
const PAGE_WIDTH = 'max-w-5xl';

/** The parameter of the address the app is opened with by a plan link (VZ-2309). */
const PLAN_LINK_PARAM = 'plan_link';

/**
 * A section of the navigation as a tab (the v3 mockup, docs/mockups/v3-screens.html): a bordered
 * button on the page, the current one filled dark. Links, not ARIA tabs: each opens its own screen.
 */
const SECTION_TAB = cn(
  'inline-flex h-8 items-center rounded-lg border border-border bg-background px-3.5 text-sm font-medium text-foreground transition-colors outline-none',
  'hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
  // The current page in the brand's color, the one fill the navigation has.
  'aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground',
);

/**
 * What the host put in the address (the shop, its session), for the navigation's links to carry on.
 * A plan link is not the host's: it is for the one opening, and no link of the navigation repeats it.
 */
function hostQuery(): string {
  const query = new URLSearchParams(window.location.search);
  query.delete(PLAN_LINK_PARAM);
  const text = query.toString();
  return text ? `?${text}` : '';
}

/** Inside the Shopify admin the host draws the navigation (App Bridge); elsewhere the app does. */
function Navigation() {
  const { t } = useTranslation();
  if (shopBridge()) {
    const shopQuery = hostQuery();
    return createElement(
      's-app-nav',
      null,
      SECTIONS.map(({ to, label, exact }) =>
        createElement('s-link', { key: to, href: `${SHOPIFY_BASE}${to}${shopQuery}`, rel: exact ? 'home' : undefined }, t(label)),
      ),
    );
  }
  return (
    // On the page, on the content's edge, above each screen's title.
    <nav aria-label={t('nav.label')} className={cn('mx-auto w-full px-4 pt-6 sm:px-6 sm:pt-8', PAGE_WIDTH)}>
      <ul className="flex flex-wrap gap-1.5">
        {SECTIONS.map(({ to, label, exact }) => (
          <li key={to}>
            {/* The section is current whatever the address's query (a host passes its own parameters). */}
            <Link to={to} activeOptions={{ exact, includeSearch: false }} className={SECTION_TAB}>
              {t(label)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Frame() {
  return (
    <QueryProvider>
      <TooltipProvider>
        <Navigation />
        <main className={cn('mx-auto w-full px-4 py-6 sm:px-6 sm:py-8', PAGE_WIDTH)}>
          <ShopGate>
            <Outlet />
          </ShopGate>
        </main>
      </TooltipProvider>
    </QueryProvider>
  );
}

/** The parameter the Vizbl backend opens the app with for a plan it sent a link to (node-backend PLAN_LINK_APP_PARAM). */
const planLinkSearch = (search: Record<string, unknown>): { plan_link?: string } => {
  // A link is a UUID: anything else in its place never reaches a request's address. Named even when
  // absent: a route's search is laid over the address's own, which would keep the raw value.
  const planLink = z.uuid().safeParse(search[PLAN_LINK_PARAM]);
  return { [PLAN_LINK_PARAM]: planLink.success ? planLink.data : undefined };
};
/**
 * The parameter Shopify's return address carries after its approval page (node-backend shopifyReturnUrl).
 * An intent's id is one word, by the API's own rule: like the plan link, nothing else reaches a request's address.
 */
const intentSearch = (search: Record<string, unknown>): { intent_id?: string } => {
  const params = getVizblBillingIntentPathParamsSchema.safeParse({ intentId: search.intent_id });
  return { intent_id: params.success ? params.data.intentId : undefined };
};

const root = createRootRoute({ component: Frame });
const home = createRoute({
  getParentRoute: () => root,
  path: '/',
  component: Home,
  validateSearch: planLinkSearch,
  // A plan link opens the app at its home address (VZ-2309): the plan's checkout is on Billing.
  beforeLoad: ({ search }) => {
    if (search.plan_link) throw redirect({ to: '/billing', search, replace: true });
  },
});
/** The addresses the Vizbl backend sends a Shopify merchant to: `/billing` to manage, `/billing/return` after an approval. */
const billing = createRoute({
  getParentRoute: () => root,
  path: '/billing',
  validateSearch: planLinkSearch,
  component: lazyRouteComponent(() => import('./billing/billing'), 'Billing'),
});
const billingReturn = createRoute({
  getParentRoute: () => root,
  path: '/billing/return',
  validateSearch: intentSearch,
  component: lazyRouteComponent(() => import('./billing/billing-return'), 'BillingReturn'),
});
const products = createRoute({
  getParentRoute: () => root,
  path: '/products',
  component: lazyRouteComponent(() => import('./products/catalog'), 'ProductCatalog'),
});
const buttons = createRoute({
  getParentRoute: () => root,
  path: '/buttons',
  component: lazyRouteComponent(() => import('./settings/buttons-page'), 'Buttons'),
});
const account = createRoute({
  getParentRoute: () => root,
  path: '/account',
  component: lazyRouteComponent(() => import('./settings/settings'), 'Account'),
});

/** Addresses of the screens the three screens replace (spec v3, section 4) keep working. */
const MOVED = [
  { from: '/buttons/$buttonId', to: '/buttons' },
  // Settings became two screens: the buttons, and the account with what keeps it working.
  { from: '/settings', to: '/account' },
  { from: '/presets', to: '/products' },
  { from: '/import', to: '/products' },
  // A product's own page went with the app's own bindings (VZ-2300): the list shows and changes its link.
  { from: '/products/$productId', to: '/products' },
  { from: '/vizbl', to: '/' },
  { from: '/connections', to: '/' },
  { from: '/connections/$connectionId', to: '/' },
  { from: '/placement', to: '/' },
] as const;
const moved = MOVED.map(({ from, to }) =>
  createRoute({
    getParentRoute: () => root,
    path: from,
    beforeLoad: () => {
      throw redirect({ to, replace: true });
    },
  }),
);
const plan = createRoute({
  getParentRoute: () => root,
  path: '/plan',
  beforeLoad: () => {
    throw redirect({ to: '/billing', replace: true });
  },
});
const routeTree = root.addChildren([home, products, buttons, billing, billingReturn, account, plan, ...moved]);

export function makeRouter({ history, basepath }: Pick<Parameters<typeof createRouter>[0], 'history' | 'basepath'> = {}) {
  return createRouter({ routeTree, history, basepath, defaultPreload: 'intent' });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
