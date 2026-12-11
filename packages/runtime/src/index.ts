/**
 * The storefront runtime (RUNTIME_FILE). One script for Shopify, BigCommerce and
 * WooCommerce. Before a click it adds only button markup; third-party widget
 * scripts load on demand. No dependencies, ES2018, budget 10 KB gzip.
 */
import { APP_ID, DATA_ATTR, DEBUG_PARAM, MODEL_ELEMENT_ID, MOUNTED_FLAG, DOM_PREFIX as P, STOREFRONT_EVENT } from '@vizbl/app-id';
import { hasRequired, interpolate, renderDom, type Scope } from '@vizbl/template';
import { consentAllowed, download, loadScript, openPage, openWidget, safeHref } from './actions';
import { CUBE_ICON, PRIMARY_FILL, PRIMARY_TEXT } from './look';
import type { ButtonCustomStyle, ButtonModel, PageModel, VizblAction, WidgetAction } from './model';
import { watchVariant } from './variant';
import { hasEarlierButton, loaderScript, VIZBL_BUTTON_TAG, VIZBL_STATE_ATTR, VIZBL_STATE_READY, VIZBL_VARIANT_ATTR, vizblTrigger } from './vizbl';

const W: Window & Partial<Record<typeof MOUNTED_FLAG, Record<string, boolean> | boolean>> = window;
const script = document.currentScript as HTMLScriptElement | null;
/** This copy of the script, as the theme printed its `src`; empty where the page loads one copy only. */
const INSTANCE = script?.getAttribute('src') || '';

/**
 * The element of this script among those of several apps on one page (VZ-2778): the one that names
 * this script's `src`, else one that names no script (a page with one app), else the first.
 */
function own(selector: string): Element | null {
  const all = Array.from(document.querySelectorAll(selector));
  const named = (el: Element) => el.getAttribute(DATA_ATTR.src);
  return (INSTANCE && all.find((el) => named(el) === INSTANCE)) || all.find((el) => !named(el)) || all[0] || null;
}
const debug = new RegExp(`[?&]${DEBUG_PARAM}=1`).test(location.search);
/** With the debug flag, a mark in the Performance panel; `detail` carries what went wrong. */
const trace = (event: string, detail?: unknown) => debug && performance.mark?.(`${APP_ID}: ${event}`, { detail });
const emit = (event: string, detail: unknown) => dispatchEvent(new CustomEvent(event, { detail }));

/** Count a click: one beacon with shop and button ids only. */
function count(m: PageModel, buttonId: string) {
  if (!m.beacon || !m.shop.id || !navigator.sendBeacon) return;
  try {
    navigator.sendBeacon(m.beacon, JSON.stringify({ s: m.shop.id, b: buttonId }));
  } catch {
    /* never break the page */
  }
}

const ATC: Record<PageModel['platform'], string> = {
  shopify: 'form[action*="/cart/add"] [name="add"], form[action*="/cart/add"] [type="submit"]',
  bigcommerce: '#form-action-addToCart, form[data-cart-item-add] [type="submit"]',
  woocommerce: 'form.cart .single_add_to_cart_button',
  generic: `[${DATA_ATTR.after}]`,
};

const BUTTON_CSS = `:host{display:block;margin:0 0 10px}
button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:var(--${P}-padding,10px 18px);border-radius:var(--${P}-radius,999px);font:inherit;font-size:var(--${P}-font-size,inherit);font-weight:600;cursor:pointer;text-align:center;border:1px solid currentColor;color:var(--${P}-color,inherit);background:var(--${P}-bg,transparent)}
button.full{display:flex;width:100%}
button.primary{background:var(--${P}-primary-bg,${PRIMARY_FILL});color:var(--${P}-primary-color,${PRIMARY_TEXT});border-color:transparent}
button.link{border:0;min-height:0;padding:0;text-decoration:underline;font-weight:500}
button:focus-visible{outline:2px solid #2563eb;outline-offset:2px}`;

/** Each preset corner shape as a radius in pixels; "custom" carries its own. */
const CORNERS: Record<Exclude<ButtonCustomStyle['corners'], 'custom'>, number> = { square: 0, rounded: 8, pill: 999 };
const SVG = 'http://www.w3.org/2000/svg';

