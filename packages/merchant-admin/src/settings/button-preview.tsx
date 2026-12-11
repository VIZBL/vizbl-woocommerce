import type { ButtonCustomStyleCornersEnumKey } from '@vizbl/admin-api/generated/types/ButtonCustomStyle';
import type { ButtonIcon } from '@vizbl/admin-api/generated/types/ButtonIcon';
import type { ButtonStyleFormLookEnumKey, ButtonStyleFormWidthEnumKey } from '@vizbl/admin-api/generated/types/ButtonStyleForm';
import { CUBE_ICON, PRIMARY_FILL, PRIMARY_TEXT } from '@vizbl/runtime/look';
import { ImageIcon } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { ICON } from '../icons';
import { useBrand } from '../shop';
import type { CustomValues, PlacementPosition } from './button-form';

export type PreviewButton = {
  id: string;
  label: string;
  look: ButtonStyleFormLookEnumKey;
  custom: CustomValues;
  icon: ButtonIcon | undefined;
  visible: boolean;
  width: ButtonStyleFormWidthEnumKey;
  /** The merchant's own CSS: edited beside the preview, drawn only on the storefront. */
  css: string;
};

/** A change of position moves the buttons where they go, the spring for contextual changes; off under reduced motion. */
const MOVE = { type: 'spring', duration: 0.35, bounce: 0 } as const;

/**
 * The merchant's text, style and width, in the theme's place for them. The filled look takes the
 * colors the storefront gives it by default (the brand's), the custom look the merchant's own; the
 * outlined and underlined looks take the text's color, as on the storefront.
 */
const LOOK = {
  primary: 'h-8 rounded-md px-3 font-semibold',
  secondary: 'h-8 rounded-md border border-foreground/40 px-3 font-semibold text-foreground',
  link: 'h-6 px-0.5 font-medium text-foreground underline underline-offset-2',
  custom: 'min-h-8 font-semibold',
} satisfies Record<ButtonStyleFormLookEnumKey, string>;
/** The custom look's preset corners at this scale; custom ones take their radius. */
const CORNERS = { square: 'rounded-none', rounded: 'rounded-md', pill: 'rounded-full', custom: '' } satisfies Record<ButtonCustomStyleCornersEnumKey, string>;
/** The preview draws the storefront at three quarters: a 44-pixel button is 33 here, a 16-pixel text 12. */
const SCALE = 0.75;
const px = (value: number) => `${value * SCALE}px`;

/** The icon before the text, as the storefront draws it: the same cube, or the merchant's image. */
export function FaceIcon({ icon }: { icon: ButtonIcon | undefined }) {
  if (icon?.kind === 'image') return <img src={icon.src} alt="" className="size-[1.15em] shrink-0 object-contain" />;
  if (icon?.kind !== '3d') return null;
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[1.15em] shrink-0 fill-none stroke-current stroke-2">
      <path d={CUBE_ICON} />
    </svg>
  );
}

/**
 * One button as shoppers see it, drawn the preview's neutral way: its text in its style. A grid ellipsizes
 * nothing, so the text has a box of its own that ends a long label with an ellipsis.
 */
export function ButtonFace({
  label,
  look,
  custom,
  icon,
  className,
}: {
  label: string;
  look: ButtonStyleFormLookEnumKey;
  custom: CustomValues;
  icon: ButtonIcon | undefined;
  className?: string;
}) {
  const own = look === 'custom';
  // The filled look in the colors the storefront gives it when the theme sets none.
  const filled = look === 'primary' ? { backgroundColor: PRIMARY_FILL, color: PRIMARY_TEXT } : undefined;
  return (
    <span
      className={cn('grid min-w-0 place-items-center text-xs', LOOK[look], own && CORNERS[custom.corners], className)}
      // The merchant's own colors and sizes, as they set them: a color still being typed leaves the last one drawn.
      style={
        own
          ? {
              backgroundColor: custom.background,
              color: custom.text,
              fontSize: px(custom.font_size),
              padding: `${px(custom.padding.y)} ${px(custom.padding.x)}`,
              ...(custom.corners === 'custom' ? { borderRadius: px(custom.radius) } : {}),
            }
          : filled
      }
    >
      <span className="flex max-w-full min-w-0 items-center gap-[0.5em]">
        <FaceIcon icon={icon} />
        <span className="truncate">{label.trim() || ' '}</span>
      </span>
    </span>
  );
}

