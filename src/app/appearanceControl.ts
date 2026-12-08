// appearanceControl — the app page's one Appearance control (0.1.2 UI text, D1; `specs/0.1.2-ui-text/mini.md`,
// approved 2026-12-08). It replaces two toolbar pills, "Theme: Auto" (a cycle) and "Code theme: …" (a list), with
// one icon button and one panel that holds both:
//   • Theme — Auto · Light · Dark as three pressed-state buttons: a choice, not a cycle. A choice is
//     `chooseThemeSetting`, the same apply-then-save step the tab reader's Theme pill makes (themeControl.ts).
//   • Code theme — `buildCodeThemeControl({ inline: true })`: the same list, always shown here, the same
//     persist-then-repaint.
// The panel drops from its button. Escape closes it and returns focus to the button; a press outside closes it;
// the button toggles it. It is a non-modal group in the page's tab order, right after its button. The tab reader
// keeps its own Theme pill: the content script never imports this module.

import { iconLabel } from './icons';
import { buildCodeThemeControl } from '../theme/codeThemeControl';
import { chooseThemeSetting, THEME_CYCLE, THEME_LABELS } from '../theme/themeControl';
import { currentThemeSetting, onThemeSettingChange } from '../theme/reader';
import type { ThemeSetting } from '../settings/settings';

/** Class root: `${APPEARANCE_CLASS}__toggle`, `__panel`, `__label`, `__themes`. */
export const APPEARANCE_CLASS = 'peekover-appearance';
const C = APPEARANCE_CLASS;

/** The control's name and tooltip. */
export const APPEARANCE_LABEL = 'Appearance';

let count = 0;

/** The panel's sheet. Rationale lives here, not in the literal (its comments would ship): the panel anchors to its
 *  wrapper's right edge, as the Export panel does; its width is capped by the window so it never leaves the page at
 *  414 px, and its height by the window so the panel scrolls (its parts never shrink to fit: a scrolling flex
 *  column would otherwise squeeze the Theme row to nothing once the code-theme list overflows). The list's own popover rules
 *  (appShell's `.peekover-code-theme-picker`) are undone for the inline list. */
export function appearanceCss(): string {
  return `
.${C}{position:relative; display:inline-flex}
.${C}__panel{position:absolute; top:calc(100% + 6px); right:0; z-index:7; box-sizing:border-box; width:min(280px, calc(100vw - 1.5rem));
  max-height:min(70vh, calc(100vh - 5rem)); overflow:auto; scrollbar-color:var(--faint) transparent; padding:10px;
  background:var(--paper); border:1px solid var(--line); border-radius:12px; box-shadow:var(--shadow);
  display:flex; flex-direction:column; gap:6px; text-align:left}
.${C}__panel[hidden]{display:none}
.${C}__panel > *{flex:none}
.${C}__label{margin:4px 4px 2px; font:700 11px/1.3 var(--sans); letter-spacing:.06em; text-transform:uppercase; color:var(--muted)}
.${C}__themes{display:flex; border:1px solid var(--line); border-radius:8px; overflow:hidden; background:var(--panel)}
.${C}__themes button{flex:1; font:600 12.5px/1 var(--sans); color:var(--muted); background:none; border:0; padding:8px 6px; cursor:pointer}
.${C}__themes button[aria-pressed="true"]{background:var(--ink); color:var(--paper)}
.${C}__themes button:focus-visible{outline:2px solid var(--ink); outline-offset:-2px}
.${C}__panel .peekover-code-theme-picker{position:static; margin:0; width:auto; max-width:none; max-height:none; overflow:visible;
  border:0; border-radius:0; box-shadow:none; padding:0; background:none}
`;
}

export interface AppearanceControl {
  /** The wrapper the toolbar places. */
  readonly element: HTMLElement;
  /** The icon button (the toolbar's trigger). */
  readonly toggle: HTMLButtonElement;
}

export function buildAppearanceControl(doc: Document): AppearanceControl {
  const id = `${C}-${(count += 1)}`;
  const element = doc.createElement('div');
  element.className = C;

  const toggle = doc.createElement('button');
  toggle.type = 'button';
  toggle.className = `${C}__toggle`;
  iconLabel(toggle, 'appearance', APPEARANCE_LABEL, 'peekover-toolbar__icon');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', `${id}-panel`);

  const panel = doc.createElement('div');
  panel.className = `${C}__panel`;
  panel.id = `${id}-panel`;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', APPEARANCE_LABEL);
  panel.hidden = true;

  const label = (text: string, labelId: string): HTMLElement => {
    const p = doc.createElement('p');
    p.className = `${C}__label`;
    p.id = labelId;
    p.textContent = text;
    return p;
  };

  const themes = doc.createElement('div');
  themes.className = `${C}__themes`;
  themes.setAttribute('role', 'group');
  themes.setAttribute('aria-labelledby', `${id}-theme`);
  const themeButtons = THEME_CYCLE.map((setting) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.dataset.theme = setting;
    b.textContent = THEME_LABELS[setting];
    b.addEventListener('click', () => chooseThemeSetting(setting));
    themes.append(b);
    return b;
  });
  const showTheme = (setting: ThemeSetting): void => {
    for (const b of themeButtons) b.setAttribute('aria-pressed', String(b.dataset.theme === setting));
  };
  showTheme(currentThemeSetting());
  onThemeSettingChange(showTheme);

  panel.append(label('Theme', `${id}-theme`), themes, label('Code theme', `${id}-code`), buildCodeThemeControl({ inline: true }));
  element.append(toggle, panel);

  const close = (returnFocus: boolean): void => {
    if (panel.hidden) return;
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) toggle.focus();
  };
  toggle.addEventListener('click', () => {
    if (!panel.hidden) return close(false);
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
  });
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  });
  doc.addEventListener('pointerdown', (event) => {
    const target = event.target as Node | null;
    if (target && !element.contains(target)) close(false);
  });

  return { element, toggle };
}