/** The icon before a Vizbl button's text, or nothing: decorative, the text names the button. */
function icon(b: ButtonModel): Element[] {
  const i = b.icon;
  // Only a PNG data URL: a model that names any other source shows no icon.
  if (i?.kind === 'image' && i.src.startsWith('data:image/png')) {
    const img = document.createElement('img');
    img.src = i.src;
    img.alt = '';
    img.className = `${P}-i`;
    return [img];
  }
  if (i?.kind !== '3d') return [];
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `${P}-i`);
  svg.appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', CUBE_ICON);
  return [svg];
}

/** The style a look draws with: the custom look is the filled one in colors of its own. */
const lookClass = (b: ButtonModel) => (b.look === 'custom' ? 'primary' : b.look || 'secondary');

/**
 * A custom look's colors and corners, set as the variables the filled style reads, on this button
 * alone: the theme's own variables for every other button stay as they are. Without them, the
 * button keeps the filled style's defaults.
 */
function paint(el: HTMLElement, b: ButtonModel) {
  const c = b.look === 'custom' ? b.custom : undefined;
  if (!c) return;
  const set = (name: string, value: string) => el.style.setProperty(`--${P}-${name}`, value);
  set('primary-bg', c.background);
  set('primary-color', c.text);
  const radius = c.corners === 'custom' ? c.radius : CORNERS[c.corners];
  if (typeof radius === 'number') set('radius', `${radius}px`);
  if (c.font_size) set('font-size', `${c.font_size}px`);
  if (c.padding) set('padding', `${c.padding.y}px ${c.padding.x}px`);
}

/**
 * The element drawn as the button: the wrapper's own child, or what the Vizbl tag puts inside
 * itself (a button, or the Core AR element). The tag is told to leave its own styling out.
 * Core AR draws its trigger in light DOM, as a child marked part="trigger": the stylesheet
 * strips it, so the Core AR element around it is the button the shopper sees, and stretches the
 * trigger's click area over that whole element.
 */
const box = (look = '') => `.${P}-w${look}>:first-child:not(${VIZBL_BUTTON_TAG}),.${P}-w${look}>${VIZBL_BUTTON_TAG}>*`;

/**
 * The merchant's own CSS for one button: declarations, and rules nested in them (`&:hover{…}`),
 * applied to the element drawn as the button. Cloud refuses url(), @import and "<"; a model that
 * carries "<" anyway gets no CSS.
 */
const ownCss = (b: ButtonModel, selector: string) => (b.css && b.css.indexOf('<') < 0 ? `${selector}{${b.css}}` : '');
/** A button id that can stand inside an attribute selector as it is. */
const PLAIN_ID = /^[\w-]+$/;

const CORE_AR_TRIGGER = `.${P}-w vizbl-core>[part=trigger]`;
/**
 * The floating button's distance from the corner of the screen. On a phone (up to 767 px) it is only as wide as its
 * label, not 280 px, so it leaves the theme's own controls free (VZ-2300).
 */
const FLOAT_GAP = 16;
const NOT_READY = `${VIZBL_BUTTON_TAG}:not([${VIZBL_STATE_ATTR}=${VIZBL_STATE_READY}])`;

