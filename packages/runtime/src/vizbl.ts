/**
 * Vizbl buttons on a product page (VZ-2297), built from a `vizbl` action and the current variant.
 *
 * Every widget is the `<vizbl-button>` tag of the Vizbl loader (front/space packages/loader,
 * VZ-2238): the tag asks the Vizbl backend whether the store product is linked and draws the
 * widget's own trigger. `product-id` is always the product; `product-variant-id` narrows it to the
 * variant the shopper chose (contract VZ-2296).
 */
import { resolve, type Scope } from '@vizbl/template';
import type { VizblAction, VizblCoreMode, VizblWidget } from './model';

export const VIZBL_CDN = 'https://cdn.vizbl.com';
export const VIZBL_BUTTON_TAG = 'vizbl-button';
/** Where the loader's tag reports what the backend answered; anything but "ready" is a hidden button. */
export const VIZBL_STATE_ATTR = 'data-state';
export const VIZBL_STATE_READY = 'ready';

/**
 * The loader's name of each widget's product, as the Vizbl cabinets and keys name them. The 3D
 * viewer is Core AR opened as a viewer: Vizbl links and bills it as that product.
 */
const LOADER_PRODUCT: Record<VizblWidget, string> = {
  'core-ar': 'core-ar',
  'model-viewer': 'core-ar',
  rugs: 'rugs',
  flooring: 'flooring',
  wallart: 'wallart',
  'try-on': 'ai-try-on',
};
const VIEWER_MODE: VizblCoreMode = 'ar-viewer';

/**
 * A Vizbl button a store put on its page before this app: the Core AR tag, or the trigger of a
 * room viewer, a 3D viewer or a try-on. Where one is there, the page already has its button.
 */
const EARLIER_BUTTON = 'vizbl-core,[data-neurodyn-room-viewer-dialog],[data-neurodyn-model-viewer-dialog],[data-neurodyn-ai-try-on-dialog]';

/**
 * Whether the page carries a Vizbl button that is not this app's: one outside every `<vizbl-button>`
 * (the loader draws the same triggers inside its own tag). The app then adds none of its own: the
 * shopper would see two buttons for one product.
 */
export function hasEarlierButton(doc: ParentNode): boolean {
  return Array.from(doc.querySelectorAll(EARLIER_BUTTON)).some((el) => !el.closest(VIZBL_BUTTON_TAG));
}

const base = (cdn: string) => cdn.replace(/\/$/, '');

/**
 * The loader's script. A shop on test keys works against the dev API, where the loader's newest
 * build belongs: the same split the loader itself makes when it picks the API by the key.
 */
export function loaderScript(keys: string[], cdn = VIZBL_CDN): string {
  const tag = keys.some((key) => key.startsWith('pk_test_')) ? '@canary' : '';
  return `${base(cdn)}/@vizbl/loader${tag}/dist/vizbl.js`;
}

export interface VizblTrigger {
  attrs: Record<string, string>;
  text: string;
}

/** The attribute of the shopper's variant: set while one is chosen, removed when none is. */
export const VIZBL_VARIANT_ATTR = 'product-variant-id';

/** The tag's attributes for the current variant, or null when the button cannot work: no public key or no product. */
export function vizblTrigger(a: VizblAction, s: Scope, label: string): VizblTrigger | null {
  if (!a.key) return null;
  const get = (p: string) => resolve(p, s).trim();
  const product = get('product.id');
  if (!product) return null;
  // `unstyled`: the merchant's look is drawn by our stylesheet, the same for every widget.
  const attrs: Record<string, string> = { product: LOADER_PRODUCT[a.widget], 'product-id': product, unstyled: '' };
  // A variant without option values is the product itself (BigCommerce's base variant, a WooCommerce
  // simple product): Vizbl knows it as the product alone, so no variant is named.
  const variant: { option?: Record<string, string> } | undefined = s.variant;
  const chosen = variant?.option && Object.keys(variant.option).length > 0 ? get('variant.id') : '';
  if (chosen) attrs[VIZBL_VARIANT_ATTR] = chosen;
  const mode = a.widget === 'model-viewer' ? VIEWER_MODE : a.widget === 'core-ar' ? a.mode : undefined;
  if (mode) attrs.mode = mode;
  return { attrs, text: label };
}
