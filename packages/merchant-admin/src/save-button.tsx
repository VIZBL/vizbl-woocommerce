import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

/**
 * A form's Save (or a dialog's Apply, which saves too). While saving, a spinner stands in for the
 * label, which keeps its room, so the button keeps its width and nothing beside it moves. The button
 * stays in full color and out of reach, which also stops Enter from sending the form twice; its name
 * says it is saving.
 */
export function SaveButton({ dirty, saving, label }: { dirty: boolean; saving: boolean; label?: string }) {
  const { t } = useTranslation();
  return (
    <Button type="submit" disabled={!dirty || saving} aria-busy={saving || undefined} className={cn('relative', saving && 'disabled:opacity-100')}>
      <span aria-hidden={saving || undefined} className={cn(saving && 'invisible')}>
        {label ?? t('common.save')}
      </span>
      {saving ? (
        <>
          <Spinner role="presentation" aria-hidden="true" className="absolute inset-0 m-auto" />
          <span className="sr-only">{t('common.saving')}</span>
        </>
      ) : null}
    </Button>
  );
}
