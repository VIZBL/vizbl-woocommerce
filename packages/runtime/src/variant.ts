import { STOREFRONT_EVENT } from '@vizbl/app-id';
import type { PageModel, Variant } from './model';

/**
 * Detect the selected variant and report changes. Each platform adapter reads the
 * theme's own state; every theme can also send
 * window.dispatchEvent(new CustomEvent(STOREFRONT_EVENT.setVariant, { detail: { id } })).
 */
type OnChange = (id: string | null) => void;
type Adapter = (m: PageModel, emit: OnChange) => string | null;

const norm = (s: string) => s.toLowerCase().replace(/[\s'"’″′×x*]+/g, '');

function urlVariant(): string | null {
  try {
    return new URL(location.href).searchParams.get('variant');
  } catch {
    return null;
  }
}

/** Re-read state shortly after interaction: themes update hidden inputs/URL asynchronously. */
function onInteract(root: Document, selector: string, read: () => void) {
  const handler = (e: Event) => {
    const t = e.target as Element | null;
    if (t?.closest?.(selector)) setTimeout(read, 60);
  };
  root.addEventListener('change', handler, true);
  root.addEventListener('click', handler, true);
}

const shopify: Adapter = (m, emit) => {
  const form = 'form[action*="/cart/add"]';
  const read = () => {
    const input = document.querySelector<HTMLInputElement | HTMLSelectElement>(`${form} [name="id"]`);
    return urlVariant() || input?.value || null;
  };
  onInteract(document, form, () => emit(read()));
  addEventListener('popstate', () => emit(read()));
  return read() || m.product.variants[0]?.id || null;
};

const woocommerce: Adapter = (_m, emit) => {
  const { jQuery: $ }: Window & { jQuery?: (s: unknown) => { on: (...a: unknown[]) => void } } = window;
  if ($) {
    $(document).on('found_variation', 'form.variations_form', (_e: unknown, v: { variation_id?: number }) =>
      emit(v?.variation_id ? String(v.variation_id) : null),
    );
    $(document).on('reset_data', 'form.variations_form', () => emit(null));
  }
  const input = () => document.querySelector<HTMLInputElement>('form.variations_form input.variation_id');
  onInteract(document, 'form.variations_form', () => emit(input()?.value || null));
  // Simple products have no variation form: the product itself is the only "variant".
  if (!document.querySelector('form.variations_form')) return _m.product.variants[0]?.id || null;
  return input()?.value || null;
};

/** BigCommerce Stencil: match the selected option labels against variant.option values. */
const bigcommerce: Adapter = (m, emit) => {
  const form = 'form[data-cart-item-add]';
  const read = (): string | null => {
    const chosen: string[] = [];
    document.querySelectorAll<HTMLElement>(`${form} [data-product-attribute]`).forEach((field) => {
      const checked = field.querySelector<HTMLInputElement>('input:checked');
      if (checked) {
        const label = field.querySelector(`label[for="${checked.id}"]`);
        chosen.push(norm(label?.textContent || checked.getAttribute('data-option-label') || checked.value));
      }
      const option = field.querySelector('select')?.selectedOptions[0];
      if (option && option.index > 0) chosen.push(norm(option.text));
    });
    if (!chosen.length) return m.product.variants.length === 1 ? (m.product.variants[0]?.id ?? null) : null;
    const match = m.product.variants.find((v: Variant) => {
      const vals = Object.values(v.option || {}).map(norm);
      return vals.length > 0 && vals.every((x) => chosen.includes(x));
    });
    return match ? match.id : null;
  };
  onInteract(document, form, () => emit(read()));
  return read();
};

const generic: Adapter = (m) => m.product.variants[0]?.id || null;

const ADAPTERS: Record<PageModel['platform'], Adapter> = { shopify, woocommerce, bigcommerce, generic };

export function watchVariant(m: PageModel, onChange: OnChange): string | null {
  let current: string | null = null;
  const emit = (id: string | null) => {
    if (id !== null && !m.product.variants.some((v) => v.id === id)) id = null;
    if (id === current) return;
    current = id;
    onChange(id);
  };
  addEventListener(STOREFRONT_EVENT.setVariant, (e) => emit((e as CustomEvent<{ id?: string } | null>).detail?.id ?? null));
  const initial = (ADAPTERS[m.platform] || generic)(m, emit);
  current = initial !== null && m.product.variants.some((v) => v.id === initial) ? initial : null;
  return current;
}
