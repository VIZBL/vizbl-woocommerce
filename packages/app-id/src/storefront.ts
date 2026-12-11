/** Names the storefront sees. The runtime bundles this file, so it holds nothing else. */
import { APP_ID } from './id.ts';

/* ---------- storefront contract (packages/runtime, theme extension, WooCommerce plugin) ---------- */

/** `<script type="application/json" id="…">` that carries the page model. */
export const MODEL_ELEMENT_ID = `${APP_ID}-model` as const;

/** Events the runtime dispatches on window, and the one a theme can send. */
export const STOREFRONT_EVENT = {
  render: `${APP_ID}:render`,
  click: `${APP_ID}:click`,
  variantChange: `${APP_ID}:variant-change`,
  vizblError: `${APP_ID}:vizbl-error`,
  setVariant: `${APP_ID}:set-variant`,
} as const;

/** `?…=1` in the page URL turns on the runtime's console log. */
export const DEBUG_PARAM = `${APP_ID}_debug` as const;

/**
 * On window: the copies of the runtime that have started, by the script's `src`, so a second copy of
 * the same script does nothing. Two apps on one storefront (the dev and the live app, VZ-2778) load
 * two different scripts, and each starts.
 */
export const MOUNTED_FLAG = `__${APP_ID}` as const;

/** A store's own cookie-consent check: `window[CONSENT_HOOK](category)`. */
export const CONSENT_HOOK = `${APP_ID}Consent` as const;

/** Prefix of the runtime's class names and CSS custom properties (`--…-radius`, …). */
export const DOM_PREFIX = APP_ID;

/** Data attributes: a rendered button, the theme block, and a theme's own "insert after" hook. */
export const DATA_ATTR = {
  button: `data-${APP_ID}-button`,
  block: `data-${APP_ID}-block`,
  after: `data-${APP_ID}-after`,
  /** On the page model and the theme block: the `src` of the script they belong to (VZ-2778). */
  src: `data-${APP_ID}-src`,
} as const;
