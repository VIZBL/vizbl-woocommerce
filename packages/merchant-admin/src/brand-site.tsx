import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { ExternalLinkGlyph } from './external-link';
import { linkButton } from './link-button';
import { useShop } from './shop';

/**
 * The brand's pages a merchant leaves the admin for: the account's cabinet and its Billing, where
 * tokens are bought (the cabinet comes from the server, so dev opens the dev cabinet); the site's
 * public pricing (`/pricing`, where `/plans` redirects) and help center.
 */
export function useBrandSite() {
  const { brand } = useShop();
  const site = `https://${brand.domain}`;
  return {
    brand: brand.name,
    cabinet: brand.cabinet,
    topUp: `${brand.cabinet}/billing`,
    pricing: `${site}/pricing`,
    help: `${site}/helpcenter`,
  };
}

/** A link to one of the brand's pages, in a new tab, styled as one of the kit's buttons. */
export function BrandLink({ href, label, variant = 'outline', className }: { href: string; label: string; variant?: 'outline' | 'link'; className?: string }) {
  const { t } = useTranslation();
  return (
    <a href={href} target="_blank" rel="noreferrer" className={cn(linkButton({ variant, size: 'sm' }), className)}>
      {label}
      <ExternalLinkGlyph />
      <span className="sr-only">{t('common.opensInNewTab')}</span>
    </a>
  );
}
