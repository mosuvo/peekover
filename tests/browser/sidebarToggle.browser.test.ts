// 0.1.2 B4 — the collapsible file sidebar (the human's design, 2026-11-16: the toggle on the divider; approved
// 2026-11-18). Above FILES_OVERLAY_MAX a 32 px round button straddles the divider between the sidebar and the reading
// column, centred in the viewport; it folds the sidebar to a 20 px rail and back. "Hide files" / "Show files" (label
// and tooltip), aria-expanded, aria-controls the sidebar. The state is a settings-store row, written only on a press,
// shown in Stored data and cleared by Wipe (back to open). At FILES_OVERLAY_MAX and below nothing changes: the
// sidebar is the "Files" drawer and the stored state is ignored there. Hidden in print. Both engines.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { mountAppShell, type AppStore } from '../../src/app/appShell';
import type { FolderSource } from '../../src/app/folderSource';
import { DEFAULT_SETTINGS } from '../../src/settings/settings';
import { FILES_OVERLAY_MAX, TOOLBAR_CLASS } from '../../src/app/toolbar';
import { STATUS_LINE_CLASS } from '../../src/app/statusLine';
import { contrastRatio, NON_TEXT_BAR, parseColor } from './helpers/contrast';
import {
  buildStoredLines,
  describeStored,
  getSidebarHidden,
  setSidebarHidden,
  wipeAll,
  __resetConnectionForTest,
} from '../../src/app/store';
import { teardownEditorShell } from '../../src/render/editorView';
import { resetDiffRegistryForTest } from '../../src/render/diffRegistry';
import { resetThemeControlsForTest } from '../../src/theme/themeControl';
import { resetThemeHostsForTest } from '../../src/theme/themeRegistry';
import { resetWatchControlsForTest } from '../../src/watch/watchControl';
import { resetWatchRegistryForTest, stopWatch } from '../../src/watch/watchRegistry';

declare module 'vitest/internal/browser' {
  interface BrowserCommands {
    emulatePrintMedia(value: 'print' | 'screen' | null): Promise<void>;
  }
}

const TOGGLE = '.peekover-app__sidebar-toggle';
const RAIL = '.peekover-app__rail';
const PARA = 'Peekover renders the markdown your tools and agents write, on this device, with nothing sent anywhere. '.repeat(8);
const DOC = ['# Notes', '## One', PARA, '## Two', PARA, '## Three', PARA, '## Four', PARA, '## Five', PARA].join('\n\n');
// Enough files that the sidebar's list overflows and scrolls (its scrollbar must stay clear of the button).
const NAMES = ['notes.md', ...Array.from({ length: 40 }, (_, i) => `day-${String(i + 1).padStart(2, '0')}.md`)];

const source = (): FolderSource => ({
  name: 'docs',
  truncated: false,
  persistable: true,
  files: NAMES.map((name) => ({ path: name, name, read: async () => (name === 'notes.md' ? DOC : `# ${name}\n`) })),
});

interface Recorded {
  store: AppStore;
  writes: boolean[];
}
function memStore(theme: 'light' | 'dark', hidden: boolean | null = null): Recorded {
  const writes: boolean[] = [];
  let row = hidden;
  const store: AppStore = {
    putFolder: async () => undefined,
    deleteFolder: async () => undefined,
    putRecent: async () => undefined,
    getSettings: async () => ({ ...DEFAULT_SETTINGS, theme }),
    putSettings: async () => undefined,
    getSidebarHidden: async () => row ?? false,
    setSidebarHidden: async (h: boolean) => {
      writes.push(h);
      row = h;
    },
    wipeAll: async () => {
      row = null;
    },
    // The panel enables Wipe only when something is stored: report the sidebar row, as the real store does.
    describeStored: async () => ({
      folders: [],
      recents: [],
      pins: [],
      settings: null,
      snapshots: { count: 0, docs: 0, bytes: 0 },
      captureFlag: null,
      diagrams: { count: 0, bytes: 0 },
      guideShown: false,
      sidebarHidden: row,
      total: row === null ? 0 : 1,
      lines: buildStoredLines({
        folders: [], recents: [], pins: [], settings: null, snapshots: { count: 0, docs: 0, bytes: 0 }, captureFlag: null,
        diagrams: { count: 0, bytes: 0 }, guideShown: false, sidebarHidden: row, total: row === null ? 0 : 1,
      }),
    }),
  };
  return { store, writes };
}

