// Task 1.3 — the PURE transparency-line logic (`buildStoredLines`). No engine: it is a pure
// function over plain arrays + the settings flag, so it lives in the fast unit project (no
// jsdom pragma — it never touches IndexedDB). The engine round-trip (wipeAll clears settings,
// describeStored reads the settings row) is proven separately in the real-engine browser
// project (settingsStore.browser.test.ts) — the retro-honest split: pure logic unit-tested,
// jsdom-blind storage proven in a real engine.

import { describe, it, expect } from 'vitest';
import {
  buildStoredLines,
  SCHEMA,
  STORES,
  DB_VERSION,
  DEFAULT_SETTINGS,
  type StoredFolderInfo,
  type RecentRecord,
  type PinRecord,
  type Settings,
} from './store';

const folder = (over: Partial<StoredFolderInfo> = {}): StoredFolderInfo => ({
  id: 'f1',
  name: 'notes',
  persisted: false,
  addedAt: 1,
  lastOpenedAt: 2,
  ...over,
});
const recent = (): RecentRecord => ({ id: 'r1', folderId: 'f1', path: 'a.md', name: 'a.md', openedAt: 3 });
const pin = (): PinRecord => ({ id: 'p1', kind: 'file', folderId: 'f1', path: 'a.md', name: 'a.md', pinnedAt: 4 });

const SETTINGS_LINE = /display settings/i;
// 006 task 1.4 re-scoped the settings line: the "no file contents" fragment (part of the now-false
// store-wide claim) was dropped; it still discloses the on-device home.
const ON_DEVICE = /stored on-device/i;
const NOTHING = /Nothing stored/i;

function lines(over: {
  folders?: StoredFolderInfo[];
  recents?: RecentRecord[];
  pins?: PinRecord[];
  settings?: Settings | null;
  snapshots?: { count: number; docs: number; bytes: number };
  captureFlag?: boolean | null;
  diagrams?: { count: number; bytes: number };
  guideShown?: boolean;
  sidebarHidden?: boolean | null;
}): string[] {
  const folders = over.folders ?? [];
  const recents = over.recents ?? [];
  const pins = over.pins ?? [];
  const settings = over.settings ?? null;
  const snapshots = over.snapshots ?? { count: 0, docs: 0, bytes: 0 };
  const captureFlag = over.captureFlag ?? null;
  const diagrams = over.diagrams ?? { count: 0, bytes: 0 };
  const guideShown = over.guideShown ?? false;
  const sidebarHidden = over.sidebarHidden ?? null;
  const total =
    folders.length +
    recents.length +
    pins.length +
    (settings ? 1 : 0) +
    snapshots.count +
    (captureFlag !== null ? 1 : 0) +
    diagrams.count +
    (guideShown ? 1 : 0) +
    (sidebarHidden !== null ? 1 : 0);
  return buildStoredLines({ folders, recents, pins, settings, snapshots, captureFlag, diagrams, guideShown, sidebarHidden, total });
}

// Task 1.1 — the SCHEMA shape at the bumped DB_VERSION. Pure constant assertions (no engine):
// the real v2→v3 upgrade preserving existing rows is proven in the browser project
// (idbVersionchange.browser.test.ts), which reads this same exported SCHEMA.
describe('SCHEMA — two snapshot stores (task 1.1)', () => {
  it('adds `snapshotMeta` (keyPath docId) and `snapshots` (keyPath id)', () => {
    expect(SCHEMA.stores).toEqual(
      expect.arrayContaining([
        { name: 'snapshotMeta', keyPath: 'docId' },
        { name: 'snapshots', keyPath: 'id' },
      ]),
    );
  });

  it('still carries the four pre-existing stores (additive — nothing dropped or renamed)', () => {
    expect(SCHEMA.stores.map((s) => s.name)).toEqual(
      expect.arrayContaining([STORES.folders, STORES.recents, STORES.pins, STORES.settings]),
    );
  });
});

