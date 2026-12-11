/**
 * The app's screens as its navigation lists them: their addresses, their names and whether only the exact
 * address marks them current. The router draws the navigation from them, and the assistant's answers may
 * link to them and to nothing else.
 */
export const SECTIONS = [
  { to: '/', label: 'nav.home', exact: true },
  { to: '/products', label: 'nav.products', exact: false },
  { to: '/buttons', label: 'nav.buttons', exact: false },
  { to: '/billing', label: 'nav.billing', exact: false },
  { to: '/account', label: 'nav.account', exact: false },
] as const;