async function until<T>(fn: () => T | null | undefined | false, what: string, ms = 10000): Promise<T> {
  const end = performance.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v as T;
    if (performance.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
const frames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i += 1) await new Promise((r) => requestAnimationFrame(() => r(null)));
};

let container: HTMLElement;
const containers: HTMLElement[] = [];
beforeEach(async () => {
  resetDiffRegistryForTest();
  resetWatchRegistryForTest();
  resetWatchControlsForTest();
  resetThemeHostsForTest();
  resetThemeControlsForTest();
  await wipeAll();
});
afterEach(async () => {
  stopWatch();
  await commands.emulatePrintMedia(null);
  for (const c of containers.splice(0)) {
    c.querySelectorAll<HTMLElement>('.peekover-app__reader__host').forEach(teardownEditorShell);
    c.remove();
  }
  __resetConnectionForTest();
  await page.viewport(414, 896);
});

const shell = (): HTMLElement => container.querySelector<HTMLElement>('.peekover-app')!;
const pane = (): HTMLElement => container.querySelector<HTMLElement>('.peekover-app__folders')!;
const paneScroll = (): HTMLElement => container.querySelector<HTMLElement>('.peekover-app__folders-content')!;
const reader = (): HTMLElement => container.querySelector<HTMLElement>('.peekover-app__reader')!;
const host = (): HTMLElement | null => container.querySelector<HTMLElement>('.peekover-app__reader__host');
const toggle = (): HTMLButtonElement | null => container.querySelector<HTMLButtonElement>(TOGGLE);
const rail = (): HTMLElement | null => container.querySelector<HTMLElement>(RAIL);
const shown = (el: Element | null | undefined): boolean => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none';
};
const treeItem = (name: string): HTMLElement | undefined =>
  [...container.querySelectorAll<HTMLElement>('[role="treeitem"][data-kind="file"]')].find((b) => b.textContent?.includes(name));

async function openApp(width: number, rec: Recorded): Promise<void> {
  await page.viewport(width, 820);
  container = document.createElement('div');
  document.body.appendChild(container);
  containers.push(container);
  const app = mountAppShell(container, { openFolder: async () => ({ ok: true, source: source() }), store: rec.store });
  await app.openFolder();
  const item = await until(() => treeItem('notes.md'), 'notes.md in the tree');
  if (width <= FILES_OVERLAY_MAX) {
    // At the drawer widths the tree lives behind "Files"; open the file through it, as a person does.
    container.querySelector<HTMLButtonElement>(`.${TOOLBAR_CLASS}__files-btn`)!.click();
  }
  item.click();
  await until(() => container.querySelector(`.${STATUS_LINE_CLASS}__file`)?.textContent === 'notes.md', 'notes.md open');
  await until(() => host()?.shadowRoot?.querySelector('.peekover-reader p'), 'the reading column');
  await frames();
}

