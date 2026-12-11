/** Names platforms, services, the process and the admin see. */
import { APP_ID } from './id.ts';

/* ---------- platforms and services ---------- */

/** The built storefront script: CDN path, theme extension asset, demo page. */
export const RUNTIME_FILE = `${APP_ID}.js` as const;

/** Shopify app-owned metafields (shop config and product data). */
export const METAFIELD_NAMESPACE = `$app:${APP_ID}` as const;

/** Outbound events to connected services: the signature and the event type. */
export const WEBHOOK_HEADER = {
  signature: `x-${APP_ID}-signature`,
  event: `x-${APP_ID}-event`,
} as const;

/** BigCommerce webhooks carry the store's secret token in this header. */
export const BIGCOMMERCE_WEBHOOK_TOKEN_HEADER = `x-${APP_ID}-webhook-token` as const;

/** Domain separation for the BigCommerce admin session key (derived from the client secret). */
export const BIGCOMMERCE_SESSION_KEY_LABEL = `${APP_ID}-admin-session` as const;

/** The preset format services publish and Cloud validates. */
export const PRESET_FORMAT = `${APP_ID}/1.0` as const;

/* ---------- process and admin ---------- */

/** Every environment variable that belongs to the app starts with this. */
export const ENV_PREFIX = `${APP_ID.toUpperCase()}_`;

/** Prefix of the admin's localStorage and sessionStorage keys. */
export const STORAGE_PREFIX = `${APP_ID}.` as const;