const WIDGET_CSS = `.${P}-w{display:block;margin:0 0 10px}
.${P}-after{margin-top:10px}
.${P}-w>${VIZBL_BUTTON_TAG}{display:block}
.${P}-w>${NOT_READY},.${P}-w:has(>${NOT_READY}){display:none}
${box()}{box-sizing:border-box;display:flex;width:100%;align-items:center;justify-content:center;min-height:44px;padding:var(--${P}-padding,10px 18px);border-radius:var(--${P}-radius,999px);border:1px solid currentColor;background:var(--${P}-bg,transparent);color:inherit;font:inherit;font-size:var(--${P}-font-size,inherit);font-weight:600;cursor:pointer}
.${P}-i{width:1.15em;height:1.15em;vertical-align:-.2em;margin-inline-end:.5em;fill:none;stroke:currentColor;stroke-width:2}
${box('.auto')}{display:inline-flex;width:auto}
${box('.primary')}{background:var(--${P}-primary-bg,${PRIMARY_FILL});color:var(--${P}-primary-color,${PRIMARY_TEXT});border-color:transparent}
${box('.link')}{border:0;min-height:0;padding:0;text-decoration:underline;font-weight:500}
.${P}-w>button{font:inherit;text-align:center}
.${P}-t,${CORE_AR_TRIGGER}{all:unset;display:block;width:100%;cursor:pointer;text-align:center}
.${P}-w vizbl-core{position:relative}
${CORE_AR_TRIGGER}:after{content:"";position:absolute;inset:0}
.${P}-n{display:block;margin-top:6px;font-size:13px;opacity:.8}
.${P}-float{position:fixed;right:${FLOAT_GAP}px;bottom:${FLOAT_GAP}px;z-index:2147482000;max-width:calc(100vw - ${2 * FLOAT_GAP}px);width:280px}
@media (max-width:767px){.${P}-float{width:auto}}`;

function readModel(): Promise<PageModel | null> {
  const inline = own(`[id="${MODEL_ELEMENT_ID}"]`);
  let raw: Promise<unknown>;
  if (inline) {
    try {
      raw = Promise.resolve(JSON.parse(inline.textContent || ''));
    } catch {
      return Promise.resolve(null);
    }
  } else {
    let url = script?.getAttribute('data-model-url');
    if (!url) return Promise.resolve(null);
    if (url.indexOf('{product}') >= 0) {
      const pid = document.querySelector<HTMLInputElement>('input[name="product_id"]');
      const byPath = script?.getAttribute('data-model-path-url');
      if (pid?.value) url = url.replace('{product}', encodeURIComponent(pid.value));
      // Catalyst and custom storefronts: no product form input, look the product up by URL path.
      else if (byPath) url = byPath.replace('{path}', encodeURIComponent(location.pathname));
      else return Promise.resolve(null); // not a product page
    }
    raw = fetch(url, { credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return raw.then((m) => {
    const ok =
      m && typeof m === 'object' && (m as PageModel).v === 1 && Array.isArray((m as PageModel).buttons) && Array.isArray((m as PageModel).product?.variants);
    if (!ok) trace('no usable model');
    return ok ? (m as PageModel) : null;
  });
}

/** Whether the browser can parse a merchant's selector; querySelector throws on one it cannot. */
function validSelector(selector: string): boolean {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    // An invalid selector (typed by hand or proposed by the assistant) must not break the page.
    return false;
  }
}

/**
 * The width limit a theme puts on its own buy buttons: the first max-width from Add to cart up to the
 * element the buttons go after (Dawn: `.product-form__buttons { max-width: 44rem }`). null when none.
 */
function themeButtonsMaxWidth(atc: Element, anchor: Element): string | null {
  for (let e: Element | null = atc; e; e = e === anchor ? null : e.parentElement) {
    const maxWidth = getComputedStyle(e).maxWidth;
    if (maxWidth && maxWidth !== 'none') return maxWidth;
  }
  return null;
}

function container(m: PageModel): HTMLElement {
  const c = document.createElement('div');
  c.className = P;
  // The theme block holds the buttons only where the merchant chose it: a position picked in the app wins over a block
  // left in the theme (VZ-2778). A model from before placements had modes keeps the block.
  const block = !m.placement || m.placement.mode === 'block' ? own(`[${DATA_ATTR.block}]`) : null;
  if (block) {
    block.appendChild(c);
    return c;
  }
  if (m.placement?.mode !== 'floating') {
    const custom = m.placement?.selector;
    const selector = custom && validSelector(custom) ? custom : ATC[m.platform];
    if (custom && selector !== custom) trace('invalid placement selector', { selector: custom });
    const atc = document.querySelector(selector);
    if (atc) {
      const anchor = atc.closest('form') || atc;
      // Under the theme's buttons, a gap of its own: a theme may end its buy buttons with no space below them (VZ-2300).
      c.classList.add(`${P}-after`);
      anchor.insertAdjacentElement('afterend', c);
      // As wide as the theme's buy buttons, not the whole form (VZ-2750: Dawn keeps them to 44rem).
      const maxWidth = themeButtonsMaxWidth(atc, anchor);
      if (maxWidth) c.style.maxWidth = maxWidth;
      return c;
    }
  }
  c.classList.add(`${P}-float`);
  document.body.appendChild(c);
  keepAboveBottomBars(c);
  return c;
}

/**
 * How far up the bars a theme fixes along the bottom of the screen reach: Storefront's handheld footer bar with cart,
 * search and account on a phone, a cookie bar. A bar is fixed to the screen, spans at least half the width and at most
 * a third of the height: a chat bubble in the corner, a full-screen layer, or a sticky block that only happens to sit at
 * the bottom of the page as it loads is not one.
 */
function bottomBarsHeight(float: HTMLElement): number {
  const w = innerWidth;
  const h = innerHeight;
  let top = h;
  for (const x of [w / 4, w / 2, (w * 3) / 4]) {
    for (const el of document.elementsFromPoint(x, h - 1)) {
      if (float.contains(el)) continue;
      const r = el.getBoundingClientRect();
      const fixed = getComputedStyle(el).position === 'fixed';
      if (fixed && r.width >= w / 2 && r.height <= h / 3 && r.bottom >= h - 1) top = Math.min(top, r.top);
    }
  }
  return h - top;
}

/**
 * How far up a chat bubble or a similar small widget fixed in the bottom-right corner reaches (Crisp, Tidio, Intercom,
 * WhatsApp): the floating button stands above it instead of covering it or hiding under it (VZ-2300). Bars across the
 * screen are counted by bottomBarsHeight; anything wider than a third of the screen is left to it.
 */
function cornerWidgetHeight(float: HTMLElement): number {
  const w = innerWidth;
  const h = innerHeight;
  let top = h;
  const probes: Array<[number, number]> = [
    [w - FLOAT_GAP - 8, h - FLOAT_GAP - 8],
    [w - FLOAT_GAP - 28, h - FLOAT_GAP - 28],
  ];
  for (const [x, y] of probes) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (float.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width > w / 3 || r.height > h / 3 || r.right < w - 3 * FLOAT_GAP) continue;
      if (getComputedStyle(el).position === 'fixed') top = Math.min(top, r.top);
    }
  }
  return top < h ? h - top : 0;
}

