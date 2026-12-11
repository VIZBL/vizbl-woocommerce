import type { ShopOverviewPlatformEnumKey } from '@vizbl/admin-api/generated/types/ShopOverview';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { PANEL_MOTION } from '../motion';
import { type PlacementSettings, placementAt, placementForm, placementPosition, placementPositions, SELECTOR_MODE } from './button-form';
import { ButtonPreview, type PreviewButton } from './button-preview';
import { type DialogSave, PreviewDialog, PreviewDialogForm } from './preview-dialog';

const TITLE_ID = 'placement-title';
const SELECTOR_ID = 'placement-selector';

/**
 * Where every button goes, as a draft: the preview moves a button with each choice. Under the price is a position
 * of its own where the platform's themes are known, so the merchant types no selector for it (VZ-2300); a selector
 * typed by hand stays under "After Add to cart". A selector the browser cannot read stops here.
 */
function PlacementForm({
  placement,
  platform,
  button,
  onApply,
  ...save
}: DialogSave & {
  placement: PlacementSettings;
  platform: ShopOverviewPlatformEnumKey;
  button: PreviewButton | undefined;
  onApply: (next: PlacementSettings) => void;
}) {
  const { t } = useTranslation();
  const form = useForm<PlacementSettings>({ defaultValues: placement, resolver: zodResolver(placementForm) });
  const [mode, selector] = useWatch({ control: form.control, name: ['mode', 'selector'] });
  const position = placementPosition({ placement: { mode, selector }, platform });
  const positions = placementPositions(platform);
  const selectorError = form.formState.errors.selector;
  return (
    <PreviewDialogForm
      titleId={TITLE_ID}
      title={t('settings.button.placement')}
      description={t('settings.button.placementHint')}
      preview={<ButtonPreview button={button} position={position} />}
      onSubmit={(event) => void form.handleSubmit(onApply)(event)}
      {...save}
    >
      <div className="grid">
        <Controller
          control={form.control}
          name="mode"
          render={({ field }) => (
            // Each choice is a card: the whole card selects, its explanation included.
            <RadioGroup
              aria-labelledby={TITLE_ID}
              value={position}
              onValueChange={(next) => {
                const option = positions.find((entry) => entry === next);
                if (!option) return;
                const at = placementAt({ position: option, platform, current: form.getValues() });
                field.onChange(at.mode);
                form.setValue('selector', at.selector, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
              }}
              className="gap-2"
            >
              {positions.map((option) => (
                <FieldLabel key={option} htmlFor={`placement-${option}`}>
                  <Field orientation="horizontal">
                    <RadioGroupItem
                      id={`placement-${option}`}
                      value={option}
                      aria-labelledby={`placement-${option}-title`}
                      aria-describedby={`placement-${option}-hint`}
                    />
                    <FieldContent>
                      <FieldTitle id={`placement-${option}-title`}>{t(`settings.button.modes.${option}.title`)}</FieldTitle>
                      <FieldDescription id={`placement-${option}-hint`}>{t(`settings.button.modes.${option}.hint`)}</FieldDescription>
                    </FieldContent>
                  </Field>
                </FieldLabel>
              ))}
            </RadioGroup>
          )}
        />
        {/* The selector opens below its position the way the app's panels do, so the dialog grows to it
            instead of jumping; its space above is inside the panel and opens with it. */}
        <Collapsible open={position === SELECTOR_MODE}>
          <CollapsibleContent className={PANEL_MOTION}>
            <Field data-invalid={selectorError ? true : undefined} className="pt-3">
              <FieldLabel htmlFor={SELECTOR_ID}>{t('settings.button.selector')}</FieldLabel>
              <Input
                id={SELECTOR_ID}
                className="font-mono"
                spellCheck={false}
                {...form.register('selector')}
                aria-invalid={selectorError ? true : undefined}
                aria-describedby={`${SELECTOR_ID}-note`}
              />
              {selectorError ? (
                <FieldError id={`${SELECTOR_ID}-note`}>{t('settings.button.selectorError')}</FieldError>
              ) : (
                <FieldDescription id={`${SELECTOR_ID}-note`}>{t('settings.button.selectorHint')}</FieldDescription>
              )}
            </Field>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </PreviewDialogForm>
  );
}

/**
 * Where buttons go on product pages, one choice for all of them, beside a product page in miniature
 * (spec v3, 4.3). The page shows one of them, the way a product page does: the first that shows.
 */
export function PlacementDialog({
  open,
  onOpenChange,
  placement,
  platform,
  button,
  onApply,
  ...save
}: DialogSave & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  placement: PlacementSettings;
  platform: ShopOverviewPlatformEnumKey;
  button: PreviewButton | undefined;
  onApply: (next: PlacementSettings) => void;
}) {
  return (
    <PreviewDialog open={open} onOpenChange={onOpenChange}>
      <PlacementForm placement={placement} platform={platform} button={button} onApply={onApply} {...save} />
    </PreviewDialog>
  );
}
