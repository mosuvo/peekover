// 0.1.2 — Watch across save styles, on a REAL folder on disk (post-launch feedback, 2026-11-18: "after replacing a
// Markdown file, the open handle still read the old text … rename a temp file over the watched path and check for
// exactly one diff"). Spec 005 §7-7 named the atomic save as a risk; until this file no test had made one on disk.
//
// THE SAVE STYLES, each done by the OS (`diskSave`, a test-only command in vitest.config.ts):
//   in-place       truncate and write the same file;
//   rename         write a temp file in the same folder, then rename it over the watched file (the atomic save);
//   delete-create  unlink the file, then create it anew.
// Each runs twice per test (watching must survive the first swap), and each runs in a SAME-SIZE, SAME-MTIME variant:
// the new file has the old one's byte length and the old one's modified time exactly, so a detector keyed on size or
// mtime would miss it (the same second, to within 1 ms). Each save must give EXACTLY ONE re-render with the new text, and no error.
//
// THE ROUTES, and what is real on each:
//   Chromium, a dropped folder — REAL END TO END: a CDP drop carrying the folder's path (`chromiumDropFolder`) gives
//     the page's real drop handler a real `FileSystemDirectoryHandle` on disk, which the app shell walks; Watch then
//     runs the shipped `observerDetector` (FileSystemObserver on the file handle). The Chromium PICKER route yields
//     the same handle into the same `folderSourceFromHandle`, so this covers it too; the picker dialog itself cannot
//     be driven (CDP interception aborts `showDirectoryPicker`, measured 2026-11-18).
//   Firefox, a dropped folder — the engine, the app shell, the walk, the polled detector and the FILE are real (a
//     disk-backed Gecko `File` from `setInputFiles`); only the entry wrapper that hands that File over is fabricated,
//     as in `firefoxDragWatch.browser.test.ts` (the OS drag cannot be driven, and `setInputFiles` fills no
//     `webkitEntries` in Firefox, measured 2026-11-18). The wrapper returns the SAME File on every call, which is
//     what the frozen drop-time `size` (spec 005 TRAP 2) says a Gecko entry does.
//   The `file://` tab (content script) is Chromium-only and needs the built extension loaded, which this harness
//     cannot do; it re-fetches the URL by path on every poll (`watchRelay.ts`), so it holds no handle to go stale.

import { describe, it, expect, afterEach, afterAll } from 'vitest';
import { commands } from 'vitest/browser';
import { mountAppShell, type AppStore } from '../../src/app/appShell';
import { isDirectoryPickerSupported, type FolderSource } from '../../src/app/folderSource';
import { folderSourceFromDataTransfer } from '../../src/app/firefoxFolderSource';
import { WATCH_CONTROL_CLASS } from '../../src/watch/watchControl';
import { isWatching, stopWatch, watchNote } from '../../src/watch/watchRegistry';
import { DEAD_READ_NOTE } from '../../src/watch/watchController';
import {
  globalObserverCtor,
  type FileSystemObserverCallback,
  type FileSystemObserverCtor,
  type FileSystemObserverLike,
} from '../../src/watch/observerDetector';

type SaveStyle = 'in-place' | 'rename' | 'delete-create';
interface Stat {
  size: number;
  mtimeMs: number;
  ino: number;
}

declare module 'vitest/internal/browser' {
  interface BrowserCommands {
    diskSave(path: string, text: string, style: SaveStyle, keepMtime?: boolean, gapMs?: number): Promise<{ before: Stat; after: Stat }>;
    chromiumDropFolder(selector: string, dir: string): Promise<true>;
  }
}

const isChromium = isDirectoryPickerSupported();
const sep = navigator.platform.startsWith('Win') ? '\\' : '/';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Past two 1 s polls (Firefox) and any trailing observer record (Chromium): long enough for a duplicate to land. */
const QUIET_MS = 2600;

const cleanup: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

/** Remove a fixture folder. On Windows, Chromium can keep a DROPPED folder open after the test (measured: EPERM on the
 *  file's first drop), so a refusal is retried once more after the file, and never fails a test: it is a temp dir. */
const leftovers: string[] = [];
async function removeFolder(dir: string): Promise<void> {
  try {
    await commands.diskFixture('remove', dir);
  } catch {
    leftovers.push(dir);
  }
}
afterAll(async () => {
  for (const dir of leftovers) await commands.diskFixture('remove', dir).catch(() => undefined);
});

