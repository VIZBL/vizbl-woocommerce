import { type ButtonCustomStyle, buttonCustomStyleCornersEnum } from '@vizbl/admin-api/generated/types/ButtonCustomStyle';
import type { ButtonForm } from '@vizbl/admin-api/generated/types/ButtonForm';
import { type ButtonIcon, buttonIconKindEnum, buttonIconKindEnum2 } from '@vizbl/admin-api/generated/types/ButtonIcon';
import { buttonStyleFormLookEnum, buttonStyleFormWidthEnum } from '@vizbl/admin-api/generated/types/ButtonStyleForm';
import { type Placement, placementModeEnum2 } from '@vizbl/admin-api/generated/types/Placement';
import type { ShopOverviewPlatformEnumKey } from '@vizbl/admin-api/generated/types/ShopOverview';
import { buttonCustomStyleSchema } from '@vizbl/admin-api/generated/zod/buttonCustomStyleSchema';
import { buttonFormSchema } from '@vizbl/admin-api/generated/zod/buttonFormSchema';
import { buttonStyleFormSchema } from '@vizbl/admin-api/generated/zod/buttonStyleFormSchema';
import { PRIMARY_FILL, PRIMARY_TEXT } from '@vizbl/runtime/look';
import { z } from 'zod';
import { buttonFormWith, type VizblButton } from '../buttons';
import { chosenPlacement } from '../home/setup';
import { isValidSelector } from './selector';

const DEFAULT_LOOK = buttonStyleFormLookEnum.primary;
const DEFAULT_WIDTH = buttonStyleFormWidthEnum.full;
const CUSTOM_LOOK = buttonStyleFormLookEnum.custom;
const CUSTOM_CORNERS = buttonCustomStyleCornersEnum.custom;
const CUSTOM_COLORS = ['background', 'text'] as const;

/** The icon choices: none, the 3D cube, an image of the merchant's own. "None" is the dialog's: the store keeps no icon. */
export const NO_ICON = 'none';
export const ICON_CHOICES = [NO_ICON, buttonIconKindEnum['3d'], buttonIconKindEnum2.image] as const;
export type IconChoice = (typeof ICON_CHOICES)[number];

/** A color the storefront takes (#rrggbb), by the contract's own pattern. */
export const isColor = (value: string) => buttonCustomStyleSchema.shape.background.safeParse(value).success;
/** Only "after an element" uses a selector; the other modes place buttons themselves. */
export const SELECTOR_MODE = placementModeEnum2.after;

/** Where buttons go on product pages. */
export const placementForm = z.object({
  mode: z.enum(placementModeEnum2),
  selector: z.string().refine((selector) => !selector.trim() || isValidSelector(selector.trim())),
});
export type PlacementSettings = z.infer<typeof placementForm>;

/**
 * Where the buttons are while the store has no placement: WooCommerce floats them over the product page until the
 * merchant chooses one (VZ-2300). The screens draw it so.
 */
export const UNCHOSEN_PLACEMENT: PlacementSettings = { mode: placementModeEnum2.floating, selector: '' };

/**
 * Where the placement dialog starts, on every screen (VZ-2549): the place the merchant chose, else After Add to
 * cart, the easiest one, whatever the storefront shows until the merchant chooses.
 */
export function dialogPlacement({
  placement,
  platform,
}: {
  placement: Placement | null | undefined;
  platform: ShopOverviewPlatformEnumKey;
}): PlacementSettings {
  const chosen = chosenPlacement({ placement, platform });
  return chosen ? { mode: chosen.mode, selector: chosen.selector ?? '' } : { mode: placementModeEnum2.after, selector: '' };
}

type Platform = ShopOverviewPlatformEnumKey;
/**
 * Under the price: an "after" placement at the product's price, on the platforms whose themes the app knows
 * (VZ-2300). WooCommerce: the price in a classic theme's product summary, and the Product Price block of a block
 * theme. A theme with its price elsewhere takes a selector typed by hand under "After Add to cart".
 */
const PRICE_SELECTORS: Partial<Record<Platform, string>> = {
  woocommerce: '.summary .price, .wp-block-woocommerce-product-price',
};
export const PRICE_POSITION = 'price';
/** Where the buttons go as the merchant picks it: a placement mode, or under the price. */
export type PlacementPosition = PlacementSettings['mode'] | typeof PRICE_POSITION;

/**
 * Platforms with no block of the app's own to place in the theme (VZ-2808): BigCommerce's Page Builder has no Vizbl
 * widget, and there a "block" placement draws the buttons after Add to cart, as the runtime finds no block.
 */
const NO_THEME_BLOCK: ReadonlySet<Platform> = new Set<Platform>(['bigcommerce']);

/**
 * The positions a platform offers, easiest first (VZ-2549): the ones the app places by itself, then the floating
 * button, then the block the merchant places in the theme editor, where the platform has one.
 */
export function placementPositions(platform: Platform): PlacementPosition[] {
  const { block, after, floating } = placementModeEnum2;
  const own: PlacementPosition[] = PRICE_SELECTORS[platform] ? [after, PRICE_POSITION, floating] : [after, floating];
  return NO_THEME_BLOCK.has(platform) ? own : [...own, block];
}

