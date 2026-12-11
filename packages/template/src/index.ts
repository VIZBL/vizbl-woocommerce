/**
 * Button templates: a logic-less mustache subset over a whitelisted HTML subset.
 *
 * Templates are parsed once (in Cloud, when a preset is imported or a button is
 * applied) into a small AST. The storefront runtime only receives the AST and
 * renders it with createElement / setAttribute / createTextNode — never innerHTML —
 * and re-checks attribute and URL rules, so a bad AST cannot become script.
 */

export type Part = string | { p: string };
export type TextNode = { t: Part[] };
export type ElNode = { e: string; a: [string, Part[]][]; c: TNode[] };
export type TNode = ElNode | TextNode;

export interface Scope {
  product?: object;
  variant?: object;
  shop?: object;
  label?: string;
  /** Data layers, most specific first: [variant, product, shop]. Keys are "namespace.key". */
  data?: Array<Record<string, unknown> | undefined>;
}

export class TemplateError extends Error {}

const LIMITS = { length: 4000, nodes: 50, depth: 4 };
const TAGS = new Set(['button', 'a', 'div', 'span', 'img', 'strong', 'em', 'p']);
const VOID = new Set(['img']);
const RESERVED_CUSTOM = new Set([
  'annotation-xml',
  'color-profile',
  'font-face',
  'font-face-src',
  'font-face-uri',
  'font-face-format',
  'font-face-name',
  'missing-glyph',
]);
const PLAIN_ATTRS = new Set(['class', 'type', 'role', 'title', 'alt', 'href', 'src', 'name', 'value']);
const URL_ATTRS = new Set(['href', 'src']);
const PATH_RE = /^(product|variant|shop|data)(\.[A-Za-z0-9_-]+)+$|^label$/;

export function isAllowedTag(tag: string): boolean {
  if (TAGS.has(tag)) return true;
  return /^[a-z][a-z0-9]*-[a-z0-9-]*$/.test(tag) && !RESERVED_CUSTOM.has(tag);
}

const CUSTOM_ATTR_DENY = /^(on|style$|is$|srcdoc$|formaction$|xmlns|xlink|slot$)/;

/**
 * Standard elements: a fixed list plus data-* and aria-*. Custom elements (the
 * widget's own tag, e.g. <vizbl-core object-id>) may also use plain kebab-case
 * attributes, which only that widget's script interprets — but never on*, style
 * or other attributes the browser itself acts on.
 */
export function isAllowedAttr(name: string, tag = ''): boolean {
  if (PLAIN_ATTRS.has(name)) return true;
  if (/^data-[a-z0-9][a-z0-9-]*$/.test(name) || /^aria-[a-z]+$/.test(name)) return true;
  return tag.includes('-') && /^[a-z][a-z0-9-]*$/.test(name) && !CUSTOM_ATTR_DENY.test(name);
}

