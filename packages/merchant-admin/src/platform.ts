import { ApiError, type Credential } from '@vizbl/admin-api/client';
import { z } from 'zod';

export interface ShopBridge {
  idToken: () => Promise<string>;
  saveBar?: { show(id: string): Promise<void>; hide(id: string): Promise<void> };
}

export function shopBridge(): ShopBridge | undefined {
  const bridge = (window as Window & { shopify?: Partial<ShopBridge> }).shopify;
  return typeof bridge?.idToken === 'function'
    ? { idToken: () => bridge.idToken?.() ?? Promise.reject(new ApiError(401, null)), saveBar: bridge.saveBar }
    : undefined;
}

/** Inside WordPress the plugin serves the API under its REST base and signs requests with the REST nonce. */
export interface WordPressSite {
  restBase: string;
  nonce: string;
}

const META = { restBase: 'merchant-rest-base', nonce: 'merchant-rest-nonce' } as const;
const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content;

/** The WordPress site the plugin's page describes in its head, when the admin runs inside one. */
export function wordPressSite(): WordPressSite | undefined {
  const restBase = meta(META.restBase)?.replace(/\/$/, '');
  const nonce = meta(META.nonce);
  return restBase && nonce ? { restBase, nonce } : undefined;
}

/** The API's merchant routes start here; the plugin's REST base stands in for it. */
const INTERNAL_ROUTES = '/internal';
const NONCE_HEADER = 'x-wp-nonce';

/** Where an API path is served: under the plugin's REST base in WordPress, as it is elsewhere. */
export function apiAddress(wordpress?: WordPressSite) {
  return (path: string) => (wordpress && path.startsWith(INTERNAL_ROUTES) ? `${wordpress.restBase}${path.slice(INTERNAL_ROUTES.length)}` : path);
}

const sessionSchema = z.object({ token: z.string().min(1) });
const SESSION_KEY = 'merchant-products-session';

export function merchantTabStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'SecurityError') return;
    throw error;
  }
}

/** App Bridge mints per request. BigCommerce exchanges its embedded bootstrap once per page. WordPress signs with its nonce. */
export function authorization({
  shopify,
  wordpress,
  bootstrap,
  request = fetch,
  storage,
}: {
  shopify?: ShopBridge;
  wordpress?: WordPressSite;
  bootstrap?: string;
  request?: typeof fetch;
  storage?: Storage;
}): () => Promise<Credential | null> {
  if (shopify) return () => shopify.idToken();
  if (wordpress) return async () => ({ header: NONCE_HEADER, value: wordpress.nonce });
  if (!bootstrap) return async () => storage?.getItem(SESSION_KEY) ?? null;
  storage?.removeItem(SESSION_KEY);
  let session: Promise<string> | undefined;
  return () => {
    session ??= request('/bigcommerce/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bootstrap }),
    })
      .then(async (response) => {
        if (!response.ok) throw new ApiError(response.status, null, response.headers);
        const token = sessionSchema.parse(await response.json()).token;
        try {
          storage?.setItem(SESSION_KEY, token);
        } catch (error) {
          if (!(error instanceof DOMException) || error.name !== 'QuotaExceededError') throw error;
        }
        return token;
      })
      .catch((error: unknown) => {
        session = undefined;
        throw error;
      });
    return session;
  };
}