/**
 * The position a placement stands for: under the price when it is "after" the platform's price, and after Add to cart
 * for a block kept on a platform without one, which is where its buttons show.
 */
export function placementPosition({ placement, platform }: { placement: PlacementSettings; platform: Platform }): PlacementPosition {
  const price = PRICE_SELECTORS[platform];
  if (placement.mode === placementModeEnum2.block && NO_THEME_BLOCK.has(platform)) return placementModeEnum2.after;
  return price && placement.mode === SELECTOR_MODE && placement.selector.trim() === price ? PRICE_POSITION : placement.mode;
}

/** The placement a picked position makes of the current one. Leaving the price drops its selector; a selector typed by hand stays. */
export function placementAt({
  position,
  platform,
  current,
}: {
  position: PlacementPosition;
  platform: Platform;
  current: PlacementSettings;
}): PlacementSettings {
  if (position === PRICE_POSITION) return { mode: SELECTOR_MODE, selector: PRICE_SELECTORS[platform] ?? '' };
  const wasPrice = placementPosition({ placement: current, platform }) === PRICE_POSITION;
  return { mode: position, selector: wasPrice ? '' : current.selector };
}

/**
 * A place as the store keeps it, wherever it is chosen (Buttons, Setup): a selector only for "after an element",
 * where Under the price keeps the price's, and whether the merchant chose it.
 */
export function storedPlacement({ placement, confirmed }: { placement: PlacementSettings; confirmed: boolean | undefined }): Placement {
  const selector = placement.mode === SELECTOR_MODE ? placement.selector.trim() : '';
  return { mode: placement.mode, selector: selector || undefined, confirmed };
}

/** The custom look as the dialog edits it: every size has a value, so each slider has one to show. */
const customValues = z.object({
  background: z.string(),
  text: z.string(),
  corners: z.enum(buttonCustomStyleCornersEnum),
  radius: z.number(),
  font_size: z.number(),
  padding: z.object({ y: z.number(), x: z.number() }),
});
export type CustomValues = z.infer<typeof customValues>;

/**
 * What the custom look starts from: the filled look as the storefront draws it by default (the brand's
 * fill and white text, pill corners, 10 by 18 pixels of padding) at a 16-pixel text, the size most
 * themes use. A radius waits for custom corners.
 */
export const DEFAULT_CUSTOM: CustomValues = {
  background: PRIMARY_FILL,
  text: PRIMARY_TEXT,
  corners: buttonCustomStyleCornersEnum.pill,
  radius: 12,
  font_size: 16,
  padding: { y: 10, x: 18 },
};

/** A stored custom look as the dialog edits it; a size the store does not have takes the default. */
function customFrom(stored: ButtonCustomStyle | undefined): CustomValues {
  if (!stored) return DEFAULT_CUSTOM;
  return {
    background: stored.background,
    text: stored.text,
    corners: stored.corners,
    radius: stored.radius ?? DEFAULT_CUSTOM.radius,
    font_size: stored.font_size ?? DEFAULT_CUSTOM.font_size,
    padding: stored.padding ?? DEFAULT_CUSTOM.padding,
  };
}

/** The custom look as the store takes it: a radius only with custom corners. */
export function customStyle(values: CustomValues): ButtonCustomStyle {
  const { background, text, corners, radius, font_size, padding } = values;
  return { background, text, corners, ...(corners === CUSTOM_CORNERS ? { radius } : {}), font_size, padding };
}

/** The icon the store keeps for a choice: none, the cube, or the image when there is one. */
export function buttonIcon({ icon, iconImage }: { icon: IconChoice; iconImage: string }): ButtonIcon | undefined {
  if (icon === buttonIconKindEnum['3d']) return { kind: icon };
  if (icon === buttonIconKindEnum2.image && iconImage) return { kind: icon, src: iconImage };
  return undefined;
}

/**
 * The style every Vizbl button shares: the look, the custom look's values and the merchant's own CSS.
 * The custom look's values stay while another look is chosen, so switching back keeps them.
 */
const lookShape = {
  look: z.enum(buttonStyleFormLookEnum),
  /** As wide as the place the theme gives the button, or as its text. */
  width: z.enum(buttonStyleFormWidthEnum),
  custom: customValues,
  /** The merchant's own CSS for the buttons; empty means none. Its length is the contract's, the rest is the server's to check. */
  css: buttonStyleFormSchema.unwrap().shape.css.unwrap(),
};

/** The shared style, edited in its own dialog. The custom look's colors must be colors the storefront takes. */
export const lookEditForm = z.object(lookShape).superRefine((values, ctx) => {
  if (values.look !== CUSTOM_LOOK) return;
  for (const key of CUSTOM_COLORS) if (!isColor(values.custom[key])) ctx.addIssue({ code: 'custom', path: ['custom', key], message: `${key} is not a color` });
});
export type LookEdit = z.infer<typeof lookEditForm>;