/** https only; protocol-relative and every other scheme are rejected. */
export function isSafeUrl(value: string): boolean {
  return /^https:\/\/[^\s/]/i.test(value.trim());
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" };
function decode(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|#39|apos);/g, (_, n: string) => ENTITIES[n] ?? '');
}

/** Parse text with {{ placeholders }} (URLs, file names) into parts. Throws TemplateError. */
export function parseText(raw: string): Part[] {
  if (raw.length > 2048) throw new TemplateError('text is too long');
  return parseParts(raw);
}

/** The inverse of parseText, for editing forms. */
export function partsToText(parts: Part[]): string {
  return parts.map((p) => (typeof p === 'string' ? p : `{{ ${p.p} }}`)).join('');
}

function parseParts(raw: string): Part[] {
  const parts: Part[] = [];
  const re = /\{\{\s*([^{}]*?)\s*\}\}/g;
  let last = 0;
  for (let m = re.exec(raw); m; m = re.exec(raw)) {
    if (m.index > last) parts.push(decode(raw.slice(last, m.index)));
    const path = m[1] ?? '';
    if (!PATH_RE.test(path)) throw new TemplateError(`unknown placeholder "{{ ${path} }}"`);
    parts.push({ p: path });
    last = re.lastIndex;
  }
  if (last < raw.length) parts.push(decode(raw.slice(last)));
  if (parts.some((p) => typeof p === 'string' && /\{\{|\}\}/.test(p))) {
    throw new TemplateError('unbalanced {{ }}');
  }
  return parts;
}

/** Parse and validate a template. Throws TemplateError with a human-readable reason. */
export function parseTemplate(src: string): ElNode {
  if (src.length > LIMITS.length) throw new TemplateError('template is too long');
  if (/<!--|<!|<\?|<script|<style|<iframe|<object|<embed|<svg|<math/i.test(src)) {
    throw new TemplateError('comments, doctype, script, style and embedded documents are not allowed');
  }
  const tokenRe = /<\/([a-z][a-z0-9-]*)\s*>|<([a-z][a-z0-9-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)|(<)/gi;
  const attrRe = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
  const root: ElNode = { e: '#root', a: [], c: [] };
  const stack: ElNode[] = [root];
  let nodes = 0;
  for (let m = tokenRe.exec(src); m; m = tokenRe.exec(src)) {
    const parent = stack[stack.length - 1] ?? root;
    if (m[6]) throw new TemplateError('stray "<"');
    if (m[5] !== undefined) {
      const text = m[5];
      if (parent === root) {
        if (text.trim()) throw new TemplateError('text outside the root element');
        continue;
      }
      parent.c.push({ t: parseParts(text) });
      continue;
    }
    if (m[1]) {
      const tag = m[1].toLowerCase();
      if (parent.e !== tag) throw new TemplateError(`unexpected </${tag}>`);
      stack.pop();
      continue;
    }
    const tag = (m[2] ?? '').toLowerCase();
    if (!isAllowedTag(tag)) throw new TemplateError(`tag <${tag}> is not allowed`);
    if (parent === root && root.c.length > 0) throw new TemplateError('template must have exactly one root element');
    if (stack.length > LIMITS.depth) throw new TemplateError('template is nested too deeply');
    if (++nodes > LIMITS.nodes) throw new TemplateError('template has too many elements');
    const el: ElNode = { e: tag, a: [], c: [] };
    const seen = new Set<string>();
    const attrs = m[3] ?? '';
    for (let am = attrRe.exec(attrs); am; am = attrRe.exec(attrs)) {
      const name = (am[1] ?? '').toLowerCase();
      if (!isAllowedAttr(name, tag)) throw new TemplateError(`attribute "${name}" is not allowed on <${tag}>`);
      if (seen.has(name)) throw new TemplateError(`duplicate attribute "${name}"`);
      seen.add(name);
      const value = parseParts(am[2] ?? am[3] ?? '');
      if (URL_ATTRS.has(name)) {
        const head = value[0];
        if (typeof head === 'string' && head && !isSafeUrl(head)) {
          throw new TemplateError(`"${name}" must start with https://`);
        }
      }
      el.a.push([name, value]);
    }
    parent.c.push(el);
    if (!m[4] && !VOID.has(tag)) stack.push(el);
  }
  if (stack.length !== 1) throw new TemplateError(`<${stack[stack.length - 1]?.e}> is not closed`);
  const first = root.c[0];
  if (!first || !('e' in first)) throw new TemplateError('template must have exactly one root element');
  return first;
}

function get(obj: unknown, path: string[]): unknown {
  let cur: unknown = obj;
  for (const k of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/** Resolve a placeholder path. data.* looks up variant → product → shop. */
export function resolve(path: string, scope: Scope): string {
  if (path === 'label') return scope.label ?? '';
  const [head, ...rest] = path.split('.');
  let v: unknown;
  if (head === 'data') {
    const key = rest.join('.');
    for (const layer of scope.data ?? []) {
      if (layer && layer[key] !== undefined && layer[key] !== null && layer[key] !== '') {
        v = layer[key];
        break;
      }
    }
  } else {
    v = get(scope[head as 'product' | 'variant' | 'shop'], rest);
  }
  if (v === undefined || v === null) return '';
  return typeof v === 'object' ? '' : String(v);
}

export function interpolate(parts: Part[], scope: Scope): string {
  let s = '';
  for (const p of parts) s += typeof p === 'string' ? p : resolve(p.p, scope);
  return s;
}

/** Placeholders a template uses, e.g. ["data.rugs.tinuuid", "product.title"]. */
export function placeholders(node: TNode, out: Set<string> = new Set()): Set<string> {
  const scan = (parts: Part[]) => {
    for (const p of parts) if (typeof p !== 'string') out.add(p.p);
  };
  if ('t' in node) scan(node.t);
  else {
    for (const [, v] of node.a) scan(v);
    for (const c of node.c) placeholders(c, out);
  }
  return out;
}

/** True when every required path resolves to a non-empty value. */
export function hasRequired(required: string[] | undefined, scope: Scope): boolean {
  return (required ?? []).every((p) => resolve(p, scope) !== '');
}

/**
 * Render an AST into DOM. Re-validates tags, attributes and URLs, so a tampered
 * AST degrades to dropped attributes/elements rather than executable markup.
 */
export function renderDom(node: TNode, scope: Scope, doc: Document): Node | null {
  if ('t' in node) return doc.createTextNode(interpolate(node.t, scope));
  if (!isAllowedTag(node.e)) return null;
  const el = doc.createElement(node.e);
  for (const [name, parts] of node.a) {
    if (!isAllowedAttr(name, node.e)) continue;
    const value = interpolate(parts, scope);
    if (URL_ATTRS.has(name) && !isSafeUrl(value)) continue;
    el.setAttribute(name, value);
  }
  for (const child of node.c) {
    const c = renderDom(child, scope, doc);
    if (c) el.appendChild(c);
  }
  return el;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c] ?? c);

/** Server-side render (admin previews, Liquid/PHP fallbacks). Output is fully escaped. */
export function renderString(node: TNode, scope: Scope): string {
  if ('t' in node) return esc(interpolate(node.t, scope));
  if (!isAllowedTag(node.e)) return '';
  let s = `<${node.e}`;
  for (const [name, parts] of node.a) {
    if (!isAllowedAttr(name, node.e)) continue;
    const value = interpolate(parts, scope);
    if (URL_ATTRS.has(name) && !isSafeUrl(value)) continue;
    s += ` ${name}="${esc(value)}"`;
  }
  if (VOID.has(node.e)) return `${s}>`;
  return `${s}>${node.c.map((c) => renderString(c, scope)).join('')}</${node.e}>`;
}
