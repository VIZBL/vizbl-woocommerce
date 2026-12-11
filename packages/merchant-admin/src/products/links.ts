import type { StoreProduct } from '@vizbl/admin-api/generated/types/StoreProduct';
import type { StoreProductLink } from '@vizbl/admin-api/generated/types/StoreProductLink';
import type { VizblWidget } from '../buttons';

/**
 * A product's links to Vizbl (VZ-2300): Vizbl keeps them and decides whether the storefront shows
 * the button; the list shows what it says and passes the merchant's changes on.
 */
export type LinkKind = StoreProductLink['kind'];
/** A product as one state: that of its link the merchant has most to do about, or `unlinked` without one. */
export type ProductState = StoreProductLink['status'] | 'unlinked';

/** The list's filters: every product, or the products with a link in one state. */
export const linkFilters = ['all', 'linked', 'needs_review', 'unlinked', 'disabled'] as const;
export type LinkFilter = (typeof linkFilters)[number];

/** The kinds linked by choosing a 3D object; wall art and try-on are linked from the product's own picture. */
export const objectLinkKinds = ['core-ar', 'rugs', 'flooring'] as const satisfies readonly LinkKind[];
export type ObjectLinkKind = (typeof objectLinkKinds)[number];

/** What a kind is called on the screens: the name of the widget that opens it. */
export const WIDGET_OF_KIND = {
  'core-ar': 'core-ar',
  rugs: 'rugs',
  flooring: 'flooring',
  wallart: 'wallart',
  'ai-try-on': 'try-on',
} as const satisfies Record<LinkKind, VizblWidget>;

/** First what waits for the merchant, then what Vizbl is still making, then what works, then what is off. */
const STATE_ORDER = ['needs_review', 'preparing', 'linked', 'disabled'] as const satisfies readonly StoreProductLink['status'][];

export function productState(product: Pick<StoreProduct, 'links'>): ProductState {
  return STATE_ORDER.find((status) => product.links.some((link) => link.status === status)) ?? 'unlinked';
}

/** Whether the product's button is switched on; null without a link: there is nothing to switch. */
export function buttonOn(product: Pick<StoreProduct, 'links'>): boolean | null {
  return product.links.length ? product.links.some((link) => link.status !== 'disabled') : null;
}

/** A product with no link, or with one Vizbl was unsure about, is the merchant's to link by hand. */
export const canLinkByHand = (product: Pick<StoreProduct, 'links' | 'product_id'>): boolean =>
  product.product_id !== null && (product.links.length === 0 || product.links.some((link) => link.status === 'needs_review'));

/** Vizbl lists a product's variants as rows of their own, titled "<product> — <variant>". */
const VARIANT_SEPARATOR = ' — ';

/** One variant of a product in the list. */
export interface ProductVariant {
  row: StoreProduct;
  /** Named apart from the product: "5×8", not "Kashan — 5×8". */
  name: string | null;
  /** Its button opens the product's own object: the variant has no working link of its own, the product has. */
  inherits: boolean;
  /** What the storefront does for it: its own link, or the product's where it inherits. */
  state: ProductState;
}

/** A product of the list: one row of Vizbl's, or the rows of its variants under the product's own name. */
export interface ProductGroup {
  /** Stable across pages and refetches: the platform's product id, or the row's own id without one. */
  key: string;
  product_id: string | null;
  title: string | null;
  image: string | null;
  /** Every link of the product: its own and those of all its variants. */
  links: StoreProductLink[];
  /** The links of the product itself, which open for the variants without a working link of their own. */
  ownLinks: StoreProductLink[];
  /** The product as one state: that of the variant the merchant has most to do about. */
  state: ProductState;
  /** Empty for a product listed as one row. */
  variants: ProductVariant[];
  /** The one row of a product without variants in the list. */
  only: StoreProduct | null;
}

const ATTENTION_ORDER = [...STATE_ORDER, 'unlinked'] as const satisfies readonly ProductState[];

const isWorking = (row: Pick<StoreProduct, 'links'>) => row.links.some((link) => link.status === 'linked');

/** What the titles of a product's variants share before the separator: the product's own name. */
function sharedTitle(rows: StoreProduct[]): string | null {
  const [first, ...rest] = rows.map((row) => row.title ?? '');
  if (!first) return null;
  let end = first.lastIndexOf(VARIANT_SEPARATOR);
  while (end > 0 && !rest.every((title) => title.startsWith(first.slice(0, end + VARIANT_SEPARATOR.length)))) {
    end = first.lastIndexOf(VARIANT_SEPARATOR, end - 1);
  }
  return end > 0 ? first.slice(0, end) : null;
}