/**
 * The button on the page, or a sample of one when no button shows yet. One element moves between the
 * three places; the dashed outline marks what the merchant sets here.
 */
function PlacedButton({ button, floating }: { button: PreviewButton | undefined; floating: boolean }) {
  const { t } = useTranslation();
  const brand = useBrand();
  return (
    <motion.div layoutId="preview-buttons" layout transition={MOVE} className="grid rounded-lg outline-1 outline-offset-4 outline-primary/60 outline-dashed">
      {button ? (
        <ButtonFace
          label={button.label}
          look={button.look}
          custom={button.custom}
          icon={button.icon}
          className={cn(
            button.width === 'full' && !floating ? 'w-full' : 'w-fit justify-self-start',
            !button.visible && 'opacity-40',
            // A floating button is a pill unless its own corners say otherwise.
            floating && button.look !== 'link' && 'shadow-md',
            floating && button.look !== 'link' && button.look !== 'custom' && 'rounded-full',
            floating && 'justify-self-end bg-background',
          )}
        />
      ) : (
        <span className="grid h-8 place-items-center rounded-md px-3 text-xs text-muted-foreground">{t('settings.preview.sample', { brand })}</span>
      )}
    </motion.div>
  );
}

/**
 * A product page in miniature: where a button lands and how it reads, as the merchant edits it. One
 * button, as a product page shows: each widget has its own products. A hidden button is drawn faded,
 * so the one being edited still shows its text and style.
 */
export function ButtonPreview({ button, position }: { button: PreviewButton | undefined; position: PlacementPosition }) {
  const { t } = useTranslation();
  const brand = useBrand();
  const group = <PlacedButton button={button} floating={position === 'floating'} />;
  const caption = useId();
  return (
    <figure aria-labelledby={caption} className="grid content-start gap-2">
      <figcaption id={caption} className="text-caption font-medium text-muted-foreground">
        {t('settings.preview.title')}
      </figcaption>
      <MotionConfig reducedMotion="user">
        {/* The same values as the form beside it, drawn: hidden from assistive technology, which reads the form. */}
        <div
          aria-hidden="true"
          className={cn(
            // Concentric with the image inside: its radius plus the frame's padding.
            'relative overflow-hidden rounded-[calc(var(--radius-lg)+--spacing(3))] bg-background p-3 ring-1 ring-foreground/10',
            position === 'floating' && 'pb-14',
          )}
        >
          {/* Wide and short, so the preview stays about as tall as the form beside it. */}
          <div className="grid aspect-[2/1] place-items-center rounded-lg bg-muted text-muted-foreground/60">
            <ImageIcon {...ICON} size={24} />
          </div>
          <div className="mt-3 grid gap-1.5">
            <div className="h-2.5 w-3/4 rounded-full bg-foreground/15" />
            <div className="h-2 w-1/3 rounded-full bg-foreground/10" />
          </div>
          {/* Under the price, above Add to cart. */}
          {position === 'price' ? <div className="mt-3">{group}</div> : null}
          {/* The theme's own button is context: it recedes, so the merchant's button is the one dark shape. */}
          <div className="mt-3 grid h-8 place-items-center rounded-md bg-foreground/10 text-xs font-semibold text-foreground/50">
            {t('settings.preview.addToCart')}
          </div>
          {position === 'after' ? <div className="mt-2.5">{group}</div> : null}
          <div className="mt-3 grid gap-1.5">
            <div className="h-2 w-full rounded-full bg-foreground/10" />
            <div className="h-2 w-2/3 rounded-full bg-foreground/10" />
          </div>
          {position === 'floating' ? <div className="absolute end-3 bottom-3 max-w-[75%]">{group}</div> : null}
        </div>
        {/*
          A theme block goes where the merchant puts it in the theme editor, which the app does not know: the
          preview draws it off the page, not next to Add to cart (VZ-2779).
        */}
        {position === 'block' ? (
          <div className="grid gap-2">
            {group}
            <p className="text-caption text-muted-foreground text-pretty">{t('settings.preview.blockWhere', { brand })}</p>
          </div>
        ) : null}
      </MotionConfig>
      <p className="text-caption text-muted-foreground text-pretty">{t('settings.preview.note')}</p>
    </figure>
  );
}
