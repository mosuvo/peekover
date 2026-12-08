// icons — the app page's drawn icons (0.1.2 UI text, D2 / D4; `specs/0.1.2-ui-text/mini.md`). Drawn for Peekover on a
// 24 px grid: a 1.75 stroke in `currentColor`, round caps and joins, so each icon takes its button's text colour in
// both themes. Built with `createElementNS` (the logo mark's `svgEl`): no icon font, no fetch, no markup parsed.
// Every icon is decorative (`aria-hidden`): the control that holds it carries the name, as visually hidden text.

import { svgEl } from '../theme/mark';

type Part = readonly [tag: 'path' | 'circle' | 'ellipse', attrs: Readonly<Record<string, string>>];

/** A filled part (no stroke), for the half disc and the dots. */
const FILL = { fill: 'currentColor', stroke: 'none' } as const;

/** The globe both network icons share: the outline, the equator and one meridian. */
const GLOBE: readonly Part[] = [
  ['circle', { cx: '12', cy: '12', r: '7.5' }],
  ['path', { d: 'M4.5 12h15' }],
  ['path', { d: 'M12 4.5c2 2.1 3 4.6 3 7.5s-1 5.4-3 7.5c-2-2.1-3-4.6-3-7.5s1-5.4 3-7.5z' }],
];

const ICONS = {
  /** A disc, its right half filled: light and dark. */
  appearance: [
    ['circle', { cx: '12', cy: '12', r: '8' }],
    ['path', { d: 'M12 4a8 8 0 0 1 0 16z', ...FILL }],
  ],
  /** A cylinder: what is kept. */
  storage: [
    ['ellipse', { cx: '12', cy: '6.5', rx: '7', ry: '2.5' }],
    ['path', { d: 'M5 6.5v11c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-11' }],
    ['path', { d: 'M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5' }],
  ],
  /** A tray with an arrow out of it. */
  export: [
    ['path', { d: 'M12 14.5V4' }],
    ['path', { d: 'M7.5 8.5 12 4l4.5 4.5' }],
    ['path', { d: 'M5 13.5v5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-5' }],
  ],
  /** A question mark in a circle. */
  guide: [
    ['circle', { cx: '12', cy: '12', r: '8.5' }],
    ['path', { d: 'M9.7 9.7a2.4 2.4 0 1 1 3.3 2.2c-.6.3-1 .8-1 1.5v.5' }],
    ['circle', { cx: '12', cy: '16.6', r: '.95', ...FILL }],
  ],
  /** The globe, struck through: nothing has left the page. */
  networkOff: [...GLOBE, ['path', { d: 'M4 4l16 16' }]],
  /** The globe: the page has used the network. */
  networkUsed: GLOBE,
} satisfies Record<string, readonly Part[]>;

export type IconName = keyof typeof ICONS;

/** One icon as a decorative inline svg, `size` px square, classed `cls`. */
export function buildIcon(doc: Document, name: IconName, cls: string, size = 18): SVGSVGElement {
  const svg = svgEl(doc, 'svg', {
    class: cls,
    viewBox: '0 0 24 24',
    width: String(size),
    height: String(size),
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.75',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  for (const [tag, attrs] of ICONS[name]) svg.append(svgEl(doc, tag, attrs));
  return svg;
}

/** Visually hidden text: still the control's accessible name, still in `textContent`, never painted. Class root
 *  `peekover-vh`; the shell's sheet carries the rule (`VISUALLY_HIDDEN_CSS`). */
export const VISUALLY_HIDDEN_CLASS = 'peekover-vh';

/** The standard clip pattern: one pixel, clipped, out of the flow. */
export const VISUALLY_HIDDEN_CSS = `.${VISUALLY_HIDDEN_CLASS}{position:absolute!important; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0 0 0 0); clip-path:inset(50%); white-space:nowrap; border:0}`;

/** A span of visually hidden text. */
export function hiddenText(doc: Document, text: string): HTMLSpanElement {
  const span = doc.createElement('span');
  span.className = VISUALLY_HIDDEN_CLASS;
  span.textContent = text;
  return span;
}

/** The tooltip on every `[data-tip]` under `scope`: the control's own words, ink on paper inverted, after a 0.4 s
 *  hover or at once on keyboard focus (`:focus-visible`, so a mouse click does not leave one standing). `below`
 *  drops it under the control (the toolbar), otherwise it rises above (the status line, at the window's foot). It
 *  never takes the pointer, and an open control (`aria-expanded="true"`) shows its panel instead. The host needs
 *  `position:relative`. With reduced motion there is no delay and no fade. */
export function tooltipCss(scope: string, below: boolean): string {
  const at = below ? 'top:calc(100% + 6px)' : 'bottom:calc(100% + 6px)';
  return `${scope} [data-tip]{position:relative}
${scope} [data-tip]::after{content:attr(data-tip); position:absolute; ${at}; right:0; z-index:8; padding:5px 8px; border-radius:6px;
  background:var(--ink); color:var(--paper); font:600 12px/1.2 var(--sans); letter-spacing:0; white-space:nowrap; pointer-events:none;
  opacity:0; visibility:hidden; transition:opacity .12s, visibility 0s .12s}
${scope} [data-tip]:hover::after{opacity:1; visibility:visible; transition:opacity .12s .4s, visibility 0s .4s}
${scope} [data-tip]:focus-visible::after{opacity:1; visibility:visible; transition:none}
${scope} [data-tip][aria-expanded="true"]::after{display:none}
@media (prefers-reduced-motion:reduce){${scope} [data-tip]::after,${scope} [data-tip]:hover::after{transition:none}}`;
}

/** Give `control` an icon and its name as hidden text, and the same words as its tooltip (`data-tip`, drawn by
 *  the toolbar's sheet on hover and keyboard focus). Replaces the control's children. */
export function iconLabel(control: HTMLElement, name: IconName, label: string, iconCls: string): void {
  const doc = control.ownerDocument;
  control.replaceChildren(buildIcon(doc, name, iconCls), hiddenText(doc, label));
  control.dataset.tip = label;
}
