// sidebarToggle — the app page's file-sidebar fold (0.1.2 B4; the human's design, 2026-11-16; prototype approved
// 2026-11-18, `.local/proto-0.1.2/shoot-toggle.mjs`, the plan page's "Toggle (new)").
//
// Above FILES_OVERLAY_MAX, while a folder is open, a 32 px round button straddles the divider between the sidebar and
// the reading column, centred in the viewport and fixed while either pane scrolls: ‹ "Hide files" folds the sidebar to
// a 20 px rail, and the same button, now › "Show files", sits on the rail's edge. At FILES_OVERLAY_MAX and below it is
// not shown and the sidebar is the "Files" drawer, unchanged; the folded state is kept but ignored there (not reset),
// because every rule that applies it sits inside the wide media query. Print hides both.
//
// THE SCROLLBAR. For the button not to sit over the sidebar's scrollbar, the sidebar's scrolling moves into its inner
// box (`__folders-content`), which ends 17 px before the divider; the button's left half (16 px) covers only that strip.
// The sidebar keeps its 228 px, so the reading column is the width it was.
//
// Colours are tokens: the face is the paper, the edge `--muted` (3:1 or more on the sidebar and the reading column in
// both themes: measured on the prototype, asserted in sidebarToggle.browser.test.ts), hover the highlighter with the
// fixed ink `--logo-ink` (the highlighter is light in both themes), focus a 2 px ink ring 3 px out.
//
// The chevron is drawn with DOM calls (no HTML parsing). This module owns the element and its CSS; appShell owns the
// state (the stored row, Wipe, the reading place) and passes a press handler.

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The button's names: its `aria-label` and its tooltip (D5, approved 2026-11-16). */
export const SIDEBAR_LABELS = { hide: 'Hide files', show: 'Show files' } as const;

/** The two chevron paths: ‹ while the sidebar is shown, › while it is folded. */
const CHEVRON = { open: 'M10 3.5 5.5 8 10 12.5', collapsed: 'M6 3.5 10.5 8 6 12.5' } as const;

/** The sidebar's width and the rail's (px); the button's centre sits on whichever edge is showing. */
const SIDEBAR_PX = 228;
const RAIL_PX = 20;
const BUTTON_PX = 32;
/** The strip at the sidebar's right edge that the scroll box leaves free for the button's half. */
const STRIP_PX = BUTTON_PX / 2 + 1;

/** The CSS, for the shell's sheet. No comments inside the literal: they would ship (AGENTS.md). */
export function sidebarToggleCss(shell: string, overlayMax: number): string {
  const s = `.${shell}`;
  return `
${s}__rail,${s}__sidebar-toggle{display:none}
@media screen and (min-width:${overlayMax + 1}px){
  ${s}[data-folder] ${s}__folders{overflow:hidden; display:flex; flex-direction:column; padding:0}
  ${s}[data-folder] ${s}__folders-content{flex:1 1 auto; min-height:0; overflow:auto; scrollbar-color:var(--faint) transparent;
    padding:22px 4px 22px 12px; margin-right:${STRIP_PX}px}
  ${s}[data-folder][data-sidebar="collapsed"] ${s}__folders{display:none}
  ${s}[data-folder][data-sidebar="collapsed"] ${s}__rail{display:block; flex:0 0 ${RAIL_PX}px; border-right:1px solid var(--line); background:var(--paper)}
  ${s}[data-folder] ${s}__sidebar-toggle{display:grid; place-items:center; position:fixed; z-index:6; top:50%;
    left:${SIDEBAR_PX - BUTTON_PX / 2}px; transform:translateY(-50%); width:${BUTTON_PX}px; height:${BUTTON_PX}px; padding:0; margin:0;
    border-radius:50%; cursor:pointer; background:var(--paper); color:var(--ink); border:1.5px solid var(--muted);
    box-shadow:0 1px 4px color-mix(in srgb,var(--logo-ink) 14%,transparent)}
  ${s}[data-folder][data-sidebar="collapsed"] ${s}__sidebar-toggle{left:${RAIL_PX - BUTTON_PX / 2}px}
  ${s} ${s}__sidebar-toggle:hover{background:var(--hl); color:var(--logo-ink); border-color:var(--logo-ink)}
  ${s} ${s}__sidebar-toggle:focus-visible{outline:2px solid var(--ink); outline-offset:3px; border-radius:50%}
}
@media print{${s}__rail,${s}__sidebar-toggle{display:none!important}}
`;
}

export interface SidebarToggle {
  /** The round button. Append it inside the shell (it is fixed, so its place in the tree does not move it). */
  button: HTMLButtonElement;
  /** The 20 px rail shown while folded. Place it just before the sidebar, in the body's row. */
  rail: HTMLElement;
  /** Show the state on the shell and the button. Writes nothing; the caller persists. */
  set(collapsed: boolean): void;
  collapsed(): boolean;
}

/**
 * Build the toggle for `shell` (the element whose `data-sidebar` it sets), controlling `sidebar`. A press calls
 * `onPress(next)`; the caller applies it (through {@link SidebarToggle.set}) and stores it. Focus stays on the button,
 * which is the same element in both states.
 */
export function createSidebarToggle(
  doc: Document,
  opts: { shell: HTMLElement; shellClass: string; sidebar: HTMLElement; onPress: (collapsed: boolean) => void },
): SidebarToggle {
  const { shell, shellClass, sidebar, onPress } = opts;

  const button = doc.createElement('button');
  button.type = 'button';
  button.className = `${shellClass}__sidebar-toggle`;
  button.setAttribute('aria-controls', sidebar.id);

  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2.4');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  button.append(svg);

  const rail = doc.createElement('div');
  rail.className = `${shellClass}__rail`;

  const collapsed = (): boolean => shell.getAttribute('data-sidebar') === 'collapsed';
  const set = (next: boolean): void => {
    if (next) shell.setAttribute('data-sidebar', 'collapsed');
    else shell.removeAttribute('data-sidebar');
    const label = next ? SIDEBAR_LABELS.show : SIDEBAR_LABELS.hide;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('aria-expanded', String(!next));
    path.setAttribute('d', next ? CHEVRON.collapsed : CHEVRON.open);
  };
  set(false);
  button.addEventListener('click', () => onPress(!collapsed()));

  return { button, rail, set, collapsed };
}