describe('the sidebar toggle on the divider, above the drawer breakpoint', () => {
  for (const width of [1440, 1280, FILES_OVERLAY_MAX + 1]) {
    it(`${width} px: straddles the divider, centred, clear of the scrollbar; folds and unfolds; only a press writes`, async () => {
      const rec = memStore('light');
      await openApp(width, rec);
      const btn = await until(() => (shown(toggle()) ? toggle() : null), 'the toggle is shown');

      // The instrument first: the button is on the divider, at the viewport's centre.
      const b = btn.getBoundingClientRect();
      const divider = pane().getBoundingClientRect().right;
      expect(Math.abs((b.left + b.right) / 2 - divider), 'centred on the divider').toBeLessThanOrEqual(1.5);
      expect(Math.abs((b.top + b.bottom) / 2 - innerHeight / 2), 'centred in the viewport').toBeLessThanOrEqual(1.5);
      expect(Math.round(b.width)).toBe(32);
      expect(Math.round(b.height)).toBe(32);
      expect(paneScroll().scrollHeight, 'the file list overflows (the scrollbar case)').toBeGreaterThan(paneScroll().clientHeight);
      expect(paneScroll().getBoundingClientRect().right, 'the scroll box (and its scrollbar) ends before the button').toBeLessThanOrEqual(b.left + 0.5);
      expect(btn.getAttribute('aria-label')).toBe('Hide files');
      expect(btn.title).toBe('Hide files');
      expect(btn.getAttribute('aria-expanded')).toBe('true');
      expect(btn.getAttribute('aria-controls')).toBe(pane().id);
      expect(shown(rail())).toBe(false);
      expect(rec.writes, 'nothing is written on mount').toEqual([]);

      const readerBefore = reader().getBoundingClientRect().width;
      await userEvent.click(btn);
      await frames();
      expect(shell().getAttribute('data-sidebar')).toBe('collapsed');
      expect(shown(pane()), 'the sidebar is hidden').toBe(false);
      expect(Math.round(rail()!.getBoundingClientRect().width)).toBe(20);
      const c = btn.getBoundingClientRect();
      expect(Math.abs((c.left + c.right) / 2 - rail()!.getBoundingClientRect().right), 'on the rail edge').toBeLessThanOrEqual(1.5);
      expect(btn.getAttribute('aria-label')).toBe('Show files');
      expect(btn.title).toBe('Show files');
      expect(btn.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement, 'focus stays on the button').toBe(btn);
      expect(reader().getBoundingClientRect().width, 'the reading column takes the room').toBeGreaterThan(readerBefore + 150);

      await userEvent.click(btn);
      await frames();
      expect(shell().hasAttribute('data-sidebar')).toBe(false);
      expect(shown(pane())).toBe(true);
      expect(btn.getAttribute('aria-label')).toBe('Hide files');
      expect(rec.writes, 'each press writes once').toEqual([true, false]);
    }, 30000);
  }

  it('a stored "hidden" starts collapsed, with no write', async () => {
    const rec = memStore('light', true);
    await openApp(1440, rec);
    await until(() => shell().getAttribute('data-sidebar') === 'collapsed', 'collapsed from the store');
    expect(shown(pane())).toBe(false);
    expect(toggle()!.getAttribute('aria-label')).toBe('Show files');
    expect(rec.writes).toEqual([]);
  });

  it('keeps the reading place across a fold and an unfold', async () => {
    // readingAnchor's promise (as the diff view uses it): the heading at or just above the top of the view stays at the
    // same height, wherever the wider or narrower column moves it. At 1190 px the column's width changes, so without the
    // restore the heading moves (the ablation of keepReadingPlace turns this red).
    const rec = memStore('light');
    await openApp(FILES_OVERLAY_MAX + 1, rec);
    // Native scroll anchoring (overflow-anchor) would hold the heading by itself in both engines and hide the product's
    // own restore (measured: the ablation stayed green). Turned off here, so this test sees only keepReadingPlace.
    reader().style.overflowAnchor = 'none';
    const heading = (): HTMLElement =>
      [...host()!.shadowRoot!.querySelectorAll<HTMLElement>('h2')].find((h) => h.textContent === 'Four')!;
    const topIn = (): number => heading().getBoundingClientRect().top - reader().getBoundingClientRect().top;
    reader().scrollTop += topIn() + 8; // "Four" 8 px above the view's top: the heading being read
    await frames();
    const before = topIn();
    expect(Math.abs(before + 8)).toBeLessThanOrEqual(2);
    const width = (): number => host()!.shadowRoot!.querySelector<HTMLElement>('.peekover-reader p')!.getBoundingClientRect().width;
    const narrow = width();
    await userEvent.click(toggle()!);
    await frames();
    expect(width(), 'the column widened (the case the restore exists for)').toBeGreaterThan(narrow + 20);
    expect(Math.abs(topIn() - before), 'folded: the same heading at the same height').toBeLessThanOrEqual(2);
    await userEvent.click(toggle()!);
    await frames();
    expect(Math.abs(topIn() - before), 'unfolded: the same heading at the same height').toBeLessThanOrEqual(2);
  });

  for (const theme of ['light', 'dark'] as const) {
    it(`${theme}: the button's edge and chevron meet 3:1, open and folded, at rest and hovered`, async () => {
      await openApp(1440, memStore(theme));
      await until(() => host()?.getAttribute('data-theme') === theme, `data-theme=${theme}`);
      const btn = toggle()!;
      // The pointer away from the button first: a press in an earlier test leaves it where this button now is.
      await userEvent.hover(container.querySelector<HTMLElement>('.peekover-app__header')!);
      // The reading column is transparent: what the button sits on there is the shell's paper.
      const page = parseColor(getComputedStyle(shell()).backgroundColor);
      for (const state of ['open', 'collapsed']) {
        const side = parseColor(getComputedStyle(state === 'open' ? pane() : rail()!).backgroundColor);
        for (const pointer of ['rest', 'hover']) {
          if (pointer === 'hover') await userEvent.hover(btn);
          const cs = getComputedStyle(btn);
          const edge = parseColor(cs.borderTopColor);
          const face = parseColor(cs.backgroundColor);
          const chevron = parseColor(cs.color);
          const at = `${theme}, ${state}, ${pointer}`;
          expect(contrastRatio(chevron, face), `chevron on the button, ${at}`).toBeGreaterThanOrEqual(NON_TEXT_BAR);
          // The button's boundary is its edge or, hovered, its highlighter face: whichever stands out more.
          const bound = (bg: readonly number[]) => Math.max(contrastRatio(edge, bg), contrastRatio(face, bg));
          expect(bound(side), `boundary on the sidebar, ${at}`).toBeGreaterThanOrEqual(NON_TEXT_BAR);
          expect(bound(page), `boundary on the reading column, ${at}`).toBeGreaterThanOrEqual(NON_TEXT_BAR);
          if (pointer === 'rest') {
            expect(contrastRatio(edge, side), `the edge itself at rest, on the sidebar, ${at}`).toBeGreaterThanOrEqual(NON_TEXT_BAR);
            expect(contrastRatio(edge, page), `the edge itself at rest, on the reading column, ${at}`).toBeGreaterThanOrEqual(NON_TEXT_BAR);
          }
        }
        await userEvent.hover(container.querySelector<HTMLElement>('.peekover-app__header')!);
        if (state === 'open') {
          btn.click();
          await frames();
        }
      }
    });
  }

  it('is hidden in print, with the rail', async () => {
    await openApp(1440, memStore('light'));
    toggle()!.click();
    await frames();
    expect(shown(rail())).toBe(true);
    await commands.emulatePrintMedia('print');
    await frames();
    expect(getComputedStyle(toggle()!).display).toBe('none');
    expect(getComputedStyle(rail()!).display).toBe('none');
  });

  it('Wipe all data opens the sidebar again', async () => {
    const rec = memStore('light', true);
    await openApp(1440, rec);
    await until(() => shell().getAttribute('data-sidebar') === 'collapsed', 'collapsed from the store');
    container.querySelector<HTMLButtonElement>('.peekover-app__storage-toggle')!.click();
    (await until(() => container.querySelector<HTMLButtonElement>('.peekover-storage [data-wipe="start"]'), 'Wipe all data')).click();
    (await until(() => container.querySelector<HTMLButtonElement>('.peekover-storage [data-wipe="confirm"]'), 'confirm')).click();
    await until(() => !shell().hasAttribute('data-sidebar'), 'open after the wipe');
    expect(shown(pane())).toBe(true);
    expect(toggle()!.getAttribute('aria-label')).toBe('Hide files');
    expect(rec.writes, 'the wipe cleared the row; nothing re-wrote it').toEqual([]);
  });
});

