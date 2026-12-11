import { useBlocker } from '@tanstack/react-router';
import { useState } from 'react';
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
} from '@/components/ui/alert-dialog';

/**
 * Asks before unsaved values are lost: on leaving the page, and on any change `confirm` is given.
 * Moving within the page (a link to a section of Settings, which changes only the address's hash)
 * keeps the values, so it does not ask. Returns `confirm(change)`, which runs the change at once when nothing
 * is dirty, and the dialog.
 */
export function useUnsavedChanges(dirty: boolean) {
  const { t } = useTranslation();
  const leaving = useBlocker({
    shouldBlockFn: ({ current, next }) => dirty && current.pathname !== next.pathname,
    enableBeforeUnload: dirty,
    withResolver: true,
  });
  const [pending, setPending] = useState<(() => void) | null>(null);
  const open = leaving.status === 'blocked' || pending !== null;
  const stay = () => {
    if (leaving.status === 'blocked') leaving.reset();
    setPending(null);
  };
  const leave = () => {
    if (leaving.status === 'blocked') leaving.proceed();
    pending?.();
    setPending(null);
  };
  const confirm = (change: () => void) => {
    if (dirty) setPending(() => change);
    else change();
  };
  const dialog = (
    <AlertDialog open={open} onOpenChange={(next) => (next ? undefined : stay())}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('common.unsavedTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('common.unsaved')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.keepEditing')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={leave}>
            {t('common.discard')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { confirm, dialog };
}
