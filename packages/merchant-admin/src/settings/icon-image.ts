import { buttonIconSchema } from '@vizbl/admin-api/generated/zod/buttonIconSchema';

/** The icon's side in pixels: sharp at the button's text size on a dense screen, small to store. */
const ICON_PX = 64;
/** The file types a merchant may pick; the browser draws each of them into the icon. */
export const ICON_FILE_TYPES = 'image/png,image/jpeg,image/webp,image/svg+xml';

/** Why an image could not become an icon. */
export type IconImageProblem = 'unreadable' | 'tooDetailed';

/**
 * An image of the merchant's own as the icon the store keeps: drawn into a 64-pixel square, centered
 * and whole, as a PNG data URL. Redrawing makes any picture a plain PNG (an SVG's scripts and links
 * never reach the store) and keeps it small. Too detailed for the contract's limit, it is refused.
 */
export async function iconFromFile(file: File): Promise<{ src: string } | { problem: IconImageProblem }> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = ICON_PX;
    canvas.height = ICON_PX;
    const context = canvas.getContext('2d');
    if (!context) return { problem: 'unreadable' };
    // An SVG without its own size draws at the square's.
    const width = image.naturalWidth || ICON_PX;
    const height = image.naturalHeight || ICON_PX;
    const scale = Math.min(ICON_PX / width, ICON_PX / height);
    context.drawImage(image, (ICON_PX - width * scale) / 2, (ICON_PX - height * scale) / 2, width * scale, height * scale);
    const src = canvas.toDataURL('image/png');
    return buttonIconSchema.safeParse({ kind: 'image', src }).success ? { src } : { problem: 'tooDetailed' };
  } catch (error) {
    // A file the browser cannot decode as an image (EncodingError), or one it refuses to read back from the canvas (SecurityError).
    if (error instanceof DOMException) return { problem: 'unreadable' };
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
}
