import { ApiError } from '@vizbl/admin-api/client';
import { setButtonStatus } from '@vizbl/admin-api/generated/clients/Buttons/setButtonStatus';
import { updateButton } from '@vizbl/admin-api/generated/clients/Buttons/updateButton';
import { setPlacement } from '@vizbl/admin-api/generated/clients/Placement/setPlacement';
import type { ButtonStyleFormLookEnumKey } from '@vizbl/admin-api/generated/types/ButtonStyleForm';
import type { Placement } from '@vizbl/admin-api/generated/types/Placement';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDownIcon, PencilIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import type { VizblButton } from '../buttons';
import { ICON } from '../icons';
import { apiMessage } from '../query';
import { useBrand, useShop } from '../shop';
import { ThemeCheck } from './advanced';
import { ButtonDialog } from './button-dialog';
import {
  type ButtonEdit,
  type ButtonSettings as ButtonSettingsValues,
  buttonIcon,
  buttonSettings,
  buttonSettingsChanges,
  dialogPlacement,
  type LookEdit,
  lookOf,
  type PlacementPosition,
  type PlacementSettings,
  placementPosition,
  UNCHOSEN_PLACEMENT,
} from './button-form';
import { ButtonFace, type PreviewButton } from './button-preview';
import { LookDialog } from './look-dialog';
import { LookGlyph } from './look-picker';
import { PlacementDialog } from './placement-dialog';
import { EYEBROW, HINT, ROW_INSET, ROW_LABEL, SettingRow, SettingSection, StatusText } from './settings-list';

/** Where the merchant's buttons sit in the drawing of a page, per position, and the theme's own Add to cart. */
const GLYPH_BUTTONS = {
  block: { x: 4, y: 5.5, width: 12 },
  price: { x: 4, y: 5.5, width: 8 },
  after: { x: 4, y: 9.5, width: 12 },
  floating: { x: 12, y: 11, width: 5 },
} as const satisfies Record<PlacementPosition, { x: number; y: number; width: number }>;
const GLYPH_CART_Y = { block: 9.5, price: 9.5, after: 5.5, floating: 5.5 } as const satisfies Record<PlacementPosition, number>;
const GLYPH_BUTTON_HEIGHT = 2.5;

/** A dotted canvas under a drawn button: it reads as a picture of the storefront, not as a control of the admin. */
const STAGE = 'bg-muted bg-[radial-gradient(color-mix(in_oklab,var(--color-foreground)_14%,transparent)_1px,transparent_1px)] bg-size-[10px_10px]';

/** A small drawing of a product page: the theme's Add to cart in gray, the merchant's buttons where they go. */
function PlacementGlyph({ position }: { position: PlacementPosition }) {
  const { x, y, width } = GLYPH_BUTTONS[position];
  return (
    <svg aria-hidden="true" viewBox="0 0 20 16" className="size-6 shrink-0">
      <rect x="0.75" y="0.75" width="18.5" height="14.5" rx="2.5" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
      <rect x="4" y={GLYPH_CART_Y[position]} width="12" height={GLYPH_BUTTON_HEIGHT} rx="1" fill="currentColor" fillOpacity="0.25" />
      <rect x={x} y={y} width={width} height={GLYPH_BUTTON_HEIGHT} rx="1.25" className="fill-primary" />
    </svg>
  );
}

/** The note under the position while none is chosen, which the position's field is described by. */
const PLACEMENT_MISSING_ID = 'placement-missing';

/**
 * Where the buttons go, as it stands, in a field so it reads as the current value: a drawing of the
 * page, then the position in words. While none is chosen (null) the buttons float, and the field says it is for
 * now. As wide as its value; pressing it opens the choices.
 */
function PlacementField({ position, onClick }: { position: PlacementPosition | null; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="outline"
      aria-haspopup="dialog"
      aria-labelledby="placement-label placement-value"
      aria-describedby={position ? undefined : PLACEMENT_MISSING_ID}
      onClick={onClick}
      className="w-fit max-w-72 min-w-48 justify-between gap-3 border-input px-2.5 font-normal"
    >
      <span className="flex min-w-0 items-center gap-2">
        <PlacementGlyph position={position ?? UNCHOSEN_PLACEMENT.mode} />
        <span id="placement-value" className="truncate">
          {position ? t(`settings.button.modes.${position}.title`) : t('settings.button.notChosen')}
        </span>
      </span>
      <ChevronDownIcon {...ICON} className="text-muted-foreground" />
    </Button>
  );
}

/** The style all buttons share, as it stands, in a field like the position's: a drawing of the look, then its name. */
function LookField({ look, onClick }: { look: ButtonStyleFormLookEnumKey; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="outline"
      aria-haspopup="dialog"
      aria-labelledby="look-label look-value"
      onClick={onClick}
      className="w-fit max-w-72 min-w-48 justify-between gap-3 border-input px-2.5 font-normal"
    >
      <span className="flex min-w-0 items-center gap-2">
        <LookGlyph look={look} />
        <span id="look-value" className="truncate">
          {t(`settings.button.looks.${look}`)}
        </span>
      </span>
      <ChevronDownIcon {...ICON} className="text-muted-foreground" />
    </Button>
  );
}

