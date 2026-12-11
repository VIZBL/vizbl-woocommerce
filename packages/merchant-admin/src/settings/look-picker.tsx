import { type ButtonStyleFormLookEnumKey, buttonStyleFormLookEnum } from '@vizbl/admin-api/generated/types/ButtonStyleForm';
import { PaletteIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { CHOICE, CHOICE_GRID } from './custom-look-fields';

const LOOKS = Object.values(buttonStyleFormLookEnum);

/** A small drawing of each style beside its name: filled, outlined, underlined, a palette for your own colors. */
export function LookGlyph({ look }: { look: ButtonStyleFormLookEnumKey }) {
  if (look === buttonStyleFormLookEnum.custom) return <PaletteIcon aria-hidden="true" className="size-3.5 shrink-0" />;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'h-2.5 w-4 shrink-0',
        look === buttonStyleFormLookEnum.primary && 'rounded-[3px] bg-current',
        look === buttonStyleFormLookEnum.secondary && 'rounded-[3px] border-[1.5px] border-current',
        look === buttonStyleFormLookEnum.link && 'h-1.5 border-b-[1.5px] border-current',
      )}
    />
  );
}

/**
 * The four styles as the dialog's other choices are drawn (Corners, Width): two rows of two, the chosen
 * one filled, each with a drawing of what it does.
 */
export function LookPicker({
  value,
  onChange,
  labelledBy,
}: {
  value: ButtonStyleFormLookEnumKey;
  onChange: (look: ButtonStyleFormLookEnumKey) => void;
  labelledBy: string;
}) {
  const { t } = useTranslation();
  return (
    <ToggleGroup
      aria-labelledby={labelledBy}
      variant="outline"
      size="sm"
      spacing={1.5}
      value={[value]}
      // A style is always chosen: pressing the current one again keeps it.
      onValueChange={(next) => {
        const look = LOOKS.find((entry) => entry === next[0]);
        if (look) onChange(look);
      }}
      className={CHOICE_GRID}
    >
      {LOOKS.map((look) => (
        <ToggleGroupItem key={look} value={look} className={CHOICE}>
          <LookGlyph look={look} />
          {t(`settings.button.looks.${look}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
