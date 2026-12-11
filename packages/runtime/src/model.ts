import type { ElNode, Part } from '@vizbl/template';

/**
 * The page model: everything the storefront needs for one product page.
 * Shopify (Liquid) and WooCommerce (PHP) embed it in the HTML as
 * <script type="application/json" id={MODEL_ELEMENT_ID}> (@vizbl/app-id); BigCommerce fetches it
 * from the Cloud CDN. Cloud has already filtered buttons by collection/tag/type
 * rules — only per-variant "data present" checks happen here.
 */
export interface PageModel {
  v: 1;
  platform: 'shopify' | 'bigcommerce' | 'woocommerce' | 'generic';
  shop: { id?: string; domain: string; locale?: string; currency?: string };
  product: {
    id: string;
    title: string;
    handle?: string;
    url?: string;
    image?: string;
    fields?: Fields;
    variants: Variant[];
    /** Shopify: Liquid passes these so the runtime can apply button rules (Cloud filters for other platforms). */
    collections?: string[];
    tags?: string[];
    type?: string;
    /** Shopify: merchant fields as Liquid prints them, "namespace.key" → value; nested into `fields` on boot. */
    fields_flat?: Record<string, string>;
  };
  /** DataValues visible on the storefront (public keys only), keyed "namespace.key". */
  data?: { shop?: Rec; product?: Rec; variants?: Record<string, Rec> };
  buttons: ButtonModel[];
  placement?: { mode: 'block' | 'after' | 'floating'; selector?: string };
  strings?: { close?: string; consent?: string };
  /** Click counter endpoint (sendBeacon, no cookies). Omitted = no counting. */
  beacon?: string;
  /** Vizbl widgets: where the loader and the 3D viewer's embed come from (default https://cdn.vizbl.com). */
  vizbl?: { cdn?: string };
}

export type Rec = Record<string, string | number | boolean>;
/** Merchant fields used by the shown buttons: {{ product.fields.custom.spec_sheet }}. */
export type Fields = Record<string, Record<string, string>>;

export interface Variant {
  id: string;
  sku?: string;
  title?: string;
  option?: Record<string, string>;
  fields?: Fields;
  fields_flat?: Record<string, string>;
}

/**
 * The custom look: the filled button in the merchant's own colors (#rrggbb), corners, text size and
 * padding. A fixed set of values, not CSS, so every platform checks and stores it the same way and a
 * theme cannot break it. Sizes are CSS pixels; an absent size keeps the storefront's default.
 */
export interface ButtonCustomStyle {
  background: string;
  text: string;
  corners: 'square' | 'rounded' | 'pill' | 'custom';
  /** The corner radius, with corners "custom". */
  radius?: number;
  font_size?: number;
  /** Top and bottom (y), left and right (x). */
  padding?: { y: number; x: number };
}

/** An icon before a Vizbl button's text: the built-in 3D cube, or the merchant's own small PNG as a data URL. */
export type ButtonIcon = { kind: '3d' } | { kind: 'image'; src: string };

export interface ButtonModel {
  id: string;
  label: string;
  look?: 'primary' | 'secondary' | 'link' | 'custom';
  /** The custom look's colors and corners; only with look "custom". */
  custom?: ButtonCustomStyle;
  /** With any look; drawn on Vizbl buttons. */
  icon?: ButtonIcon;
  width?: 'full' | 'auto';
  /** Placeholder paths that must be non-empty for the current variant, e.g. "data.rugs.tinuuid". */
  required?: string[];
  /** The merchant's CSS for this button: declarations, and rules nested in them, applied to the button itself. */
  css?: string;
  /** Shopify only: who the button is for; checked against product collections, tags and type. */
  rule?: { all?: boolean; collections?: string[]; tags?: string[]; product_types?: string[] };
  action: PageAction | FileAction | LinkAction | WidgetAction | VizblAction;
}

/* ---------------- Vizbl widgets (VZ-2071) ---------------- */

/** Which Vizbl widget the button opens; one storefront script per family (core-ar, model-viewer, room-viewer, ai-try-on). */
export type VizblWidget = 'core-ar' | 'model-viewer' | 'wallart' | 'rugs' | 'flooring' | 'try-on';
/** Core AR presentation: in-page 3D viewer with AR, straight to AR, or the App Clip session. */
export type VizblCoreMode = 'ar-viewer' | 'ar-one-click' | 'advanced-ar';
/** AI Try-On zone — the ai-try-on contract's product-type. */
export type VizblTryOnType = 'full-body' | 'upper-body' | 'lower-body' | 'footwear' | 'headwear' | 'eyewear' | 'neck' | 'wrist' | 'bag' | 'waist';

export interface VizblAction {
  type: 'vizbl';
  widget: VizblWidget;
  /** core-ar only */
  mode?: VizblCoreMode;
  /** try-on only */
  product_type?: VizblTryOnType;
  /** core-ar: size-type cm | inch; room-viewer: display-unit cm | in and dimension-unit m | cm | in. */
  units?: { size?: 'cm' | 'inch'; display?: 'cm' | 'in'; dimension?: 'm' | 'cm' | 'in' };
  language?: 'en' | 'ru' | 'ar';
  /** Public widget key (pk_…) of the shop for this widget; Cloud fills it into the page model, it is not stored on the button. */
  key?: string;
}

export interface PageAction {
  type: 'page';
  url: Part[];
  title?: string;
  size?: 'large' | 'medium' | 'fullscreen';
  open?: 'window' | 'tab';
}
export interface FileAction {
  type: 'file';
  url: Part[];
  filename?: Part[];
}
export interface LinkAction {
  type: 'link';
  url: Part[];
  target?: '_self' | '_blank';
}
export interface WidgetAction {
  type: 'widget';
  script: string;
  ast: ElNode;
  load?: 'click' | 'visible' | 'idle';
  open?: 'redispatch' | 'call' | 'event';
  open_fn?: string;
  open_event?: string;
  consent?: 'essential' | 'functional' | 'marketing';
}