// Task 4.2 — the DB_VERSION 3→4 schema bump: two diagram-cache stores, added EMPTY (this task
// STORES NOTHING; the cache is wired in 4.3). Constant assertions only — that the SIX existing
// stores' ROWS survive the bump is the jsdom-blind half, proven on real engines in
// idbVersionchange.browser.test.ts, which reads this same exported SCHEMA.
describe('SCHEMA — DB_VERSION 4, two new diagram stores (task 4.2)', () => {
  it('declares version 4, matching DB_VERSION', () => {
    expect(SCHEMA.version).toBe(4);
    expect(SCHEMA.version).toBe(DB_VERSION);
  });

  // Both keyPath 'key' — D-3's composite key is a single STRING (hash+SEP+theme+SEP+engine),
  // never a compound key, which idbCore.ts:5-9 puts behind the STOP signal.
  it('adds `diagramMeta` (keyPath key) and `diagrams` (keyPath key)', () => {
    expect(SCHEMA.stores).toEqual(
      expect.arrayContaining([
        { name: 'diagramMeta', keyPath: 'key' },
        { name: 'diagrams', keyPath: 'key' },
      ]),
    );
  });

  // D-2: two stores, not one. Meta and body are SEPARATE object stores so describeStored()'s
  // whole-store getAll over diagramMeta never materialises an SVG.
  it('keeps meta and body as two separate stores (D-2)', () => {
    expect(STORES.diagramMeta).not.toBe(STORES.diagrams);
    const names = SCHEMA.stores.map((s) => s.name);
    expect(names).toContain(STORES.diagramMeta);
    expect(names).toContain(STORES.diagrams);
  });

  // Additive-by-name: the bump adds exactly two names and drops/renames none. Asserted as the
  // FULL list (not arrayContaining) so a dropped or renamed store reds here too.
  it('is purely additive — all six pre-4.2 stores still present, eight in total', () => {
    expect(SCHEMA.stores.map((s) => s.name)).toEqual([
      STORES.folders,
      STORES.recents,
      STORES.pins,
      STORES.settings,
      STORES.snapshotMeta,
      STORES.snapshots,
      STORES.diagramMeta,
      STORES.diagrams,
    ]);
  });
});

describe('buildStoredLines — settings line (task 1.3)', () => {
  it('emits the settings line when a settings row exists', () => {
    const out = lines({ settings: { ...DEFAULT_SETTINGS, theme: 'dark' } });
    const text = out.join(' ');
    expect(text).toMatch(SETTINGS_LINE);
    // 0.1.2 (D6): no "stored on-device" ending — the panel's note says it once for every line.
    expect(text).not.toMatch(ON_DEVICE);
    // A stored settings row is a real record, so it is NOT "nothing stored".
    expect(text).not.toMatch(NOTHING);
  });

  it('omits the settings line when no settings row exists (null)', () => {
    const out = lines({ folders: [folder()], settings: null });
    expect(out.join(' ')).not.toMatch(SETTINGS_LINE);
  });

  it('reports "nothing stored" only when every store — settings included — is empty', () => {
    expect(lines({}).join(' ')).toMatch(NOTHING);
    // With ONLY settings stored, it is no longer nothing, and the settings line stands in.
    const onlySettings = lines({ settings: DEFAULT_SETTINGS }).join(' ');
    expect(onlySettings).not.toMatch(NOTHING);
    expect(onlySettings).toMatch(SETTINGS_LINE);
  });

  it('appends the settings line AFTER folders/recents/pins (stable, store-list order)', () => {
    const out = lines({
      folders: [folder({ persisted: true })],
      recents: [recent()],
      pins: [pin()],
      settings: DEFAULT_SETTINGS,
    });
    expect(out).toHaveLength(4);
    expect(out[0]).toMatch(/remembered folder/);
    expect(out[1]).toMatch(/recently opened file/);
    expect(out[2]).toMatch(/pinned item/);
    expect(out[3]).toMatch(SETTINGS_LINE);
  });
});

