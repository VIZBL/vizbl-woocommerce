import type { ButtonCustomStyle } from '@vizbl/admin-api/generated/types/ButtonCustomStyle';
import type { ButtonForm } from '@vizbl/admin-api/generated/types/ButtonForm';
import type { ButtonIcon } from '@vizbl/admin-api/generated/types/ButtonIcon';
import type { ButtonStyleLookEnumKey, ButtonStyleWidthEnumKey } from '@vizbl/admin-api/generated/types/ButtonStyle';
import type { ListButtons200 } from '@vizbl/admin-api/generated/types/Buttons/ListButtons';
import type { ListedButton } from '@vizbl/admin-api/generated/types/ListedButton';

type VizblAction = Extract<ListedButton['action'], { type: 'vizbl' }>;
export type VizblWidget = VizblAction['widget'];
/** The merchant manages only buttons that open a Vizbl widget; other action types stay out of these screens. */
export type VizblButton = ListedButton & { action: VizblAction };

function isVizblButton(button: ListedButton): button is VizblButton {
  return button.action.type === 'vizbl';
}

/** A `select` for the buttons query; module-level, so the selected list keeps its identity between renders. */
export const selectVizblButtons = ({ items }: ListButtons200): VizblButton[] => items.filter(isVizblButton);

/**
 * The editor form that saves a button with a new text, style, width and CSS and everything else as stored.
 * The widget key is filled in by the server from the shop's settings, so the form leaves it out.
 */
export function buttonFormWith({
  button,
  label,
  look,
  custom,
  icon,
  width,
  css,
}: {
  button: VizblButton;
  label: string;
  look: ButtonStyleLookEnumKey;
  custom: ButtonCustomStyle;
  icon: ButtonIcon | undefined;
  width: ButtonStyleWidthEnumKey;
  css: string;
}): ButtonForm {
  const { type, widget, mode, product_type, units, language } = button.action;
  const { collections, tags, product_types } = button.rule;
  return {
    name: button.name,
    label,
    action: { type, widget, mode, product_type, units, language },
    rule: { collections, tags, product_types },
    // The custom look's colors go only with that look; the server drops them from any other. No CSS is saved as none.
    style: { look, ...(look === 'custom' ? { custom } : {}), ...(icon ? { icon } : {}), width, ...(css ? { css } : {}) },
  };
}