describe('at the drawer breakpoint and below, nothing changes', () => {
  for (const width of [FILES_OVERLAY_MAX, 414]) {
    it(`${width} px: no toggle and no rail; a stored "hidden" is ignored, the Files drawer opens`, async () => {
      const rec = memStore('light', true);
      await openApp(width, rec);
      expect(shown(toggle())).toBe(false);
      expect(shown(rail())).toBe(false);
      const files = container.querySelector<HTMLButtonElement>(`.${TOOLBAR_CLASS}__files-btn`)!;
      if (shell().getAttribute('data-files') !== 'open') files.click();
      await until(() => shown(pane()), 'the drawer shows the sidebar');
      expect(rec.writes).toEqual([]);
    });
  }
});

describe('the stored row (real IndexedDB)', () => {
  it('is disclosed in Stored data, and Wipe clears it', async () => {
    expect((await describeStored()).sidebarHidden).toBeNull();
    expect(await getSidebarHidden()).toBe(false);
    await setSidebarHidden(true);
    const hidden = await describeStored();
    expect(hidden.sidebarHidden).toBe(true);
    // 0.1.2 (D6): the panel's note states "stays on this device" once; the line drops its own ending.
    expect(hidden.lines).toContain('The file sidebar is hidden.');
    await setSidebarHidden(false);
    const shownRow = await describeStored();
    expect(shownRow.lines).toContain('The file sidebar is shown.');
    expect(shownRow.total).toBe(1);
    await wipeAll();
    expect((await describeStored()).sidebarHidden).toBeNull();
    expect(await getSidebarHidden()).toBe(false);
  });
});
