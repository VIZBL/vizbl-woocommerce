import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SECTIONS } from '../sections';

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:\/[a-z]*|https:\/\/[^\s)]+)\))/g;
const SCREEN_LINK = /^\[([^\]]+)\]\((\/[a-z]*)\)$/;
const OUTSIDE_LINK = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/;
/** The screens an answer may send the merchant to. */
const SCREENS = SECTIONS.map(({ to }) => to);

/** The WordPress admin, wherever on the site WordPress is installed. */
const WORDPRESS_ADMIN = '/wp-admin/';

/**
 * The only addresses outside the app an answer may link to: the merchant's own store admin, where the theme
 * editor links of the theme check lead. That is the Shopify admin, or the WordPress admin of the site this page
 * is served from (the WooCommerce plugin shows the app inside it). Anything else is shown as "label (address)"
 * text, never as a link.
 */
export function storeAdminLink(address: string, pageOrigin: string = window.location.origin): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const ownStore = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(url.hostname) && url.pathname.startsWith('/admin/');
  const admin = url.hostname === 'admin.shopify.com' && url.pathname.startsWith('/store/');
  const wordpress = url.origin === pageOrigin && url.pathname.includes(WORDPRESS_ADMIN);
  return ownStore || admin || wordpress ? url.href : null;
}
const LIST_ITEM = /^(?:([-*])|(\d+)\.)\s+(.*)$/;
const HEADING_MARK = /^#+\s*/;

/** Inline **bold**, `code`, links to the app's own screens and to the store's Shopify admin, built as React nodes, never as HTML. Keys are offsets in the line. */
function inline(text: string): ReactNode[] {
  let offset = 0;
  return text
    .split(INLINE)
    .filter(Boolean)
    .map((part) => {
      const at = offset;
      offset += part.length;
      if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={at}>{part.slice(2, -2)}</strong>;
      if (part.length > 2 && part.startsWith('`') && part.endsWith('`'))
        return (
          <code key={at} className="rounded-sm bg-muted px-1 font-mono text-caption">
            {part.slice(1, -1)}
          </code>
        );
      const link = SCREEN_LINK.exec(part);
      const screen = link ? SCREENS.find((path) => path === link[2]) : undefined;
      if (link && screen)
        return (
          <Link key={at} to={screen} className="font-medium text-primary underline underline-offset-2">
            {link[1]}
          </Link>
        );
      const outside = OUTSIDE_LINK.exec(part);
      if (outside) {
        const href = storeAdminLink(outside[2] ?? '');
        if (!href) return `${outside[1]} (${outside[2]})`;
        return (
          <a key={at} href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">
            {outside[1]}
          </a>
        );
      }
      return part;
    });
}

/** The small Markdown subset the assistant is told to write: paragraphs, "- " and "1. " lists, bold and code. */
export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  // A list collects its items, each keyed by its line number, until a line that is not an item.
  let list: { ordered: boolean; start: number; items: { line: number; text: string }[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((item) => <li key={item.line}>{inline(item.text)}</li>);
    blocks.push(
      list.ordered ? (
        <ol key={`list-${list.start}`} className="list-decimal ps-5">
          {items}
        </ol>
      ) : (
        <ul key={`list-${list.start}`} className="list-disc ps-5">
          {items}
        </ul>
      ),
    );
    list = null;
  };
  for (const [line, raw] of text.split('\n').entries()) {
    const trimmed = raw.trim();
    const item = LIST_ITEM.exec(trimmed);
    if (item) {
      const ordered = Boolean(item[2]);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, start: line, items: [] };
      list.items.push({ line, text: item[3] ?? '' });
      continue;
    }
    flush();
    if (trimmed) blocks.push(<p key={`line-${line}`}>{inline(trimmed.replace(HEADING_MARK, ''))}</p>);
  }
  flush();
  return <div className="grid gap-2 text-pretty">{blocks}</div>;
}
