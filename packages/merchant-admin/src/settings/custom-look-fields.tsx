import { buttonCustomStyleCornersEnum } from '@vizbl/admin-api/generated/types/ButtonCustomStyle';
import { buttonCustomStyleSchema } from '@vizbl/admin-api/generated/zod/buttonCustomStyleSchema';
import { SlidersHorizontalIcon } from 'lucide-react';
import { type Control, Controller, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Slider, SliderLabel, SliderValue } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { isColor, type LookEdit } from './button-form';
import { contrastRatio, TEXT_CONTRAST } from './contrast';

const CORNERS = Object.values(buttonCustomStyleCornersEnum);
const CUSTOM_CORNERS = buttonCustomStyleCornersEnum.custom;
/** A color code is # and six hex digits. */
const COLOR_LENGTH = 7;
/** What the system picker shows while the code beside it is still being typed. */
const PICKER_FALLBACK = '#000000';
/** Each corner shape drawn as a small square's top-left corner: what the choice does, before its name. */
const CORNER_GLYPH = { square: 'rounded-none', rounded: 'rounded-tl-[4px]', pill: 'rounded-tl-full' } as const;

/**
 * One of the custom look's colors: the system picker, for choosing by eye, and the code beside it, for
 * a brand color copied from elsewhere. Both edit the same value.
 */
function ColorField({ name, control, id }: { name: 'custom.background' | 'custom.text'; control: Control<LookEdit>; id: string }) {
  const { t } = useTranslation();
  const key = name === 'custom.background' ? 'background' : 'text';
  const label = t(`settings.button.custom.${key}`);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid || undefined}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label={t(`settings.button.custom.pick.${key}`)}
              value={isColor(field.value) ? field.value.toLowerCase() : PICKER_FALLBACK}
              onChange={(event) => field.onChange(event.currentTarget.value)}
              className={cn(
                'size-9 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
                '[&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0',
                '[&::-moz-color-swatch]:rounded-sm [&::-moz-color-swatch]:border-0',
              )}
            />
            <Input
              id={id}
              ref={field.ref}
              value={field.value}
              onChange={(event) => field.onChange(event.currentTarget.value)}
              onBlur={field.onBlur}
              maxLength={COLOR_LENGTH}
              spellCheck={false}
              autoComplete="off"
              className="font-mono uppercase"
              aria-invalid={fieldState.invalid || undefined}
              aria-describedby={fieldState.invalid ? `${id}-error` : undefined}
            />
          </div>
          {fieldState.invalid ? <FieldError id={`${id}-error`}>{t('settings.button.custom.colorError')}</FieldError> : null}
        </Field>
      )}
    />
  );
}

/** A size's range, from the contract's own schema, so the slider stops where the store does. */
const range = (schema: { minValue: number | null; maxValue: number | null }) => ({ min: schema.minValue ?? 0, max: schema.maxValue ?? 0 });
const PADDING = buttonCustomStyleSchema.shape.padding.unwrap().shape;
const RANGES = {
  'custom.radius': range(buttonCustomStyleSchema.shape.radius.unwrap()),
  'custom.font_size': range(buttonCustomStyleSchema.shape.font_size.unwrap()),
  'custom.padding.y': range(PADDING.y),
  'custom.padding.x': range(PADDING.x),
};
type SizeName = keyof typeof RANGES;

/** One of the custom look's sizes: a slider in whole pixels, its value beside its name. */
function SizeSlider({ control, name, label }: { control: Control<LookEdit>; name: SizeName; label: string }) {
  const { t } = useTranslation();
  const pixels = (value: number) => t('settings.button.custom.px', { value });
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Slider
          value={[field.value]}
          {...RANGES[name]}
          step={1}
          onValueChange={(next) => {
            const value = Array.isArray(next) ? next[0] : next;
            if (typeof value === 'number') field.onChange(value);
          }}
          getAriaValueText={(_, value) => pixels(value)}
          className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-3 [&>*:last-child]:col-span-2"
        >
          <SliderLabel>{label}</SliderLabel>
          <SliderValue>{() => pixels(field.value)}</SliderValue>
        </Slider>
      )}
    />
  );
}

