import { useGetThemeCheck } from '@vizbl/admin-api/generated/hooks/Theme/useGetThemeCheck';
import { type VizblCheck, vizblCheckCodeEnum } from '@vizbl/admin-api/generated/types/VizblCheck';
import type { VizblStatus } from '@vizbl/admin-api/generated/types/VizblStatus';
import { CopyIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { BrandLink, useBrandSite } from '../brand-site';
import { ExternalLinkGlyph } from '../external-link';
import { themeReport } from '../home/setup';
import { ICON } from '../icons';
import { linkButton } from '../link-button';
import { apiMessage } from '../query';
import { useShop } from '../shop';
import { useSyncAccount } from './account';
import { HINT, ROW_LABEL, SettingRow, SettingSection, StatusText } from './settings-list';

/** What the theme does with the chosen position: where the buttons end up, and the way to fix it when they don't show. */
export function ThemeCheck() {
  const { t } = useTranslation();
  const theme = useGetThemeCheck({ query: { meta: { inlineError: true } } });
  const report = theme.data ? themeReport(theme.data) : undefined;
  const title = <span className={ROW_LABEL}>{t('settings.advanced.theme')}</span>;
  // Check again sits at the row's end, whether the check failed or reported.
  const again = (
    <Button variant="outline" size="sm" disabled={theme.isFetching} onClick={() => void theme.refetch()}>
      {t('settings.advanced.checkAgain')}
    </Button>
  );
  if (theme.error)
    return (
      <SettingRow title={title} description={<p className="text-sm text-destructive text-pretty">{apiMessage(theme.error)}</p>}>
        {again}
      </SettingRow>
    );
  // The first check is still running: there is nothing to check again yet.
  if (!theme.data) return <SettingRow title={title} description={<Skeleton className="h-5 w-40" aria-hidden="true" />} />;
  if (!report) return <SettingRow title={title} description={<p className={HINT}>{t('settings.advanced.themeUnavailable')}</p>} />;
  return (
    <SettingRow
      title={title}
      description={
        <>
          <StatusText tone={report.works ? 'success' : 'danger'}>
            {t(report.works ? 'settings.advanced.works' : 'settings.advanced.notWorking', { theme: report.theme })}
          </StatusText>
          <p className={HINT}>{report.finding}</p>
          {report.fix ? <p className={HINT}>{report.fix.text}</p> : null}
          {/* The theme editor opens with the switch already on, unsaved (VZ-2611): only Save turns it on. */}
          {!report.works && report.fix?.link ? <p className={HINT}>{t('settings.advanced.saveHint')}</p> : null}
        </>
      }
    >
      {report.fix?.link ? (
        // The theme editor is a page of the host admin, not of this frame.
        <a href={report.fix.link} target="_top" className={linkButton({ variant: 'outline', size: 'sm' })}>
          {t('settings.advanced.themeFix')}
          <ExternalLinkGlyph />
        </a>
      ) : null}
      {again}
    </SettingRow>
  );
}

/** The failed checks a sync fixes: it issues a new key and allows the store's domain. */
const SYNC_FIXES: ReadonlySet<VizblCheck['code']> = new Set([
  vizblCheckCodeEnum.INVALID_KEY,
  vizblCheckCodeEnum.DOMAIN_NOT_ALLOWED,
  vizblCheckCodeEnum.KEY_REVOKED,
  vizblCheckCodeEnum.KEY_EXPIRED,
]);
/**
 * What a failed check or a missing key leaves the merchant to do, and whether a sync does it, so the
 * row can offer one; a working or unchecked key needs nothing. Home's setup card says the same. Both ask
 * only for a connected account: before it there are no button rows to fix.
 */
export function widgetHint({ code, hasKey }: { code: VizblCheck['code'] | undefined; hasKey: boolean }) {
  if (!hasKey) return { key: 'settings.advanced.noKeyHint', sync: true } as const;
  if (!code || code === vizblCheckCodeEnum.ok) return undefined;
  return { key: `settings.advanced.checkHint.${code}`, sync: SYNC_FIXES.has(code) } as const;
}

type Widget = VizblStatus['widgets'][number];

/**
 * A hidden button with no key has nothing to fix: connecting the account makes a hidden button of every
 * widget, and the account may not have the product of each. Its key is asked for once it is switched on.
 */
function waitsHidden(widget: Widget) {
  return !widget.has_key && widget.status === 'hidden';
}

/** A widget needs the merchant when its key is missing or its last check failed; an unchecked key waits. */
function widgetNeedsAttention({ check, widget }: { check: VizblCheck | undefined; widget: Widget }) {
  if (waitsHidden(widget)) return false;
  return !widget.has_key || (check !== undefined && check.code !== vizblCheckCodeEnum.ok);
}

/** A widget's state as a badge's tone: a missing or failing key needs the merchant, a passed check is fine. */
function widgetTone({ check, widget }: { check: VizblCheck | undefined; widget: Widget }) {
  if (widgetNeedsAttention({ check, widget })) return 'danger';
  return check ? 'success' : 'neutral';
}

/**
 * Each Vizbl button's widget key and its last check, named in the merchant's terms, with the way to
 * fix a failure: a sync right in the row when a sync fixes it.
 */
function WidgetActivation({ vizbl, notShowing }: { vizbl: VizblStatus; notShowing: boolean }) {
  const { t } = useTranslation();
  const { brand } = useShop();
  const sync = useSyncAccount();
  if (vizbl.widgets.length === 0) return <SettingRow title={<p className={HINT}>{t('settings.advanced.widgetsNone', { brand: brand.name })}</p>} />;
  return vizbl.widgets.map((widget) => {
    const check = vizbl.checks[widget.key_id];
    const hint = waitsHidden(widget) ? undefined : widgetHint({ code: check?.code, hasKey: widget.has_key });
    return (
      <SettingRow
        key={widget.button_id}
        title={<span className={ROW_LABEL}>{widget.name}</span>}
        description={
          <>
            {/* A key that works is not a button that shows: the theme can still keep it off the store (VZ-2609). */}
            {notShowing && widget.has_key && check?.code === vizblCheckCodeEnum.ok ? (
              <StatusText tone="neutral">{t('settings.advanced.readyNotShowing')}</StatusText>
            ) : (
              <StatusText tone={widgetTone({ check, widget })}>
                {!widget.has_key
                  ? t('settings.advanced.noKey')
                  : check
                    ? t(`settings.advanced.checkCode.${check.code}`, { brand: brand.name })
                    : t('settings.advanced.notChecked')}
              </StatusText>
            )}
            {hint ? <p className={HINT}>{t(hint.key, { brand: brand.name, domain: vizbl.host })}</p> : null}
          </>
        }
      >
        {hint?.sync ? (
          <Button variant="outline" size="sm" disabled={sync.isPending} onClick={() => sync.mutate()}>
            {t('settings.account.sync')}
          </Button>
        ) : null}
      </SettingRow>
    );
  });
}

/**
 * Support: the brand's help center first, then what support asks for, each a value at its row's end,
 * as the store's own admin shows it.
 */
function SupportDetails() {
  const { t } = useTranslation();
  const shop = useShop();
  const { brand, help } = useBrandSite();
  const copy = () =>
    navigator.clipboard.writeText(shop.id).then(
      () => toast.add({ title: t('common.copied') }),
      () => toast.add({ title: t('common.failed'), type: 'error' }),
    );
  return (
    <>
      <SettingRow
        title={<span className={ROW_LABEL}>{t('settings.advanced.helpCenter')}</span>}
        description={<p className={HINT}>{t('settings.advanced.supportHint', { brand })}</p>}
      >
        <BrandLink href={help} label={t('settings.advanced.help')} />
      </SettingRow>
      <SettingRow title={<span className={ROW_LABEL}>{t('settings.advanced.storeId')}</span>}>
        {/* The copy button hangs over the line's height: borderless, its glyph is its visible edge. */}
        <span className="flex min-w-0 items-center gap-1">
          <code className="min-w-0 font-mono text-caption break-all">{shop.id}</code>
          <Button variant="ghost" size="icon-sm" className="-my-1.5" aria-label={t('settings.advanced.copyStoreId')} onClick={() => void copy()}>
            <CopyIcon {...ICON} />
          </Button>
        </span>
      </SettingRow>
      <SettingRow title={<span className={ROW_LABEL}>{t('settings.advanced.platform')}</span>}>
        <span>{t(`settings.advanced.platforms.${shop.platform}`)}</span>
      </SettingRow>
      <SettingRow title={<span className={ROW_LABEL}>{t('settings.advanced.domain')}</span>}>
        <span className="break-all">{shop.domain}</span>
      </SettingRow>
    </>
  );
}

/** Whether each button can open for shoppers on this store, and what to do when one cannot. */
export function WidgetStatusSection({ vizbl }: { vizbl: VizblStatus }) {
  const { t } = useTranslation();
  // The same theme check as Buttons → In your theme; while it runs or fails, the keys speak for themselves.
  const theme = useGetThemeCheck({ query: { meta: { inlineError: true } } });
  const report = theme.data ? themeReport(theme.data) : undefined;
  const notShowing = report?.works === false && vizbl.widgets.length > 0;
  return (
    <SettingSection id="status" title={t('settings.advanced.widgets')}>
      {notShowing && report ? (
        <SettingRow
          title={<StatusText tone="danger">{t('settings.advanced.notShowing', { theme: report.theme })}</StatusText>}
          description={
            <>
              <p className={HINT}>{report.finding}</p>
              {report.fix ? <p className={HINT}>{report.fix.text}</p> : null}
              {report.fix?.link ? <p className={HINT}>{t('settings.advanced.saveHint')}</p> : null}
            </>
          }
        >
          {report.fix?.link ? (
            <a href={report.fix.link} target="_top" className={linkButton({ variant: 'outline', size: 'sm' })}>
              {t('settings.advanced.themeFix')}
              <ExternalLinkGlyph />
            </a>
          ) : null}
        </SettingRow>
      ) : null}
      <WidgetActivation vizbl={vizbl} notShowing={notShowing} />
    </SettingSection>
  );
}

/** Where to read about the products, and what support asks for when the merchant writes. */
export function HelpSection() {
  const { t } = useTranslation();
  return (
    <SettingSection id="help" title={t('settings.advanced.support')}>
      <SupportDetails />
    </SettingSection>
  );
}
