import { ExternalLinkIcon } from 'lucide-react';
import { ICON } from './icons';

/**
 * The arrow at the end of a link that leaves the admin. Its square fills the drawing to the edge,
 * where a chevron keeps a margin, so it stands off the text by 4px more than the button's gap: 8px
 * between a 16px icon and its label.
 */
export function ExternalLinkGlyph() {
  return <ExternalLinkIcon {...ICON} data-icon="inline-end" className="ms-1" />;
}
