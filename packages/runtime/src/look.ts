/**
 * How the storefront draws a button and the admin previews it: the filled look's default colors and
 * the 3D icon. No imports, so both can bundle this file.
 */

/**
 * The filled (primary) look's colors when the theme sets none: the brand's blue with white text, as
 * the brand's own widgets draw their buttons (Core AR's `--core-ar-widget-background`).
 */
export const PRIMARY_FILL = '#3556f0';
export const PRIMARY_TEXT = '#ffffff';

/** The 3D icon: an isometric cube in a 24-unit square, drawn as a 2-unit line in the text's color. */
export const CUBE_ICON = 'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10';