/**
 * The page's rows as products, in the order their first row came. A row that names no variant is
 * the product itself: its link is the product's own, which the storefront opens for every variant
 * without a working link of its own. The server pages by row, so a product whose variants cross a
 * page boundary shows on both pages with the variants of each.
 */
export function groupByProduct(rows: StoreProduct[]): ProductGroup[] {
  const byProduct = new Map<string, StoreProduct[]>();
  for (const row of rows) {
    const key = row.product_id ?? row.id;
    byProduct.set(key, [...(byProduct.get(key) ?? []), row]);
  }
  return [...byProduct].map(([key, group]) => {
    const [first] = group;
    if (!first) throw new Error('a product group has no rows');
    const base = { key, product_id: first.product_id, image: first.image, links: group.flatMap((row) => row.links) };
    if (group.length === 1) return { ...base, ownLinks: first.links, title: first.title, state: productState(first), variants: [], only: first };
    const own = group.find((row) => row.variant_id === null);
    const variantRows = group.filter((row) => row !== own);
    const title = own?.title ?? sharedTitle(variantRows);
    const prefix = title ? `${title}${VARIANT_SEPARATOR}` : null;
    const ownWorks = own !== undefined && isWorking(own);
    const variants = variantRows.map((row): ProductVariant => {
      const inherits = ownWorks && !isWorking(row);
      return {
        row,
        name: prefix && row.title?.startsWith(prefix) ? row.title.slice(prefix.length) : (row.sku ?? row.title),
        inherits,
        state: inherits ? 'linked' : productState(row),
      };
    });
    const state = ATTENTION_ORDER.find((candidate) => variants.some((variant) => variant.state === candidate)) ?? 'unlinked';
    return { ...base, ownLinks: own?.links ?? [], image: own?.image ?? first.image, title: title ?? first.title, state, variants, only: null };
  });
}

/**
 * A product shown with its variants is linked as a whole while some variant still shows no button:
 * the product's own link then opens for each of them at once.
 */
export const canLinkWholeProduct = (group: ProductGroup): boolean =>
  group.product_id !== null && group.variants.some((variant) => variant.state === 'unlinked' || variant.state === 'needs_review');

const isObjectKind = (kind: LinkKind): kind is ObjectLinkKind => objectLinkKinds.some((known) => known === kind);

interface LinkTarget {
  productId: string;
  variantId: string | null;
  /** Whether the link is of a product shown with its variants, opening for all of them, or of one row. */
  scope: 'product' | 'variant';
}
/** What the row's link action does: links by hand where nothing shows a button yet, or changes the object that does. */
export type LinkOffer = (LinkTarget & { change: false }) | (LinkTarget & { change: true; kind: ObjectLinkKind | null });

/**
 * Changing an object replaces the link of its kind: the kind is the one the links already have, or
 * the merchant's to choose (null) where they have several. Links made from the product's own
 * picture (wall art, try-on) have no object to change.
 */
function changeOffer({ links, ...target }: LinkTarget & { links: StoreProductLink[] }): LinkOffer | null {
  const kinds = [...new Set(links.map((link) => link.kind).filter(isObjectKind))];
  const [kind] = kinds;
  return kind ? { ...target, change: true, kind: kinds.length === 1 ? kind : null } : null;
}

/** One row of the list: a product without variants, or one variant. */
export function rowOffer({ row, inherits = false }: { row: StoreProduct; inherits?: boolean }): LinkOffer | null {
  if (!row.product_id) return null;
  const target = { productId: row.product_id, variantId: row.variant_id, scope: 'variant' } as const;
  // A variant may always get an object of its own, also where the product's opens for it.
  if (inherits || canLinkByHand(row)) return { ...target, change: false };
  return changeOffer({ ...target, links: row.links });
}

/** A product shown with its variants: its own link, made while some variant shows no button, changed once it has one. */
export function wholeProductOffer(group: ProductGroup): LinkOffer | null {
  if (!group.product_id) return null;
  const target = { productId: group.product_id, variantId: null, scope: 'product' } as const;
  if (canLinkWholeProduct(group)) return { ...target, change: false };
  return changeOffer({ ...target, links: group.ownLinks });
}
