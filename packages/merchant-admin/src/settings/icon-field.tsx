import { ImageIcon, UploadIcon } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { type Control, Controller, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { FieldDescription, FieldError } from '@/components/ui/field';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ICON } from '../icons';
import { type ButtonEdit, ICON_CHOICES } from './button-form';
import { FaceIcon } from './button-preview';
import { ICON_FILE_TYPES, type IconImageProblem, iconFromFile } from './icon-image';

const IMAGE = 'image';

/** Each choice drawn before its name: nothing, the cube the storefront draws, a picture. */
function ChoiceGlyph({ choice }: { choice: (typeof ICON_CHOICES)[number] }) {
  if (choice === IMAGE) return <ImageIcon {...ICON} aria-hidden="true" className="size-3.5" />;
  if (choice === '3d') return <FaceIcon icon={{ kind: '3d' }} />;
  return null;
}

/**
 * The image icon's file: what is stored now, and a button that picks another. The picked picture
 * becomes a small PNG in the browser before it joins the form; one that cannot says why.
 */
function IconUpload({ control }: { control: Control<ButtonEdit> }) {
  const { t } = useTranslation();
  const file = useRef<HTMLInputElement>(null);
  const hint = useId();
  const [problem, setProblem] = useState<IconImageProblem>();
  const [reading, setReading] = useState(false);
  return (
    <Controller
      control={control}
      name="iconImage"
      render={({ field, fieldState }) => (
        <div className="grid gap-2">
          <div className="flex items-center gap-3">
            {field.value ? <img src={field.value} alt="" className="size-9 shrink-0 rounded-md border border-input object-contain p-1" /> : null}
            {/* The visible button picks the file; the input itself stays out of the tab order. */}
            <input
              ref={file}
              type="file"
              accept={ICON_FILE_TYPES}
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
              onChange={(event) => {
                const picked = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (!picked) return;
                setReading(true);
                void iconFromFile(picked).then((result) => {
                  setReading(false);
                  if ('src' in result) {
                    setProblem(undefined);
                    field.onChange(result.src);
                  } else setProblem(result.problem);
                });
              }}
            />
            <Button type="button" variant="outline" size="sm" disabled={reading} aria-describedby={hint} onClick={() => file.current?.click()}>
              <UploadIcon {...ICON} data-icon="inline-start" />
              {t(field.value ? 'settings.button.icon.replace' : 'settings.button.icon.upload')}
            </Button>
          </div>
          {problem ? (
            <FieldError id={hint}>{t(`settings.button.icon.${problem}`)}</FieldError>
          ) : fieldState.invalid ? (
            <FieldError id={hint}>{t('settings.button.icon.missing')}</FieldError>
          ) : (
            <FieldDescription id={hint}>{t('settings.button.icon.hint')}</FieldDescription>
          )}
        </div>
      )}
    />
  );
}

/** The icon before the button's text, with any style: none, the 3D cube, or an image of the merchant's own. */
export function IconField({ control, idPrefix }: { control: Control<ButtonEdit>; idPrefix: string }) {
  const { t } = useTranslation();
  const heading = `${idPrefix}-icon`;
  const icon = useWatch({ control, name: 'icon' });
  return (
    <div className="grid gap-3">
      <span id={heading} className="text-sm font-medium">
        {t('settings.button.icon.title')}
      </span>
      <Controller
        control={control}
        name="icon"
        render={({ field }) => (
          <ToggleGroup
            aria-labelledby={heading}
            variant="outline"
            size="sm"
            spacing={1.5}
            value={[field.value]}
            // A choice is always made: pressing the current one again keeps it.
            onValueChange={(next) => {
              const choice = ICON_CHOICES.find((entry) => entry === next[0]);
              if (choice) field.onChange(choice);
            }}
            className="flex-wrap"
          >
            {ICON_CHOICES.map((choice) => (
              <ToggleGroupItem
                key={choice}
                value={choice}
                className="gap-2 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
              >
                <ChoiceGlyph choice={choice} />
                {t(`settings.button.icon.choices.${choice}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      />
      {icon === IMAGE ? <IconUpload control={control} /> : null}
    </div>
  );
}