describe('buildStoredLines — snapshot line (task 1.4)', () => {
  it('emits a snapshot line naming count, document count, and total bytes when snapshots exist', () => {
    const out = lines({ snapshots: { count: 3, docs: 2, bytes: 2048 } }).join(' ');
    // Honest disclosure of the first stored thing that IS file contents: how many states, across
    // how many documents, how many bytes — kept on-device only, never uploaded.
    expect(out).toMatch(/3 snapshots/);
    expect(out).toMatch(/2 watched documents/);
    expect(out).toMatch(/2\.0 KB/); // humanBytes(2048)
    // 0.1.2 (D6): the line no longer repeats "on this device only, never uploaded" — the panel's note says it once.
    expect(out).toMatch(/of document text\.$/);
    // With snapshots stored, it is NOT "nothing stored".
    expect(out).not.toMatch(NOTHING);
  });

  it('singularizes one snapshot of one document, and renders sub-KiB bytes plainly', () => {
    const out = lines({ snapshots: { count: 1, docs: 1, bytes: 512 } }).join(' ');
    expect(out).toMatch(/1 snapshot of 1 watched document/);
    expect(out).toMatch(/512 B/); // humanBytes under 1 KiB
  });

  it('emits NO snapshot line when the count is zero (the empty case is the "nothing stored" line)', () => {
    const out = lines({ snapshots: { count: 0, docs: 0, bytes: 0 } }).join(' ');
    expect(out).not.toMatch(/snapshot/i);
    expect(out).toMatch(NOTHING);
  });

  it('places the snapshot line AFTER folders/recents/pins/settings (store-list order)', () => {
    const out = lines({
      folders: [folder({ persisted: true })],
      recents: [recent()],
      pins: [pin()],
      settings: DEFAULT_SETTINGS,
      snapshots: { count: 2, docs: 1, bytes: 4096 },
    });
    expect(out).toHaveLength(5);
    expect(out[3]).toMatch(SETTINGS_LINE);
    expect(out[4]).toMatch(/2 snapshots of 1 watched document/);
  });
});

describe('buildStoredLines — snapshot-capture preference line (D-12, task 1.5)', () => {
  it('emits NO capture line when the flag is null (no `capture` row — default on, nothing stored)', () => {
    const out = lines({ captureFlag: null }).join(' ');
    expect(out).not.toMatch(/capture/i);
    // With only the (absent) capture row, the store is empty → the "nothing stored" line stands.
    expect(out).toMatch(NOTHING);
  });

  it('emits an OFF capture line when the flag is stored false (a real stored preference)', () => {
    const out = lines({ captureFlag: false }).join(' ');
    expect(out).toMatch(/snapshot capture is turned off/i);
    // A stored preference IS a record → not "nothing stored".
    expect(out).not.toMatch(NOTHING);
  });

  it('emits an ON capture line when the flag is stored true (toggled back on — still a stored row)', () => {
    const out = lines({ captureFlag: true }).join(' ');
    expect(out).toMatch(/snapshot capture is turned on/i);
    expect(out).not.toMatch(NOTHING);
  });

  it('places the capture line after folders/recents/pins/settings/snapshots', () => {
    const out = lines({
      folders: [folder({ persisted: true })],
      recents: [recent()],
      pins: [pin()],
      settings: DEFAULT_SETTINGS,
      snapshots: { count: 2, docs: 1, bytes: 4096 },
      captureFlag: false,
    });
    expect(out).toHaveLength(6);
    expect(out[4]).toMatch(/2 snapshots of 1 watched document/);
    expect(out[5]).toMatch(/snapshot capture is turned off/i);
  });
});