/**
 * The floating button stands above the theme's bottom bars and a chat bubble in its corner. A cookie banner, a sticky
 * Add to cart bar or a chat that shows up after the page loaded, or goes away, moves it again: it is placed anew on
 * resize, on scroll and when the page body gets or loses an element, at most once a frame (VZ-2300).
 */
function keepAboveBottomBars(float: HTMLElement) {
  if (!document.elementsFromPoint) return;
  let queued = 0;
  const place = () => {
    queued = 0;
    if (!float.isConnected || typeof document.elementsFromPoint !== 'function') return;
    const lift = Math.max(bottomBarsHeight(float), cornerWidgetHeight(float));
    const bottom = `${FLOAT_GAP + lift}px`;
    if (float.style.bottom !== bottom) float.style.bottom = bottom;
  };
  const schedule = () => {
    queued = queued || requestAnimationFrame(place);
  };
  place();
  addEventListener('resize', schedule);
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('load', schedule);
  if (typeof MutationObserver === 'function' && document.body) {
    new MutationObserver(schedule).observe(document.body, { childList: true });
  }
}

function boot(m: PageModel) {
  const style = document.createElement('style');
  style.textContent = WIDGET_CSS;
  document.head.appendChild(style);

  const root = container(m);
  const data = m.data || {};
  const wrappers = new Map<string, HTMLElement>();
  const ready = new Set<string>();
  let variantId: string | null = null;
  let announced: string | undefined;

  /**
   * Tell the page which buttons the shopper can see. A loader tag counts once the loader says it
   * is ready, so the event repeats when the Vizbl backend's answer shows or hides a button.
   */
  const announce = (onlyIfChanged?: boolean) => {
    const buttons = m.buttons.flatMap((b) => {
      const el = wrappers.get(b.id)?.firstElementChild;
      const hidden = !el || (el.localName === VIZBL_BUTTON_TAG && el.getAttribute(VIZBL_STATE_ATTR) !== VIZBL_STATE_READY);
      return hidden ? [] : [b.id];
    });
    const list = JSON.stringify(buttons);
    if (onlyIfChanged && list === announced) return;
    announced = list;
    emit(STOREFRONT_EVENT.render, { variant: variantId, buttons });
  };
  const stateWatch = 'MutationObserver' in window ? new MutationObserver(() => announce(true)) : null;

  const scopeFor = (b: ButtonModel): Scope => {
    const v = variantId ? m.product.variants.find((x) => x.id === variantId) : undefined;
    return {
      product: m.product,
      variant: v,
      shop: m.shop,
      label: b.label,
      data: [v && data.variants ? data.variants[v.id] : undefined, data.product, data.shop],
    };
  };

  const note = (w: HTMLElement, text: string) => {
    let n = w.querySelector<HTMLElement>(`.${P}-n`);
    if (!n) {
      n = document.createElement('span');
      n.className = `${P}-n`;
      n.setAttribute('role', 'status');
      w.appendChild(n);
    }
    n.textContent = text;
  };

  const preload = (a: WidgetAction, w: HTMLElement) => {
    const go = () =>
      consentAllowed(a.consent) &&
      loadScript(a.script).then(
        () => ready.add(a.script),
        () => {},
      );
    if (a.load === 'idle') {
      if ('requestIdleCallback' in window) requestIdleCallback(go);
      else setTimeout(go, 1500);
    } else if (a.load === 'visible' && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => {
        if (es.some((e) => e.isIntersecting)) {
          io.disconnect();
          go();
        }
      });
      io.observe(w);
    }
  };

  /** Widget buttons live in light DOM: the service's script must be able to find them. */
  const widget = (b: ButtonModel, a0: WidgetAction, s: Scope): HTMLElement | null => {
    // Defense in depth: Cloud already checked the script against the preset's domains.
    const src = safeHref(a0.script);
    if (!src) return null;
    const a = { ...a0, script: src };
    const fresh = renderDom(a.ast, s, document) as HTMLElement | null;
    if (!fresh) return null;
    let w = wrappers.get(b.id);
    const old = w && (w.firstElementChild as HTMLElement | null);
    if (w && old && old.tagName === fresh.tagName) {
      // Update in place so listeners the widget bound directly to the element survive.
      for (const at of Array.from(old.attributes)) if (!fresh.hasAttribute(at.name)) old.removeAttribute(at.name);
      for (const at of Array.from(fresh.attributes)) old.setAttribute(at.name, at.value);
      old.replaceChildren(...Array.from(fresh.childNodes));
      old.dispatchEvent(new CustomEvent(STOREFRONT_EVENT.variantChange, { bubbles: true, detail: { id: variantId } }));
      return w;
    }
    if (w) w.remove(); // template root changed shape: start over
    w = document.createElement('div');
    w.className = `${P}-w${b.width === 'auto' ? ' auto' : ''}`;
    w.setAttribute(DATA_ATTR.button, b.id);
    w.appendChild(fresh);
    const wrapper = w;
    wrapper.addEventListener(
      'click',
      (e) => {
        emit(STOREFRONT_EVENT.click, { button: b.id, variant: variantId });
        count(m, b.id);
        if (ready.has(a.script)) return; // the widget handles it from here
        e.preventDefault();
        e.stopImmediatePropagation();
        const el = wrapper.firstElementChild as HTMLElement;
        if (!consentAllowed(a.consent)) {
          note(wrapper, m.strings?.consent || 'Allow cookies to use this feature.');
          return;
        }
        if (a.open === 'event' && a.open_event) {
          // Register before loading: the script may announce readiness while it executes.
          addEventListener(a.open_event, () => el.click(), { once: true });
        }
        loadScript(a.script).then(
          () => {
            ready.add(a.script);
            if (a.open !== 'event') openWidget(a, el);
          },
          (error: unknown) => trace('widget load failed', { script: a.script, error: String(error) }),
        );
      },
      true,
    );
    preload(a, wrapper);
    return wrapper;
  };

  /** Every public key the page's loader buttons use: the loader reads them from its own script tag. */
  const loaderKeys = [...new Set(m.buttons.flatMap((b) => (b.action.type === 'vizbl' && b.action.key ? [b.action.key] : [])))];
  /** A Vizbl button the store had before this app is the product's button: the app adds none beside it (VZ-2297). */
  const earlierButton = hasEarlierButton(document);

  /**
   * Vizbl buttons (VZ-2297): the loader's `<vizbl-button>` tag, in light DOM, where its script finds
   * it. The script loads once per page, when the first button renders.
   */
  const vizbl = (b: ButtonModel, a: VizblAction, s: Scope): HTMLElement | null => {
    const t = earlierButton ? null : vizblTrigger(a, s, b.label);
    if (!t) return null;
    let w = wrappers.get(b.id);
    let el = w && (w.firstElementChild as HTMLElement | null);
    if (!w || !el) {
      const wrapper = document.createElement('div');
      w = wrapper;
      wrapper.className = `${P}-w ${lookClass(b)}${b.width === 'auto' ? ' auto' : ''}`;
      paint(wrapper, b);
      wrapper.setAttribute(DATA_ATTR.button, b.id);
      el = document.createElement(VIZBL_BUTTON_TAG);
      // The icon goes in with the text. The loader's tag takes what is inside it as the button's
      // own content, once, when it starts: it has to be there before the tag is on the page.
      el.replaceChildren(...icon(b), t.text);
      wrapper.appendChild(el);
      // After the tag, so the tag stays the wrapper's first child; later than the stylesheet, so it wins a tie.
      const css = PLAIN_ID.test(b.id) ? ownCss(b, box(`[${DATA_ATTR.button}="${b.id}"]`)) : '';
      if (css) wrapper.appendChild(document.createElement('style')).textContent = css;
      // The widget owns the click; we only count it.
      wrapper.addEventListener(
        'click',
        () => {
          emit(STOREFRONT_EVENT.click, { button: b.id, variant: variantId });
          count(m, b.id);
        },
        true,
      );
      stateWatch?.observe(el, { attributes: true, attributeFilter: [VIZBL_STATE_ATTR] });
      const src = loaderScript(loaderKeys, m.vizbl?.cdn);
      loadScript(src, { 'data-key': loaderKeys.join(' ') }).then(
        () => ready.add(src),
        (error: unknown) => {
          trace('widget load failed', { script: src, error: String(error) });
          emit(STOREFRONT_EVENT.vizblError, { button: b.id, widget: a.widget, code: 'SCRIPT_FAILED' });
        },
      );
    }
    // The loader's tag answers a changed attribute by asking the backend again. Its other attributes
    // are the loader's own (the state it reports); of ours only the variant can go away.
    if (!(VIZBL_VARIANT_ATTR in t.attrs)) el.removeAttribute(VIZBL_VARIANT_ATTR);
    for (const [k, v] of Object.entries(t.attrs)) if (el.getAttribute(k) !== v) el.setAttribute(k, v);
    return w;
  };

  /** Own buttons render in Shadow DOM so the theme cannot restyle or break them. */
  const own = (b: ButtonModel, s: Scope): HTMLElement | null => {
    const a = b.action;
    if (a.type === 'widget' || a.type === 'vizbl') return null;
    // A placeholder that is the whole URL (e.g. a file URL from data) is used as is;
    // placeholders inside a URL (e.g. ?text={{ product.title }}) are percent-encoded.
    const href = safeHref(
      a.url.length === 1 && typeof a.url[0] !== 'string'
        ? interpolate(a.url, s)
        : a.url.map((p) => (typeof p === 'string' ? p : encodeURIComponent(interpolate([p], s)))).join(''),
      a.type === 'link',
    );
    if (!href) {
      trace('unsafe or empty URL');
      return null;
    }
    let w = wrappers.get(b.id);
    let btn = w?.shadowRoot?.querySelector('button');
    if (!w || !btn) {
      if (w) w.remove(); // a wrapper of another kind: start over
      w = document.createElement('div');
      w.setAttribute(DATA_ATTR.button, b.id);
      // Variables cross into the Shadow DOM, so the custom look reaches the button inside it.
      paint(w, b);
      const sr = w.attachShadow({ mode: 'open' });
      const st = document.createElement('style');
      st.textContent = BUTTON_CSS + ownCss(b, 'button');
      btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('part', 'button');
      sr.append(st, btn);
    }
    const trigger = btn;
    trigger.className = `${lookClass(b)}${b.width === 'auto' ? '' : ' full'}`;
    trigger.textContent = b.label;
    trigger.onclick = () => {
      emit(STOREFRONT_EVENT.click, { button: b.id, variant: variantId });
      count(m, b.id);
      if (a.type === 'page') openPage(a, href, a.title || b.label, trigger, m.strings?.close || 'Close');
      else if (a.type === 'file') download(href, a.filename ? interpolate(a.filename, s) : '');
      else if (a.target === '_self' || /^(mailto|tel):/i.test(href)) location.assign(href);
      else window.open(href, '_blank', 'noopener');
    };
    return w;
  };

  const render = () => {
    const kept = new Set<string>();
    for (const b of m.buttons) {
      const s = scopeFor(b);
      // A Vizbl button has no values to wait for: the Vizbl backend knows whether the product is linked.
      if (b.action.type !== 'vizbl' && !hasRequired(b.required, s)) continue;
      const w = b.action.type === 'widget' ? widget(b, b.action, s) : b.action.type === 'vizbl' ? vizbl(b, b.action, s) : own(b, s);
      if (!w) continue;
      wrappers.set(b.id, w);
      kept.add(b.id);
      root.appendChild(w); // appendChild keeps order and moves existing nodes with their listeners
    }
    wrappers.forEach((w, id) => {
      if (!kept.has(id)) {
        w.remove();
        wrappers.delete(id);
      }
    });
    trace('render');
    announce();
  };

  variantId = watchVariant(m, (id) => {
    variantId = id;
    render();
  });
  render();
}