/** Side by side, each choice as wide as the other: four of them make two rows of two instead of a stray last one. */
export const CHOICE_GRID = 'grid w-full grid-cols-2 gap-1.5';
export const CHOICE = 'justify-start gap-2 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background';

/**
 * The custom look's two colors: the button's and its text's. When the text would be hard to read on
 * the button, a note says so under them; the merchant decides.
 */
export function CustomColorFields({ control, idPrefix }: { control: Control<LookEdit>; idPrefix: string }) {
  const { t, i18n } = useTranslation();
  const [background, text] = useWatch({ control, name: ['custom.background', 'custom.text'] });
  const ratio = isColor(background) && isColor(text) ? contrastRatio({ foreground: text, background }) : undefined;
  const ratioFormat = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  return (
    <div className="grid gap-3">
      <div className="@container/colors">
        <div className="grid gap-4 @xs/colors:grid-cols-2">
          <ColorField name="custom.background" control={control} id={`${idPrefix}-background`} />
          <ColorField name="custom.text" control={control} id={`${idPrefix}-text`} />
        </div>
      </div>
      {ratio !== undefined && ratio < TEXT_CONTRAST ? (
        <p className="text-sm text-pretty text-warning">
          {t('settings.button.custom.contrast', { ratio: ratioFormat.format(ratio), target: ratioFormat.format(TEXT_CONTRAST) })}
        </p>
      ) : null}
    </div>
  );
}

/** The custom look's finer settings: its corners (a preset, or a radius of the merchant's own), its text size and its size. The font stays the theme's. */
export function CustomShapeFields({ control, idPrefix }: { control: Control<LookEdit>; idPrefix: string }) {
  const { t } = useTranslation();
  const corners = useWatch({ control, name: 'custom.corners' });
  const cornersHeading = `${idPrefix}-corners`;
  return (
    <div className="grid gap-5">
      <div className="grid gap-3">
        <span id={cornersHeading} className="text-sm font-medium">
          {t('settings.button.custom.corners')}
        </span>
        <Controller
          control={control}
          name="custom.corners"
          render={({ field }) => (
            <ToggleGroup
              aria-labelledby={cornersHeading}
              variant="outline"
              size="sm"
              spacing={1.5}
              value={[field.value]}
              // A shape is always chosen: pressing the current one again keeps it.
              onValueChange={(next) => {
                const shape = CORNERS.find((entry) => entry === next[0]);
                if (shape) field.onChange(shape);
              }}
              className={CHOICE_GRID}
            >
              {CORNERS.map((shape) => (
                <ToggleGroupItem key={shape} value={shape} className={CHOICE}>
                  {shape === CUSTOM_CORNERS ? (
                    <SlidersHorizontalIcon aria-hidden="true" className="size-3.5" />
                  ) : (
                    <span aria-hidden="true" className={cn('size-2.5 border-s-[1.5px] border-t-[1.5px] border-current', CORNER_GLYPH[shape])} />
                  )}
                  {t(`settings.button.custom.shapes.${shape}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
        />
        {/* A radius of the merchant's own opens under the shapes while it is chosen. */}
        {corners === CUSTOM_CORNERS ? <SizeSlider control={control} name="custom.radius" label={t('settings.button.custom.radius')} /> : null}
      </div>
      <SizeSlider control={control} name="custom.font_size" label={t('settings.button.custom.fontSize')} />
      <SizeSlider control={control} name="custom.padding.y" label={t('settings.button.custom.paddingY')} />
      <SizeSlider control={control} name="custom.padding.x" label={t('settings.button.custom.paddingX')} />
    </div>
  );
}