/**
 * The Vizbl buttons as a table with named columns: what each opens, the button as shoppers see it, a
 * switch that shows or hides it, and Edit for its text and icon. The style and where
 * buttons go are one choice each for all of them, in their own rows and dialogs. A dialog's Apply saves what it
 * changed at once; the rows show what the store has, so there is nothing left to save or discard.
 */
export function ButtonSettings({ buttons, placement, connected }: { buttons: VizblButton[]; placement: Placement | null; connected: boolean }) {
  const { t } = useTranslation();
  const brand = useBrand();
  const { platform } = useShop();
  const client = useQueryClient();
  const [editing, setEditing] = useState<{ id: string; open: boolean }>();
  const [placing, setPlacing] = useState(false);
  const [styling, setStyling] = useState(false);
  const stored = buttonSettings({ buttons, placement });
  // Each button as the store has it, its own style included: a store whose buttons differ sees them so until the
  // shared style is saved. Its row, its dialog and every preview draw from it.
  const rows = buttons.map((button, index) => {
    const values = stored.buttons[index];
    const style = lookOf(button);
    const draft: PreviewButton = {
      id: button.id,
      label: values?.label ?? button.label,
      look: style.look,
      custom: style.custom,
      icon: values ? buttonIcon(values) : button.style.icon,
      visible: values?.visible ?? button.status === 'active',
      width: style.width,
      css: style.css,
    };
    return { button, index, name: t(`widget.${button.action.widget}`), draft };
  });
  const editedRow = rows.find(({ button }) => button.id === editing?.id);
  // Only what a dialog changed is written, each change its own request; the screens reload whatever went
  // through, before the dialog closes, so its row already shows the new values.
  const save = useMutation({
    mutationFn: async ({ after, restyled, placementChosen }: { after: ButtonSettingsValues; restyled: boolean; placementChosen: boolean }) => {
      const changes = buttonSettingsChanges({ buttons, placement, after, restyled, placementChosen });
      await Promise.all([
        ...changes.forms.map(({ id, form: data }) => updateButton({ id, data })),
        ...(changes.placement ? [setPlacement({ data: changes.placement })] : []),
      ]);
    },
    meta: { inlineError: true },
    onSettled: () => client.invalidateQueries(),
  });
  // A rejected request is shown in the dialog, which stays open with the values to fix.
  const apply = ({
    after,
    close,
    restyled = false,
    placementChosen = false,
  }: {
    after: ButtonSettingsValues;
    close: () => void;
    restyled?: boolean;
    placementChosen?: boolean;
  }) =>
    save.mutateAsync({ after, restyled, placementChosen }).then(
      () => {
        close();
        toast.add({ title: t('settings.saved'), type: 'success' });
      },
      (error: unknown) => {
        if (!(error instanceof ApiError)) throw error;
      },
    );
  const closeButtonDialog = () => setEditing((current) => current && { ...current, open: false });
  const applyEdit = ({ index, next }: { index: number; next: ButtonEdit }) =>
    apply({
      after: { ...stored, buttons: stored.buttons.map((values, at) => (at === index ? { ...values, ...next } : values)) },
      close: closeButtonDialog,
    });
  // The switch is the whole change and shows it by itself: it saves at once, with no dialog and no notice.
  const show = useMutation({
    mutationFn: ({ id, visible }: { id: string; visible: boolean }) => setButtonStatus({ id, data: { status: visible ? 'active' : 'hidden' } }),
    onSettled: () => client.invalidateQueries(),
  });
  // The style's own dialog is the one save that restyles every button (VZ-2550).
  const applyLook = (next: LookEdit) => apply({ after: { ...stored, look: next }, close: () => setStyling(false), restyled: true });
  // Saving the position's own dialog is the merchant's choice of it, which Setup's step waits for (VZ-2549).
  const applyPlacement = (next: PlacementSettings) => apply({ after: { ...stored, placement: next }, close: () => setPlacing(false), placementChosen: true });
  // A dialog opens without the last one's error.
  const openDialog = (open: () => void) => {
    save.reset();
    open();
  };
  const saving = { saving: save.isPending, error: save.isError ? apiMessage(save.error) : undefined };
  // The dialogs draw the buttons where they are: floating while no placement is chosen.
  const shownPlacement = stored.placement ?? UNCHOSEN_PLACEMENT;
  const shownPosition = placementPosition({ placement: shownPlacement, platform });

  return (
    <>
      <SettingSection id="buttons" title={t('settings.button.list')}>
        {rows.length ? (
          <div className="pb-2">
            <p className={cn(HINT, 'pb-3')}>{t('settings.button.listHint')}</p>
            <Table aria-labelledby="buttons-title">
              {/* VZ-2622: a frame narrower than the four columns gets each button as a block — its name, then the preview,
                  the switch and the edit — and no header: nothing is pushed out to be scrolled to sideways. */}
              <TableHeader className="max-sm:hidden">
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col" className={cn(EYEBROW, 'px-0')}>
                    {t('settings.button.columns.opens')}
                  </TableHead>
                  <TableHead scope="col" className={cn(EYEBROW, 'px-3')}>
                    {t('settings.button.columns.button')}
                  </TableHead>
                  <TableHead scope="col" className={cn(EYEBROW, 'px-3')}>
                    {t('settings.button.columns.show')}
                  </TableHead>
                  <TableHead scope="col" className="px-0">
                    <span className="sr-only">{t('settings.button.columns.actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ button, name, draft }) => (
                  <TableRow
                    key={button.id}
                    className="hover:bg-transparent max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto_auto] max-sm:items-center max-sm:gap-x-3 max-sm:py-2"
                  >
                    <TableHead scope="row" className={cn(ROW_LABEL, 'px-0 py-3 whitespace-normal max-sm:col-span-3 max-sm:h-auto max-sm:pb-1')}>
                      {name}
                    </TableHead>
                    <TableCell className="px-3 py-3 max-sm:min-w-0 max-sm:px-0 max-sm:py-1">
                      {/* The button as shoppers see it; faded while it is off. */}
                      <span
                        aria-hidden="true"
                        // The drawing cuts a long text short; the whole of it shows on hover.
                        title={draft.label}
                        className={cn('grid h-14 w-48 max-w-full place-items-center rounded-lg px-3 ring-1 ring-foreground/5', STAGE)}
                      >
                        <ButtonFace
                          label={draft.label}
                          look={draft.look}
                          custom={draft.custom}
                          icon={draft.icon}
                          className={cn('max-w-full', !draft.visible && 'opacity-40')}
                        />
                      </span>
                      <span className="sr-only">{t('settings.button.summary', { label: draft.label })}</span>
                    </TableCell>
                    <TableCell className="px-3 py-3 max-sm:px-0 max-sm:py-1">
                      <Switch
                        aria-label={t('settings.button.visibleFor', { name })}
                        checked={draft.visible}
                        disabled={show.isPending}
                        onCheckedChange={(visible) => show.mutate({ id: button.id, visible })}
                      />
                    </TableCell>
                    <TableCell className="px-0 py-3 text-end max-sm:py-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-haspopup="dialog"
                        aria-label={t('settings.button.editFor', { name })}
                        onClick={() => openDialog(() => setEditing({ id: button.id, open: true }))}
                      >
                        <PencilIcon {...ICON} data-icon="inline-start" />
                        {/* A narrow frame keeps the pencil alone; the button's name says what it edits. */}
                        <span className="max-sm:sr-only">{t('settings.button.edit')}</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          // Connecting the account makes the buttons: a connected store has none when they were removed since.
          <p className={cn(HINT, ROW_INSET)}>{t(`settings.button.none.${connected ? 'connected' : 'notConnected'}`, { brand })}</p>
        )}
      </SettingSection>
      <SettingSection id="look" title={t('settings.button.shared')}>
        <SettingRow
          title={
            <span id="look-label" className={ROW_LABEL}>
              {t('settings.button.style')}
            </span>
          }
          description={<span className={HINT}>{t('settings.button.styleHint')}</span>}
        >
          <LookField look={stored.look.look} onClick={() => openDialog(() => setStyling(true))} />
        </SettingRow>
        <SettingRow
          title={
            <span id="placement-label" className={ROW_LABEL}>
              {t('settings.button.placement')}
            </span>
          }
          description={
            stored.placement ? (
              <span className={HINT}>{t('settings.button.placementRowHint')}</span>
            ) : (
              <span id={PLACEMENT_MISSING_ID}>
                <StatusText tone="neutral">{t('settings.button.notChosenHint')}</StatusText>
              </span>
            )
          }
        >
          <PlacementField position={stored.placement ? shownPosition : null} onClick={() => openDialog(() => setPlacing(true))} />
        </SettingRow>
        <ThemeCheck />
      </SettingSection>
      <ButtonDialog
        open={editing?.open ?? false}
        onOpenChange={(open) => {
          if (!open) closeButtonDialog();
        }}
        edited={editedRow && { button: editedRow.draft, name: editedRow.name }}
        position={shownPosition}
        onApply={(next) => {
          if (editedRow) void applyEdit({ index: editedRow.index, next });
        }}
        {...saving}
      />
      <LookDialog
        open={styling}
        onOpenChange={setStyling}
        look={stored.look}
        button={rows.find(({ draft }) => draft.visible)?.draft ?? rows[0]?.draft}
        position={shownPosition}
        onApply={(next) => void applyLook(next)}
        {...saving}
      />
      <PlacementDialog
        open={placing}
        onOpenChange={setPlacing}
        placement={dialogPlacement({ placement, platform })}
        platform={platform}
        button={rows.find(({ draft }) => draft.visible)?.draft}
        onApply={(next) => void applyPlacement(next)}
        {...saving}
      />
    </>
  );
}
