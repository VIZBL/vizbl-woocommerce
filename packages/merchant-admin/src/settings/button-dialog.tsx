import { buttonFormSchema } from '@vizbl/admin-api/generated/zod/buttonFormSchema';
import { zodResolver } from '@hookform/resolvers/zod';
import { useId } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { type ButtonEdit, buttonEditForm, buttonIcon, NO_ICON, type PlacementPosition } from './button-form';
import { ButtonPreview, type PreviewButton } from './button-preview';
import { IconField } from './icon-field';
import { type DialogSave, PreviewDialog, PreviewDialogForm } from './preview-dialog';

/** The contract's limit, so the field stops at it instead of failing after the merchant types past it. */
const LABEL_MAX = buttonFormSchema.shape.label.maxLength ?? undefined;

type EditedButton = { button: PreviewButton; name: string };

/**
 * One button's text and icon as a draft, drawn in the button's own style. The preview draws this button alone,
 * and keeps it, faded, while it is hidden, since it is the one being edited.
 */
function ButtonFields({
  button,
  name,
  position,
  onApply,
  ...save
}: EditedButton & DialogSave & { position: PlacementPosition; onApply: (next: ButtonEdit) => void }) {
  const { t } = useTranslation();
  // Ids of its own: the section's rows and heading already use the `button-` names.
  const id = useId();
  const labelId = `${id}-label`;
  const form = useForm<ButtonEdit>({
    defaultValues: {
      label: button.label,
      icon: button.icon?.kind ?? NO_ICON,
      iconImage: button.icon?.kind === 'image' ? button.icon.src : '',
    },
    resolver: zodResolver(buttonEditForm),
  });
  const [label, icon, iconImage] = useWatch({ control: form.control, name: ['label', 'icon', 'iconImage'] });
  const labelError = form.formState.errors.label;
  const preview = { ...button, label, icon: buttonIcon({ icon, iconImage }) };
  return (
    <PreviewDialogForm
      titleId={`${id}-title`}
      title={t('settings.button.editTitle', { widget: name })}
      preview={<ButtonPreview button={preview} position={position} />}
      onSubmit={(event) => void form.handleSubmit(onApply)(event)}
      {...save}
    >
      <Field data-invalid={labelError ? true : undefined}>
        <FieldLabel htmlFor={labelId}>{t('settings.button.label')}</FieldLabel>
        <Input
          id={labelId}
          maxLength={LABEL_MAX}
          {...form.register('label')}
          aria-invalid={labelError ? true : undefined}
          aria-describedby={labelError ? `${labelId}-error` : undefined}
        />
        {labelError ? <FieldError id={`${labelId}-error`}>{t('settings.button.labelError')}</FieldError> : null}
      </Field>
      <IconField control={form.control} idPrefix={id} />
    </PreviewDialogForm>
  );
}

/** A button's own dialog, opened from its row: its text and its icon, beside a product page in miniature. Its switch is in the row. */
export function ButtonDialog({
  open,
  onOpenChange,
  edited,
  position,
  onApply,
  ...save
}: DialogSave & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  edited: EditedButton | undefined;
  position: PlacementPosition;
  onApply: (next: ButtonEdit) => void;
}) {
  return (
    <PreviewDialog open={open} onOpenChange={onOpenChange}>
      {edited ? <ButtonFields {...edited} position={position} onApply={onApply} {...save} /> : null}
    </PreviewDialog>
  );
}