async function waitFor<T>(fn: () => T | null | undefined | false, ms = 8000): Promise<T | null> {
  for (let t = 0; t < ms; t += 50) {
    const v = fn();
    if (v) return v as T;
    await sleep(50);
  }
  return null;
}

function fakeStore(): AppStore {
  return { putFolder: async () => undefined, deleteFolder: async () => undefined, putRecent: async () => undefined };
}

/** Three versions of the file. SAME-SIZE: every version has the same byte length. */
function versions(sameSize: boolean): [string, string, string] {
  if (sameSize) {
    return ['# Watched\n\nVersion AAAA of the notes.\n', '# Watched\n\nVersion BBBB of the notes.\n', '# Watched\n\nVersion CCCC of the notes.\n'];
  }
  return [
    '# Watched\n\nVersion AAAA of the notes.\n',
    '# Watched\n\nVersion BBBB of the notes, a little longer.\n',
    '# Watched\n\nVersion CCCC.\n',
  ];
}
const marker = (text: string) => /Version (\w{4})/.exec(text)![1];

/** Passive tap on the engine's FileSystemObserver: records every record type, changes nothing. Chromium only. */
function tapObserver(): string[] {
  const types: string[] = [];
  const holder = globalThis as { FileSystemObserver?: FileSystemObserverCtor };
  const found = globalObserverCtor();
  if (!found) return types;
  const Real: FileSystemObserverCtor = found;
  holder.FileSystemObserver = class Tapped implements FileSystemObserverLike {
    private readonly inner: FileSystemObserverLike;
    constructor(cb: FileSystemObserverCallback) {
      this.inner = new Real((records, obs) => {
        types.push(records.map((r) => r.type).join('+'));
        cb(records, obs);
      });
    }
    observe(handle: unknown, options?: unknown) {
      return this.inner.observe(handle, options);
    }
    disconnect() {
      this.inner.disconnect();
    }
  } as FileSystemObserverCtor;
  cleanup.push(() => {
    holder.FileSystemObserver = Real;
  });
  return types;
}

/** A dropped folder's entry tree around one disk-backed File (Firefox; see the header). */
function droppedFolder(file: File): DataTransferItemList {
  const fileEntry = { isFile: true, isDirectory: false, name: 'notes.md', file: (ok: (f: File) => void) => ok(file) };
  const dirEntry = {
    isFile: false,
    isDirectory: true,
    name: 'notes',
    createReader: () => {
      let done = false;
      return { readEntries: (ok: (e: unknown[]) => void) => ok(done ? [] : ((done = true), [fileEntry])) };
    },
  };
  return [{ kind: 'file', webkitGetAsEntry: () => dirEntry }] as unknown as DataTransferItemList;
}

async function diskBackedFile(path: string): Promise<File> {
  const input = document.createElement('input');
  input.type = 'file';
  input.id = `disk-${Math.trunc(performance.now() * 1000)}`;
  document.body.appendChild(input);
  cleanup.push(() => input.remove());
  await commands.setInputFromDisk(`#${input.id}`, path);
  return input.files![0];
}

/** Mount the shell, drop the real folder by this engine's route, open notes.md, press Watch. */
async function openAndWatch(dir: string, file: string): Promise<{ host: HTMLElement }> {
  const container = document.createElement('div');
  container.style.cssText = 'width:800px;height:600px';
  document.body.appendChild(container);
  cleanup.push(() => container.remove());
  cleanup.push(() => stopWatch());
  if (isChromium) {
    mountAppShell(container, { store: fakeStore() }); // the REAL drop seam: openFolderFromDrop
    await commands.chromiumDropFolder('.peekover-app', dir);
  } else {
    const disk = await diskBackedFile(file);
    const dropToOutcome = async (): Promise<{ ok: true; source: FolderSource }> => ({
      ok: true,
      source: await folderSourceFromDataTransfer(droppedFolder(disk)),
    });
    mountAppShell(container, { build: 'firefox', dropToOutcome, store: fakeStore() });
    container
      .querySelector<HTMLElement>('.peekover-app')!
      .dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
  }
  const item = await waitFor(() => container.querySelector<HTMLElement>('[role="treeitem"][data-kind="file"]'));
  if (!item) throw new Error('the dropped folder never listed notes.md');
  item.click();
  const host = (await waitFor(() => container.querySelector<HTMLElement>('.peekover-app__reader__host')))!;
  await waitFor(() => host.shadowRoot?.querySelector('h1'));
  const control = container.querySelector<HTMLButtonElement>(`.${WATCH_CONTROL_CLASS}`)!;
  control.click();
  expect(control.getAttribute('aria-pressed')).toBe('true');
  return { host };
}

