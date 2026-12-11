import type { FormEventHandler, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SaveButton } from '../save-button';

/**
 * A dialog of the Button section: one setting's choices beside a product page in miniature, saved by
 * its Apply.
 */
export function PreviewDialog({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* The kit's own close control carries untranslated text; the footer's Cancel is the labelled one. The form
          mounts with each opening, so it starts from the section's current values. */}
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain sm:max-w-3xl">
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** How a dialog's save stands: still writing, or rejected with a message to show. */
export type DialogSave = { saving: boolean; error: string | undefined };

/**
 * The dialog's form: its title (and a description where the title alone leaves the choice unclear), the
 * choices at the start, the preview at the end, then Cancel and Apply. Apply saves: it spins while the
 * store writes, and a rejected save is said above it while the dialog keeps the values to fix.
 */

export function PreviewDialogForm({
  titleId,
  title,
  description,
  preview,
  onSubmit,
  saving,
  error,
  children,
}: DialogSave & {
  titleId: string;
  title: string;
  description?: string;
  preview: ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <form className="grid gap-6" onSubmit={onSubmit}>
      <DialogHeader>
        <DialogTitle id={titleId}>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
      </DialogHeader>
      {/* One column on a phone that never grows past the dialog: a wide control wraps or tightens instead of clipping. */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:items-start sm:gap-x-10">
        <div className="grid min-w-0 gap-6">{children}</div>
        {/* On a phone the preview leads, smaller, so a choice and where it lands are on one screen. */}
        {/* Beside a form taller than it the preview stays in view, so each choice shows where it lands. */}
        <div className="order-first mx-auto w-full max-w-60 sm:sticky sm:top-0 sm:order-none sm:max-w-none">{preview}</div>
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>{t('common.cancel')}</DialogClose>
        <SaveButton dirty saving={saving} label={t('common.apply')} />
      </DialogFooter>
    </form>
  );
}
