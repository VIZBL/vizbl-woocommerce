import { useGetVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetVizbl';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { useVizblConnect } from './hooks/use-vizbl-connect';
import { useBrand } from './shop';

type ConnectVariant = 'secondary' | 'default' | 'outline' | 'link';
interface ConnectButtonProps {
  variant?: ConnectVariant;
  className?: string;
}

/**
 * Connect the account (VZ-2298): the merchant approves the store on a Vizbl page in a popup — no
 * keys to copy. A deployment that is not a client of the store connection says so instead.
 * `default` fills it where connecting is the one thing left to do (the Settings account tab); on Home's
 * setup card it is `outline` as the step to do now and `link` at the end of a later step's line.
 */
export function ConnectButton({ variant = 'secondary', className }: ConnectButtonProps) {
  const vizbl = useGetVizbl({ query: { meta: { inlineError: true } } });
  return vizbl.data?.connection.can_connect ? (
    <ConsentButton variant={variant} className={className} />
  ) : (
    <UnavailableButton variant={variant} className={className} />
  );
}

function ConsentButton({ variant, className }: ConnectButtonProps) {
  const { t } = useTranslation();
  const brand = useBrand();
  const onConnected = useCallback(() => toast.add({ title: t('connect.connected', { brand }), type: 'success' }), [t, brand]);
  const { status, connect } = useVizblConnect({ onConnected });
  const busy = status === 'starting' || status === 'waiting';
  // while the popup is open the button stays pressable: it brings the popup back to the front
  const label =
    status === 'starting'
      ? t('connect.connecting')
      : status === 'waiting'
        ? t('connect.continue', { brand })
        : status === 'ready'
          ? t('connect.open', { brand })
          : t('connect.action');
  return (
    <div className="grid justify-items-start gap-1">
      <Button variant={variant} size="sm" className={className} disabled={status === 'starting'} aria-busy={busy} onClick={connect}>
        {busy ? <Spinner data-icon="inline-start" /> : null}
        {label}
      </Button>
      {status === 'blocked' ? (
        <p role="alert" className="text-sm text-destructive text-pretty">
          {t('connect.popupBlocked', { brand })}
        </p>
      ) : null}
    </div>
  );
}

function UnavailableButton({ variant, className }: ConnectButtonProps) {
  const { t } = useTranslation();
  const brand = useBrand();
  return (
    <Dialog>
      <DialogTrigger render={<Button variant={variant} size="sm" className={className} />}>{t('connect.action')}</DialogTrigger>
      {/* The kit's own close controls carry untranslated text; this footer's button is the labelled one. */}
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t('connect.title', { brand })}</DialogTitle>
          <DialogDescription>{t('connect.body', { brand })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="secondary" />}>{t('common.close')}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