// ── The diagram-cache line (D-2, D-5, D-14; task 4.3) ─────────────────────────────────────────
//
// ★ THE WORDING IS NOT AUTHORED HERE OR IN `store.ts`. Gate-2 sub-decision (a), banked at
// `cab93c7`, settled it: `Diagrams cached: N rendered (~size) — Clear diagram cache`. These cases
// assert the SHAPE and the `humanBytes` reuse; the character-for-character equality against
// decisions.md is proven separately (the verbatim diff recorded in progress.md), because a regex
// here would happily pass on a re-authored line that merely reads similar.
describe('buildStoredLines — diagram-cache line (D-14, task 4.3)', () => {
  it('emits the banked line, rendering the count and the size THROUGH humanBytes', () => {
    const out = lines({ diagrams: { count: 3, bytes: 2048 } }).join(' ');
    // The whole disclosure half of the banked line, exactly as it renders at these values.
    expect(out).toContain('Diagrams cached: 3 rendered (~2.0 KB)');
    // 2.0 KB is humanBytes(2048) — the SAME formatter the snapshot line uses, which is the point:
    // the panel speaks one size figure, not two that could drift apart (tasks.md 4.3).
    expect(out).toMatch(/2\.0 KB/);
    // A cache with rows in it IS stored state → not "nothing stored".
    expect(out).not.toMatch(NOTHING);
  });

  it('renders sub-KiB and MB sizes through the same formatter (no second size vocabulary)', () => {
    expect(lines({ diagrams: { count: 1, bytes: 512 } }).join(' ')).toContain(
      'Diagrams cached: 1 rendered (~512 B)',
    );
    expect(lines({ diagrams: { count: 40, bytes: 3 * 1024 * 1024 } }).join(' ')).toContain(
      'Diagrams cached: 40 rendered (~3.0 MB)',
    );
  });

  it('does NOT pluralize "rendered" at a count of one — the banked wording has no plural form', () => {
    // `plural()` is deliberately not applied here: the settled string is "N rendered", and 1 is
    // an N like any other. Reaching for `plural` would be re-authoring by helper.
    expect(lines({ diagrams: { count: 1, bytes: 100 } }).join(' ')).toContain('1 rendered');
  });

  it('emits NO diagram line when the cache is empty (the empty case is the "nothing stored" line)', () => {
    const out = lines({ diagrams: { count: 0, bytes: 0 } }).join(' ');
    expect(out).not.toMatch(/diagram/i);
    expect(out).toMatch(NOTHING);
  });

  it('places the diagram line LAST — one line beneath the snapshot disclosure (cab93c7 (a))', () => {
    const out = lines({
      folders: [folder({ persisted: true })],
      recents: [recent()],
      pins: [pin()],
      settings: DEFAULT_SETTINGS,
      snapshots: { count: 2, docs: 1, bytes: 4096 },
      captureFlag: false,
      diagrams: { count: 5, bytes: 10240 },
    });
    expect(out).toHaveLength(7);
    expect(out[4]).toMatch(/2 snapshots of 1 watched document/); // the snapshot disclosure
    expect(out[6]).toContain('Diagrams cached: 5 rendered (~10.0 KB)'); // beneath it
  });
});

// ── The setup guide's "shown" mark (013 task 6.2a) ────────────────────────────────────────────
//
// The mark is a stored row (the settings store, key `guide`), so the panel that shows everything
// held names it. Wording approved by the human (2026-11-06).
describe('buildStoredLines — the setup guide mark (013 task 6.2a)', () => {
  const GUIDE_LINE = 'The setup guide was shown — remembered so it opens only once.';

  it('names the mark, in the approved words, when it is stored', () => {
    const out = lines({ guideShown: true });
    expect(out).toContain(GUIDE_LINE);
    // A stored mark IS a record → not "nothing stored".
    expect(out.join(' ')).not.toMatch(NOTHING);
  });

  it('says nothing of the guide when no mark is stored (never installed here, or wiped)', () => {
    const out = lines({ guideShown: false }).join(' ');
    expect(out).not.toMatch(/setup guide/i);
    expect(out).toMatch(NOTHING);
  });

  it('places the guide line last, below the diagram line', () => {
    const out = lines({ settings: DEFAULT_SETTINGS, diagrams: { count: 1, bytes: 10 }, guideShown: true });
    expect(out).toHaveLength(3);
    expect(out[1]).toContain('Diagrams cached: 1 rendered');
    expect(out[2]).toBe(GUIDE_LINE);
  });
});

// ── The file sidebar's stored state (0.1.2 B4; D5) ──────────────────────────────────────────────
//
// A stored row (the settings store, key `sidebar`), written only when the person presses the toggle, so the panel names
// it with its value. Wording approved by the human (D5, 2026-11-16).
describe('buildStoredLines — the file sidebar (0.1.2 B4)', () => {
  it('states the stored value, in the approved words', () => {
    // 0.1.2 (D6, approved 2026-12-08): the ending "— a stored preference on this device" dropped.
    expect(lines({ sidebarHidden: true })).toEqual(['The file sidebar is hidden.']);
    expect(lines({ sidebarHidden: false })).toEqual(['The file sidebar is shown.']);
  });

  it('says nothing of the sidebar when no row is stored (never toggled, or wiped)', () => {
    const out = lines({ sidebarHidden: null }).join(' ');
    expect(out).not.toMatch(/sidebar/i);
    expect(out).toMatch(NOTHING);
  });

  it('places the sidebar line last, below the guide line', () => {
    const out = lines({ guideShown: true, sidebarHidden: true });
    expect(out).toEqual([
      'The setup guide was shown — remembered so it opens only once.',
      'The file sidebar is hidden.',
    ]);
  });
});
