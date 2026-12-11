/** The ratio WCAG 2.2 asks of text against its background (1.4.3, AA). */
export const TEXT_CONTRAST = 4.5;

const CHANNEL_SCALE = 255;
/** sRGB to linear light, per channel (WCAG 2 relative luminance). */
const linear = (channel: number) => {
  const c = channel / CHANNEL_SCALE;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => linear(Number.parseInt(hex.slice(at, at + 2), 16)));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** The WCAG 2 contrast ratio of two #rrggbb colors, from 1 to 21. */
export function contrastRatio({ foreground, background }: { foreground: string; background: string }) {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}