/**
 * What one Vizbl product's button has of its own in its dialog: its text and its icon. An uploaded image stays
 * in the values while another icon is chosen; only its own choice saves it. Whether shoppers see it is the row's
 * switch alone (VZ-2550), so no dialog writes it.
 */
const buttonEditShape = {
  label: buttonFormSchema.shape.label,
  icon: z.enum(ICON_CHOICES),
  iconImage: z.string(),
};
const buttonValues = z.object({ id: z.string(), ...buttonEditShape, visible: z.boolean() });

/** The buttons' settings: one style and one placement for all buttons (the placement null until chosen), text, icon and visibility per button. */
const buttonSettingsForm = z.object({
  look: z.object(lookShape),
  buttons: z.array(buttonValues),
  placement: placementForm.nullable(),
});
export type ButtonSettings = z.infer<typeof buttonSettingsForm>;

/** One button's own dialog. The image icon needs its image; other choices leave it be. */
export const buttonEditForm = z.object(buttonEditShape).superRefine((values, ctx) => {
  if (values.icon === buttonIconKindEnum2.image && !values.iconImage) ctx.addIssue({ code: 'custom', path: ['iconImage'], message: 'no image' });
});
export type ButtonEdit = z.infer<typeof buttonEditForm>;

/** A button's style as the store keeps it, in the shared style's shape. */
export function lookOf(button: VizblButton | undefined): LookEdit {
  return {
    look: button?.style.look ?? DEFAULT_LOOK,
    width: button?.style.width ?? DEFAULT_WIDTH,
    custom: customFrom(button?.style.custom),
    css: button?.style.css ?? '',
  };
}

/** The shared style is the first button's: a store whose buttons differ takes it for all of them when the style is saved. */
export function buttonSettings({ buttons, placement }: { buttons: VizblButton[]; placement: Placement | null }): ButtonSettings {
  return {
    look: lookOf(buttons[0]),
    buttons: buttons.map((button) => ({
      id: button.id,
      label: button.label,
      visible: button.status === 'active',
      icon: button.style.icon?.kind ?? NO_ICON,
      iconImage: button.style.icon?.kind === buttonIconKindEnum2.image ? button.style.icon.src : '',
    })),
    placement: placement && { mode: placement.mode, selector: placement.selector ?? '' },
  };
}

type ButtonSettingsChanges = {
  forms: { id: string; form: ButtonForm }[];
  placement: Placement | null;
};

/** The same once written: compared as the store would keep them. */
const sameStored = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Only what a dialog changed is written: a button's form (its own text and icon, its style) and the placement.
 * `restyled`: the style's own dialog was saved, so every button takes the shared style, also one whose style
 * differed; any other dialog keeps each button's style as stored. `placementChosen`: the placement's own dialog
 * was saved, which is the merchant's choice of it (VZ-2549), so it is written confirmed even when the place is the
 * one they had. Visibility is not here: the row's switch writes it alone.
 */
export function buttonSettingsChanges({
  buttons,
  placement,
  after,
  restyled = false,
  placementChosen = false,
}: {
  buttons: VizblButton[];
  placement: Placement | null;
  after: ButtonSettings;
  restyled?: boolean;
  placementChosen?: boolean;
}): ButtonSettingsChanges {
  const before = buttonSettings({ buttons, placement });
  const changes: ButtonSettingsChanges = { forms: [], placement: null };
  for (const next of after.buttons) {
    const button = buttons.find(({ id }) => id === next.id);
    const was = before.buttons.find(({ id }) => id === next.id);
    if (!button || !was) continue;
    // Each button is compared with its own stored style: the shared one replaces it only when the style was saved.
    const own = lookOf(button);
    const style = restyled ? after.look : own;
    // CSS of the merchant's own belongs to the custom look, like its colors: saving another look drops it. A save
    // that leaves the style alone keeps whatever CSS the button has, under any look.
    const css = !restyled ? own.css : style.look === CUSTOM_LOOK ? style.css.trim() : '';
    const label = next.label.trim();
    const custom = style.look === CUSTOM_LOOK && !sameStored(customStyle(style.custom), customStyle(own.custom));
    const icon = buttonIcon(next);
    const restyles = style.look !== own.look || style.width !== own.width || custom || css !== own.css;
    if (label !== was.label || restyles || !sameStored(icon, buttonIcon(was)))
      changes.forms.push({
        id: button.id,
        form: buttonFormWith({ button, label, look: style.look, custom: customStyle(style.custom), icon, width: style.width, css }),
      });
  }
  const next = after.placement;
  if (!next) return changes;
  const selector = next.mode === SELECTOR_MODE ? next.selector.trim() : '';
  const was = before.placement;
  const wasSelector = was?.mode === SELECTOR_MODE ? was.selector.trim() : '';
  const confirmed = placementChosen || placement?.confirmed;
  if (!was || next.mode !== was.mode || selector !== wasSelector || confirmed !== placement?.confirmed)
    changes.placement = storedPlacement({ placement: next, confirmed });
  return changes;
}