/** "ns.key" → {ns: {key}} (Liquid prints flat keys). */
function nest(flat?: Record<string, string>): Record<string, Record<string, string>> | undefined {
  if (!flat) return undefined;
  // Null-prototype objects: a field named "__proto__.x" must stay data, not reach Object.prototype.
  const out: Record<string, Record<string, string>> = Object.create(null);
  for (const [k, value] of Object.entries(flat)) {
    const i = k.indexOf('.');
    if (i <= 0 || value === '' || value == null) continue;
    const ns = k.slice(0, i);
    const group: Record<string, string> = out[ns] || Object.create(null);
    group[k.slice(i + 1)] = value;
    out[ns] = group;
  }
  return out;
}

const lower = (a?: string[]) => (a || []).map((x) => String(x).toLowerCase());
/** Same rule as Cloud's ruleMatches: every listed group must match at least one value. */
function ruleOk(r: ButtonModel['rule'], p: PageModel['product']): boolean {
  if (!r || r.all || !p.collections) return true;
  const matches = (want?: string[], have?: string[]) => !want?.length || lower(want).some((w) => lower(have).indexOf(w) >= 0);
  return matches(r.collections, p.collections) && matches(r.tags, p.tags) && matches(r.product_types, p.type ? [p.type] : []);
}

/** Shopify models arrive as Liquid printed them: nest fields and apply rules here. */
function normalize(m: PageModel): PageModel {
  const p = m.product;
  p.fields = p.fields || nest(p.fields_flat);
  for (const v of p.variants) v.fields = v.fields || nest(v.fields_flat);
  m.buttons = m.buttons.filter((b) => ruleOk(b.rule, p));
  return m;
}

function start() {
  // A copy of an earlier version set `true`: that copy is a different script, so this one starts.
  const started = W[MOUNTED_FLAG];
  const mounted: Record<string, boolean> = started && typeof started === 'object' ? started : {};
  if (mounted[INSTANCE]) return;
  mounted[INSTANCE] = true;
  W[MOUNTED_FLAG] = mounted;
  readModel().then(
    (m) => m && boot(normalize(m)),
    (error: unknown) => trace('startup failed', { error: String(error) }),
  );
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
