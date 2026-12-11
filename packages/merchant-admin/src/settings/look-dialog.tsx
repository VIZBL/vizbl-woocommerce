import { buttonStyleFormLookEnum, buttonStyleFormWidthEnum } from '@vizbl/admin-api/generated/types/ButtonStyleForm';
import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronDownIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { ICON } from '../icons';
import { PANEL_MOTION } from '../motion';
import { DEFAULT_CUSTOM, type LookEdit, lookEditForm, type PlacementPosition } from './button-form';
import { ButtonPreview, type PreviewButton } from './button-preview';
import { CHOICE, CHOICE_GRID, CustomColorFields, CustomShapeFields } from './custom-look-fields';
import { LookPicker } from './look-picker';
import { type DialogSave, PreviewDialog, PreviewDialogForm } from './preview-dialog';
import { HINT } from './settings-list';

const CSS_MAX = lookEditForm.shape.css.maxLength ?? undefined;
const WIDTHS = Object.values(buttonStyleFormWidthEnum);

/** The button's width: as wide as its place in the theme, or as its text. */
function WidthField({ value, onChange, labelledBy }: { value: LookEdit['width']; onChange: (width: LookEdit['width']) => void; labelledBy: string }) {
  const { t } = useTranslation();
  return (
    <ToggleGroup
      aria-labelledby={labelledBy}
      variant="outline"
      size="sm"
      spacing={1.5}
      value={[value]}
      // A width is always chosen: pressing the current one again keeps it.
      onValueChange={(next) => {
        const width = WIDTHS.find((entry) => entry === next[0]);
        if (width) onChange(width);
      }}
      className={CHOICE_GRID}
    >
      {WIDTHS.map((width) => (
        <ToggleGroupItem key={width} value={width} className={CHOICE}>
          <span aria-hidden="true" className={cn('h-2.5 shrink-0 rounded-[3px] bg-current', width === buttonStyleFormWidthEnum.full ? 'w-6' : 'w-3')} />
          {t(`settings.button.width.${width}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/**
 * The style all buttons share, as a draft: the preview draws one of the buttons in it. The choices
 * most merchants make are on the face of the dialog: the style, the width and, for colors of their
 * own, the two colors. Corners, sizes and CSS wait under More options.
 */
function LookFields({
  look: stored,
  button,
  position,
  onApply,
  ...save
}: DialogSave & { look: LookEdit; button: PreviewButton | undefined; position: PlacementPosition; onApply: (next: LookEdit) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const cssId = `${id}-css`;
  const titleId = `${id}-title`;
  const widthId = `${id}-width`;
  const form = useForm<LookEdit>({ defaultValues: stored, resolver: zodResolver(lookEditForm) });
  const [look, custom, width] = useWatch({ control: form.control, name: ['look', 'custom', 'width'] });
  // Open from the start when the store already has CSS of its own, so it is not saved unseen.
  const [more, setMore] = useState(Boolean(stored.css));
  const own = look === buttonStyleFormLookEnum.custom;
  return (
    <PreviewDialogForm
      titleId={titleId}
      title={t('settings.button.styleTitle')}
      description={t('settings.button.styleHint')}
      preview={<ButtonPreview button={button && { ...button, look, custom, width }} position={position} />}
      onSubmit={(event) => void form.handleSubmit(onApply)(event)}
      {...save}
    >
      <div className="grid gap-2">
        <Controller
          control={form.control}
          name="look"
          render={({ field }) => <LookPicker value={field.value} onChange={field.onChange} labelledBy={titleId} />}
        />
        <p className={HINT}>{t(`settings.button.lookHint.${look}`)}</p>
      </div>
      {own ? <CustomColorFields control={form.control} idPrefix={id} /> : null}
      <div className="grid gap-3">
        <span id={widthId} className="text-sm font-medium">
          {t('settings.button.width.title')}
        </span>
        <Controller
          control={form.control}
          name="width"
          render={({ field }) => <WidthField value={field.value} onChange={field.onChange} labelledBy={widthId} />}
        />
      </div>
      {/* Corners, sizes and CSS belong to colors of the merchant's own; the other styles take them from the theme. */}
      {own ? (
        <Collapsible open={more} onOpenChange={setMore}>
          <CollapsibleTrigger className="flex items-center gap-1.5 rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
            {t('settings.button.more')}
            <ChevronDownIcon {...ICON} className={cn('transition-transform duration-200', more && 'rotate-180')} />
          </CollapsibleTrigger>
          <CollapsibleContent className={PANEL_MOTION}>
            <div className="grid gap-5 pt-5">
              <CustomShapeFields control={form.control} idPrefix={id} />
              <Field>
                <FieldLabel htmlFor={cssId}>{t('settings.button.css.title')}</FieldLabel>
                <Textarea
                  id={cssId}
                  maxLength={CSS_MAX}
                  rows={3}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  placeholder={t('settings.button.css.placeholder')}
                  aria-describedby={`${cssId}-hint`}
                  className="font-mono"
                  {...form.register('css')}
                />
                <FieldDescription id={`${cssId}-hint`}>{t('settings.button.css.hint')}</FieldDescription>
              </Field>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto justify-self-start px-0"
                onClick={() => {
                  form.setValue('custom', DEFAULT_CUSTOM, { shouldDirty: true });
                  form.setValue('css', '', { shouldDirty: true });
                }}
              >
                {t('settings.button.reset')}
              </Button>
            </div>
          </CollapsibleContent>
        </Collapsible>
      ) : null}
    </PreviewDialogForm>
  );
}

/** The one style of every button, opened from its row of the Button section, beside a product page in miniature. */
export function LookDialog({
  open,
  onOpenChange,
  ...fields
}: DialogSave & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  look: LookEdit;
  button: PreviewButton | undefined;
  position: PlacementPosition;
  onApply: (next: LookEdit) => void;
}) {
  return (
    <PreviewDialog open={open} onOpenChange={onOpenChange}>
      <LookFields {...fields} />
    </PreviewDialog>
  );
}
