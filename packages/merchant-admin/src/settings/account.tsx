import { useDisconnectVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useDisconnectVizbl';
import { useSyncVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useSyncVizbl';
import type { VizblConnection } from '@vizbl/admin-api/generated/types/VizblConnection';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { BrandLink, useBrandSite } from '../brand-site';
import { ConnectButton } from '../connect';
import { HINT, ROW_LABEL, ROW_VALUE, SettingRow, SettingSection } from './settings-list';

function formatTime(at: string, language: string) {
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at));
}

/** A sync with the account: the Account screen offers it beside the last sync, and the button status rows where a sync fixes them. */
export function useSyncAccount() {
  const { t } = useTranslation();
  const { brand } = useBrandSite();
  const client = useQueryClient();
  return useSyncVizbl({
    mutation: {
      onSuccess: async () => {
        toast.add({ title: t('settings.account.synced', { brand }), type: 'success' });
        await client.invalidateQueries();
      },
    },
  });
}

function useDisconnectAccount() {
  const { t } = useTranslation();
  const { brand } = useBrandSite();
  const client = useQueryClient();
  return useDisconnectVizbl({
    mutation: {
      onSuccess: async () => {
        toast.add({ title: t('settings.account.disconnected', { brand }), type: 'success' });
        await client.invalidateQueries();
      },
    },
  });
}

/** The color of the sync's state: green while it works, red when the last sync had problems, gray before the first. */
const SYNC_DOT = { working: 'bg-success', problems: 'bg-destructive', never: 'bg-muted-foreground/40' } as const;

/**
 * The sync's state as a dot beside its time. A working sync pulses, the way a live state does; under
 * reduced motion its ring stays still behind the dot. The color is not the only cue: problems are
 * listed under the row, a first sync is still to come in words, and a working one says so to a screen reader.
 */
function SyncDot({ state }: { state: keyof typeof SYNC_DOT }) {
  return (
    <span aria-hidden="true" className="relative inline-flex size-2 shrink-0">
      {state === 'working' ? <span className="absolute inset-0 rounded-full bg-success opacity-60 motion-safe:animate-live" /> : null}
      <span className={cn('relative size-2 rounded-full', SYNC_DOT[state])} />
    </span>
  );
}

/** Before an account is connected the section has one job: say what connecting gives and offer it. */
function NotConnected() {
  const { t } = useTranslation();
  const { brand } = useBrandSite();
  return (
    <SettingSection id="vizbl" title={t('settings.account.title', { brand })}>
      <SettingRow
        title={<span className={ROW_LABEL}>{t('settings.account.connectTitle', { brand })}</span>}
        description={<p className={HINT}>{t('settings.account.connectHint')}</p>}
      >
        <ConnectButton variant="default" />
      </SettingRow>
    </SettingSection>
  );
}

/**
 * The Vizbl account: which company it is, its last sync with a way to run one, and disconnecting last.
 * The balance and the plans are on Billing. The secret key never reaches the browser.
 */
export function AccountSettings({ connection }: { connection: VizblConnection }) {
  const { t, i18n } = useTranslation();
  const { brand, cabinet } = useBrandSite();
  const disconnect = useDisconnectAccount();
  const sync = useSyncAccount();
  if (!connection.connected) return <NotConnected />;
  const problems = connection.last_sync?.problems ?? [];
  const syncState = !connection.last_sync ? 'never' : problems.length ? 'problems' : 'working';
  const company = connection.account?.company.name ?? brand;
  return (
    <SettingSection
      id="vizbl"
      title={t('settings.account.title', { brand })}
      action={<BrandLink href={cabinet} label={t('settings.account.open', { brand })} />}
    >
      <SettingRow title={<span className={ROW_LABEL}>{t('settings.account.company')}</span>}>
        <span className={ROW_VALUE}>
          <span className="line-clamp-2 font-medium break-words" title={company}>
            {company}
          </span>
          {connection.connected_at ? (
            <span className="text-muted-foreground tabular-nums">
              {t('settings.account.since', { date: formatTime(connection.connected_at, i18n.language) })}
            </span>
          ) : null}
        </span>
      </SettingRow>
      <SettingRow
        title={<span className={ROW_LABEL}>{t('settings.account.lastSync', { brand })}</span>}
        description={
          problems.length ? (
            <div className="mt-2 grid gap-1 rounded-lg bg-destructive-subtle p-3 text-sm text-destructive">
              <p className="font-medium">{t('settings.account.problems')}</p>
              <ul className="list-disc ps-5">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className={HINT}>{t('settings.account.syncHint', { brand })}</p>
          )
        }
      >
        <span className="flex items-center gap-2 tabular-nums">
          <SyncDot state={syncState} />
          {connection.last_sync ? formatTime(connection.last_sync.at, i18n.language) : t('settings.account.notSynced')}
          {syncState === 'working' ? <span className="sr-only">{t('settings.account.syncWorking')}</span> : null}
        </span>
        <Button variant="outline" size="sm" disabled={sync.isPending} onClick={() => sync.mutate()}>
          {t('settings.account.sync')}
        </Button>
      </SettingRow>
      <SettingRow
        title={<span className={ROW_LABEL}>{t('settings.account.disconnectAction')}</span>}
        description={<p className={HINT}>{t('settings.account.disconnectHint')}</p>}
      >
        <AlertDialog>
          <AlertDialogTrigger render={<Button variant="destructive" size="sm" />}>{t('settings.account.disconnect')}</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('settings.account.disconnectTitle', { brand })}</AlertDialogTitle>
              <AlertDialogDescription>{t('settings.account.disconnectBody', { brand })}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
                {t('settings.account.disconnectAction')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SettingRow>
    </SettingSection>
  );
}
