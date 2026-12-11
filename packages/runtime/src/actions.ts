import { CONSENT_HOOK } from '@vizbl/app-id';
import type { PageAction, WidgetAction } from './model';

/** Same-origin relative paths ("/pages/x") or https URLs. Everything else is refused. */
/** https, a store path, and for links also mailto:/tel: (spec 3). Anything else (javascript:, data:, http:) is dropped. */
export function safeHref(raw: string, contact = false): string | null {
  const v = raw.trim();
  if (/^\/(?!\/)/.test(v)) return location.origin + v;
  if (contact && /^(mailto|tel):[^\s]/i.test(v)) return v;
  return /^https:\/\/[^\s/]/i.test(v) ? v : null;
}

/* ---------------- lightbox (action: page) ---------------- */

const LIGHTBOX_CSS = `
.o{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px}
.w{background:#fff;color:#111;border-radius:12px;width:min(900px,100%);height:min(680px,100%);display:flex;flex-direction:column;overflow:hidden;font:15px/1.5 system-ui,sans-serif}
.w.medium{width:min(640px,100%);height:min(520px,100%)}.w.fullscreen{width:100%;height:100%;border-radius:0}
.h{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid #eee;font-weight:600}
.x{border:0;background:none;font-size:22px;line-height:1;cursor:pointer;padding:4px 8px;border-radius:6px;color:inherit}
.x:focus-visible{outline:2px solid #2563eb}
.b{flex:1;overflow:auto;padding:16px 20px}.b.f{padding:0}iframe{border:0;width:100%;height:100%}`;

/** Drop active content and make relative links/images resolve against the fetched page. */
function stripActive(root: ParentNode, base: string) {
  for (const n of Array.from(root.querySelectorAll('script,style,link,iframe,object,embed,form'))) n.remove();
  for (const el of Array.from(root.querySelectorAll('*'))) {
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name) || (/^(href|src|action)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
      else if (/^(href|src)$/i.test(a.name)) {
        try {
          el.setAttribute(a.name, new URL(a.value, base).href);
        } catch {
          el.removeAttribute(a.name);
        }
      }
    }
  }
}

export function openPage(a: PageAction, url: string, title: string, trigger: HTMLElement, closeLabel: string) {
  const sameOrigin = new URL(url).origin === location.origin;
  if (a.open === 'tab') {
    window.open(url, '_blank', 'noopener');
    return;
  }
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${LIGHTBOX_CSS}</style><div class="o"><div class="w ${a.size || 'large'}" role="dialog" aria-modal="true"><div class="h"><span></span><button class="x" type="button"></button></div><div class="b"></div></div></div>`;
  const overlay = root.querySelector('.o') as HTMLElement;
  const dialog = root.querySelector('.w') as HTMLElement;
  const close = root.querySelector('.x') as HTMLButtonElement;
  const body = root.querySelector('.b') as HTMLElement;
  (root.querySelector('.h span') as HTMLElement).textContent = title;
  dialog.setAttribute('aria-label', title);
  close.setAttribute('aria-label', closeLabel);
  close.textContent = '×';

  const done = () => {
    removeEventListener('keydown', onKey, true);
    host.remove();
    document.documentElement.style.overflow = prevOverflow;
    trigger.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      done();
    } else if (e.key === 'Tab') {
      // Keep focus inside the dialog.
      const focusable = Array.from(root.querySelectorAll<HTMLElement>('button,a[href],iframe,[tabindex]:not([tabindex="-1"])'));
      const first = focusable[0],
        last = focusable[focusable.length - 1];
      const active = root.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !active)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  };
  overlay.addEventListener('click', (e) => e.target === overlay && done());
  close.addEventListener('click', done);
  addEventListener('keydown', onKey, true);
  const prevOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = 'hidden';
  document.body.appendChild(host);
  close.focus();

  if (sameOrigin) {
    // Store pages: fetch and show the page's main content without an iframe.
    body.textContent = '…';
    fetch(url, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.text() : Promise.reject(r.status)))
      .then((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const main = doc.querySelector('main, [role="main"], #MainContent, article') || doc.body;
        stripActive(main, url);
        body.textContent = '';
        body.append(...Array.from(main.childNodes).map((n) => document.importNode(n, true)));
      })
      .catch(() => {
        done();
        window.open(url, '_blank', 'noopener');
      });
  } else {
    body.classList.add('f');
    const frame = document.createElement('iframe');
    frame.src = url;
    frame.title = title;
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups');
    frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    body.appendChild(frame);
  }
}

/* ---------------- file / link ---------------- */

export function download(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  if (filename) a.download = filename;
  a.rel = 'noopener';
  if (new URL(url).origin !== location.origin) a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/* ---------------- widget ---------------- */

const scripts = new Map<string, Promise<void>>();

/** `attrs` go on the script tag: a script may read its own settings from there. */
export function loadScript(src: string, attrs: Record<string, string> = {}): Promise<void> {
  let p = scripts.get(src);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      for (const [name, value] of Object.entries(attrs)) s.setAttribute(name, value);
      s.onload = () => resolve();
      s.onerror = () => {
        scripts.delete(src);
        reject(new Error(`failed to load ${src}`));
      };
      document.head.appendChild(s);
    });
    scripts.set(src, p);
  }
  return p;
}

export function isLoaded(src: string): boolean {
  return scripts.has(src);
}

type Consent = WidgetAction['consent'];

/**
 * Cookie consent before a third-party script loads. A store may install its own
 * check as window[CONSENT_HOOK](category); otherwise Shopify's Customer
 * Privacy API is used when present. With no consent API, loading is allowed.
 */
export function consentAllowed(category: Consent): boolean {
  if (!category || category === 'essential') return true;
  const w: Window &
    Partial<Record<typeof CONSENT_HOOK, (c: string) => boolean>> & {
      Shopify?: { customerPrivacy?: { preferencesProcessingAllowed?: () => boolean; marketingAllowed?: () => boolean } };
    } = window;
  const storeCheck = w[CONSENT_HOOK];
  if (typeof storeCheck === 'function') return !!storeCheck(category);
  const cp = w.Shopify?.customerPrivacy;
  if (cp) {
    const fn = category === 'marketing' ? cp.marketingAllowed : cp.preferencesProcessingAllowed;
    if (typeof fn === 'function') return !!fn();
  }
  return true;
}

/** After a script loaded on the first click, open the widget the way the preset says. */
export function openWidget(a: WidgetAction, el: HTMLElement) {
  if (a.open === 'call' && a.open_fn) {
    const fn = a.open_fn.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], window);
    if (typeof fn === 'function') (fn as (e: HTMLElement) => void)(el);
    return;
  }
  if (a.open === 'event' && a.open_event) {
    addEventListener(a.open_event, () => el.click(), { once: true });
    return;
  }
  el.click();
}
