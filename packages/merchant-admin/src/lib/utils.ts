import { createCn } from 'cn/config';

/**
 * shadcn's class merge, told about the theme's own text sizes (`--text-*` roles in theme.css):
 * without them `text-caption` reads as a color and a later one drops `text-muted-foreground`.
 * The components import `cn` from here instead of the `cn` package they ship with; keep that import
 * when a component is updated with `shadcn add --overwrite`.
 */
export const cn = createCn({ extend: { classGroups: { 'font-size': [{ text: ['caption', 'heading', 'title', 'display'] }] } } });