/** Counts re-mounts of the reading column (`mount()` replaces the shadow root's `.peekover-reader`). */
function countRemounts(host: HTMLElement): () => number {
  let n = 0;
  const tally = (batch: MutationRecord[]) => {
    for (const r of batch) {
      for (const node of r.removedNodes) {
        if (node instanceof HTMLElement && node.classList.contains('peekover-reader')) n += 1;
      }
    }
  };
  const mo = new MutationObserver(tally);
  mo.observe(host.shadowRoot!, { childList: true });
  cleanup.push(() => mo.disconnect());
  return () => {
    tally(mo.takeRecords());
    return n;
  };
}

const readerText = (host: HTMLElement) => host.shadowRoot?.querySelector('.peekover-reader')?.textContent ?? '';

const STYLES: SaveStyle[] = ['in-place', 'rename', 'delete-create'];
const ROUTE = isChromium ? 'Chromium, dropped folder (FileSystemObserver on a disk handle)' : 'Firefox, dropped folder (polled entry File)';

describe(`Watch on a real disk folder — ${ROUTE}`, () => {
  for (const style of STYLES) {
    for (const sameSize of [false, true]) {
      const label = sameSize ? 'same size and same mtime' : 'a new size and mtime';
      it(`${style}, twice (${label}): one update each, the new text, no error`, async () => {
        const [v0, v1, v2] = versions(sameSize);
        const dir = await commands.diskFixture('create', { 'notes.md': v0 });
        cleanup.push(() => removeFolder(dir));
        const file = `${dir}${sep}notes.md`;
        const records = tapObserver();

        const { host } = await openAndWatch(dir, file);
        expect(readerText(host)).toContain('Version AAAA');
        const remounts = countRemounts(host);
        await sleep(400); // let the observation (or the first poll) settle before the first save

        for (const [n, next] of [v1, v2].entries()) {
          const stat = await commands.diskSave(file, next, style, sameSize);
          if (sameSize) {
            // The fixture really has the shape it claims: a detector keyed on size or mtime sees nothing.
            expect(stat.after.size).toBe(stat.before.size);
            // The same mtime SECOND, and within 1 ms (utimes keeps whole milliseconds, not the sub-ms part).
            expect(Math.floor(stat.after.mtimeMs / 1000)).toBe(Math.floor(stat.before.mtimeMs / 1000));
            expect(Math.abs(stat.after.mtimeMs - stat.before.mtimeMs)).toBeLessThan(1);
          }
          const seen = await waitFor(() => readerText(host).includes(`Version ${marker(next)}`));
          await sleep(QUIET_MS);
          const why = `save ${n + 1} (${style}); reader shows "${marker(readerText(host))}"; observer records [${records.join(', ')}]; note: ${watchNote()}`;
          expect(seen, `the new text never reached the reader — ${why}`).toBeTruthy();
          expect(remounts(), `exactly one update per save — ${why}`).toBe(n + 1);
          expect(isWatching(), `watching stopped — ${why}`).toBe(true);
          expect(watchNote(), `an error note is shown — ${why}`).toBeNull();
        }
        console.info(`[watchAtomicSave] ${isChromium ? 'chromium' : 'firefox'} ${navigator.platform} ${style} ${label}: records [${records.join(', ')}]`);
      }, 40000);
    }
  }

  // The file is ABSENT for a while: an agent's delete and its write are two steps, not one syscall pair. A poll or a
  // readability check that lands in the gap sees no file; the watch must ride it out, not stop.
  for (const gapMs of [300, 1500]) {
    it(`delete-create with the file absent for ${gapMs} ms, twice: one update each, no error`, async () => {
      const [v0, v1, v2] = versions(false);
      const dir = await commands.diskFixture('create', { 'notes.md': v0 });
      cleanup.push(() => removeFolder(dir));
      const file = `${dir}${sep}notes.md`;
      const records = tapObserver();
      const { host } = await openAndWatch(dir, file);
      const remounts = countRemounts(host);
      await sleep(400);
      for (const [n, next] of [v1, v2].entries()) {
        await commands.diskSave(file, next, 'delete-create', false, gapMs);
        const seen = await waitFor(() => readerText(host).includes(`Version ${marker(next)}`));
        await sleep(QUIET_MS);
        const why = `save ${n + 1}; reader shows "${marker(readerText(host))}"; observer records [${records.join(', ')}]; watching ${isWatching()}; note: ${watchNote()}`;
        expect(seen, `the new text never reached the reader — ${why}`).toBeTruthy();
        expect(remounts(), `exactly one update per save — ${why}`).toBe(n + 1);
        expect(isWatching(), `watching stopped — ${why}`).toBe(true);
        expect(watchNote(), `an error note is shown — ${why}`).toBeNull();
      }
      console.info(`[watchAtomicSave] ${isChromium ? 'chromium' : 'firefox'} ${navigator.platform} delete-create gap ${gapMs}: records [${records.join(', ')}]`);
    }, 40000);
  }

  // Mixed sequences (the tester, 2026-11-18): after a swap, edit the REPLACEMENT file in place. The second update proves
  // the watch reattached to the new file, not merely re-read once: on Chromium the observer was re-established on the
  // swapped file (a record had to fire for the in-place edit); on Firefox the polled File reads the new one.
  const MIXED: Array<{ first: SaveStyle; gapMs: number }> = [
    { first: 'delete-create', gapMs: 0 },
    { first: 'delete-create', gapMs: 300 },
    { first: 'delete-create', gapMs: 1500 },
    { first: 'rename', gapMs: 0 },
  ];
  for (const { first, gapMs } of MIXED) {
    const name = `${first}${gapMs ? ` (absent ${gapMs} ms)` : ''}, then in-place`;
    it(`${name}: one update each, no error, still watching`, async () => {
      const [v0, v1, v2] = versions(false);
      const dir = await commands.diskFixture('create', { 'notes.md': v0 });
      cleanup.push(() => removeFolder(dir));
      const file = `${dir}${sep}notes.md`;
      const records = tapObserver();
      const { host } = await openAndWatch(dir, file);
      const remounts = countRemounts(host);
      await sleep(400);
      const steps: Array<[string, SaveStyle, number]> = [[v1, first, gapMs], [v2, 'in-place', 0]];
      for (const [n, [next, style, gap]] of steps.entries()) {
        await commands.diskSave(file, next, style, false, gap);
        const seen = await waitFor(() => readerText(host).includes(`Version ${marker(next)}`));
        await sleep(QUIET_MS);
        const why = `step ${n + 1} (${style}); reader shows "${marker(readerText(host))}"; observer records [${records.join(', ')}]; watching ${isWatching()}; note: ${watchNote()}`;
        expect(seen, `the new text never reached the reader — ${why}`).toBeTruthy();
        expect(remounts(), `exactly one update per save — ${why}`).toBe(n + 1);
        expect(isWatching(), `watching stopped — ${why}`).toBe(true);
        expect(watchNote(), `an error note is shown — ${why}`).toBeNull();
      }
      console.info(`[watchAtomicSave] ${isChromium ? 'chromium' : 'firefox'} ${navigator.platform} ${name}: records [${records.join(', ')}]`);
    }, 40000);
  }

  // The other side of that grace: a file deleted FOR GOOD still ends the watch with the designed note, and the reader
  // keeps the last version (never blank, never a silent stop). Both routes give up after DEAD_AFTER_FAILURES checks.
  it('a file deleted for good stops the watch with the note, and keeps the last version', async () => {
    const [v0] = versions(false);
    const dir = await commands.diskFixture('create', { 'notes.md': v0 });
    cleanup.push(() => removeFolder(dir));
    const file = `${dir}${sep}notes.md`;
    const { host } = await openAndWatch(dir, file);
    await sleep(400);
    await commands.diskFixture('remove', file);
    const noted = await waitFor(() => watchNote(), 8000);
    expect(noted, 'no note after the file was deleted').toBe(DEAD_READ_NOTE);
    expect(isWatching()).toBe(false);
    expect(readerText(host)).toContain('Version AAAA');
  }, 20000);
});
