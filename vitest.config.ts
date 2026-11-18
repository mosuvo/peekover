import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import type { BrowserCommand } from 'vitest/node';
import type { Page, Download } from 'playwright';
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  appendFileSync,
  renameSync,
  unlinkSync,
  statSync,
  utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

// ── Reduced-motion media emulation for the browser project (task 3.3) ──────────
// Vitest's in-page `page` API exposes viewport/screenshot/locators but NO
// `emulateMedia`, and `cdp()` is Chromium-only — neither can toggle
// `prefers-reduced-motion` across BOTH engines. The Playwright provider augments
// the browser-command context with the real Playwright `page`, so this thin
// server-side command is the one cross-engine (Chromium AND Firefox) way to
// emulate the media query. Consumed only by tests/browser/tocScroll.browser.test.ts
// to prove TOC-nav scrolls instantly under reduce / smooth without; a no-op for
// every other browser test. `null` resets to the system default.
const emulateReducedMotion: BrowserCommand<[value: 'reduce' | 'no-preference' | null]> = async (
  { page },
  value,
) => {
  await page.emulateMedia({ reducedMotion: value });
};

// ── OS color-scheme emulation for the browser project (task 3.2) ──────────────
// Same seam, same reason: a PAGE cannot fake `prefers-color-scheme` — it is an OS/browser
// setting, and no in-page API sets it. Driving it needs the browser control protocol, which
// only the server-side Playwright `page` reaches. This is what makes the spec §3.4 staleness
// property (an OS flip re-themes an ALREADY-OPEN app-page reader) testable as a REAL OS flip
// rather than a hand-fired signal at the seam: Playwright's emulation dispatches a genuine
// `change` on the live `matchMedia` list in BOTH Chromium and Firefox (verified — see
// themeRuntime.browser.test.ts's harness-sanity test, which fails loudly if an engine ever
// stops delivering it, so this can never degrade into a silently vacuous suite).
// `null` resets to the system default.
const emulateColorScheme: BrowserCommand<[value: 'light' | 'dark' | null]> = async (
  { page },
  value,
) => {
  await page.emulateMedia({ colorScheme: value });
};

// ── Print-media emulation for the browser project (task 6.1) ──────────────────
// Same seam as the two commands above: the in-page `page` API has no `emulateMedia`, and `cdp()`
// is Chromium-only, so this server-side command is the one cross-engine (Chromium AND Firefox)
// way to engage `@media print` — consumed by tests/browser/printMode.browser.test.ts. `null`
// resets to the system default.
const emulatePrintMedia: BrowserCommand<[value: 'print' | 'screen' | null]> = async (
  { page },
  value,
) => {
  await page.emulateMedia({ media: value });
};

// ── The `@page` margin-box fidelity PROBE's render half (task 6.1, D-7, §7-4) ─────────────────
// The CSSOM-parse half of this probe (does the engine even RETAIN the `@top-center`/`@bottom-center`
// nested at-rules) runs entirely in-page — plain `document`/shadow-root `styleSheets` reads, no
// seam needed. This command is for the other half: does the engine's REAL PRINT PIPELINE actually
// PAINT that content on the page. There is no in-page API for that (margin-box content is
// generated print content, never a DOM node `getComputedStyle` can read), so it needs the
// server-side Playwright `page`'s own `pdf()` — which drives the SAME underlying print pipeline
// `window.print()` does (verified this session: Chromium's `page.pdf()` under `emulateMedia({media:
// 'print'})` is print-css-driven exactly like a real print, not a separate renderer).
//
// ★ CHROMIUM-ONLY, AND THE FAILURE IS THE OTHER HALF OF THE FINDING, NOT AN ERROR TO SWALLOW —
// verified this session: Playwright's `page.pdf()` throws `"PDF generation is only supported for
// Headless Chromium"` on Firefox. That message is returned as `error`, not thrown across the
// command boundary, so the test can assert on it and state Firefox's status plainly (the CSSOM-
// parse half above is what actually carries Firefox's part of this probe's verdict).
//
// ★ A FRESH, ISOLATED PAGE — NOT THE `page` THE TEST RUNS IN — same isolation reasoning as
// `probeFileUrlClipboard`/`collectExportDownload` above, but for a DIFFERENT hazard specific to
// this command: verified this session, vitest's browser-mode test runs INSIDE AN IFRAME
// (`location.href` carries its own `iframeId=` query param, `window.top !== window`). `page.pdf()`
// always captures the TOP-LEVEL page — the runner shell wrapping that iframe — never the iframe's
// own document, so calling it on the shared `page` silently produces a one-page PDF of the wrong
// document (measured: a 43,000px-tall real fixture still came back as `pageCount: 1` before this
// fix). The caller therefore serializes ITS OWN rendered DOM (including shadow roots, via
// Declarative Shadow DOM `<template shadowrootmode="open">` — `open`-mode shadow roots only,
// matching `mount.ts`'s own `SHADOW_MODE`) and hands the HTML string across the command boundary;
// this command loads it into a genuinely fresh, top-level page and prints THAT.
//
// Text extraction uses `pdfjs-dist` (a new devDependency, TEST-ONLY — never touches the shipped
// bundle, the manifest, or `permissions: []`; not one of §3.4's "up to two additions", which counts
// PRODUCTION dependencies only) because a Chromium-generated PDF's content streams are not
// grep-able raw bytes (FlateDecode-compressed) — there is no simpler dependency-free route to
// "does this string appear on the rendered page" than a real PDF text-layer reader.
interface PageMarginBoxProbe {
  ok: boolean;
  error: string | null;
  pageCount: number;
  perPageText: string[];
}

const printToPdfAndExtractText: BrowserCommand<[html: string]> = async (
  { page },
  html,
): Promise<PageMarginBoxProbe> => {
  const browser = page.context().browser();
  if (!browser) {
    return { ok: false, error: 'no Playwright Browser — cannot isolate a fresh page', pageCount: 0, perPageText: [] };
  }
  const context = await browser.newContext();
  try {
    const freshPage = await context.newPage();
    await freshPage.setContent(html, { waitUntil: 'load' });
    await freshPage.emulateMedia({ media: 'print' });
    const buf = await freshPage.pdf({ printBackground: true, preferCSSPageSize: true });
    const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const perPageText: string[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const p = await doc.getPage(i);
      const content = await p.getTextContent();
      const text = content.items
        .map((it) => ('str' in it ? (it as { str: string }).str : ''))
        .join(' ');
      perPageText.push(text);
    }
    return { ok: true, error: null, pageCount: doc.numPages, perPageText };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), pageCount: 0, perPageText: [] };
  } finally {
    await context.close();
  }
};

// ── A REAL `file://` DOCUMENT, for D-10's clipboard residual (008 task 4.2) ───
// The content script runs in the PAGE's context, and one of its two document
// classes is `file://`, whose secure-context status MDN itself hedges ("the same
// is GENERALLY true for file:// URLs"). "Generally" is not a contract, so the
// answer is measured rather than argued — and it can only be measured in a real
// `file://` document.
//
// ★ WHY THIS NEEDS THE SERVER SIDE AT ALL, which is the whole reason the seam
// exists: a browser test runs IN the page, at the runner's `http://localhost`
// origin, and BOTH engines refuse to navigate web content to a `file://` URL
// (this repo already carries the finding — watchContentWiring.browser.test.ts:24,
// "the harness ... cannot serve a `file://`"). An iframe is blocked the same way.
// So there is no in-page route to a real `file://` document, and a SIMULATED one
// — stubbing `isSecureContext`, faking the origin — would prove nothing about the
// surface actually under question. Only the driver can navigate there, and the
// Playwright `page` this provider hands the command is the only cross-engine
// (Chromium AND Firefox) way to reach it. `cdp()` is Chromium-only and would have
// to navigate the test page itself, destroying the runner.
//
// ★ THE FIXTURE IS A RAW `.md` FILE, not an `.html` one, because that IS the
// content-script document class: the browser renders the bytes into a single
// `<pre>`, which is exactly what `readPageSource()` reads. `preCount` is returned
// so the test can assert the harness really landed on that document shape rather
// than on a download or an error page.
//
// ★ IT NEVER TOUCHES THE RUNNER'S OWN PAGE OR CONTEXT. Both arms run in a
// FRESHLY CREATED browser context, so the consent this grants cannot leak into
// tableCopy.browser.test.ts's `prompt` pin (a leak of exactly that shape is a
// finding already carried in that file's own header). The contexts are closed in
// a `finally`.
const FILE_URL_DOC = ['# Report', '', '| dept | n |', '| --- | --- |', '| eng | 10 |', ''].join(
  '\n',
);

interface ClipboardWriteOutcome {
  /** 'resolved', or the rejection's own `name: message`. */
  outcome: string;
  /** The DOMException name a rejection carried — the failure MODE, comparable across origins. */
  errorName: string | null;
  /** What the clipboard held afterwards, when it could be read back at all. */
  readBack: string | null;
}

interface FileUrlClipboardProbe {
  url: string;
  origin: string;
  isSecureContext: boolean;
  hasClipboard: boolean;
  writeTextType: string;
  /** The raw-`.md` document really rendered as the browser's single `<pre>`. */
  preCount: number;
  /** The first bytes of that `<pre>` — the harness landed on OUR file, not an error page. */
  sourceStart: string;
  /** Arm A: a real trusted click, nothing granted to anybody. */
  noConsent: ClipboardWriteOutcome;
  /** Arm B: the same click with the BROWSER CONSENT granted (a user consent, never a manifest key). */
  withConsent: ClipboardWriteOutcome & { grant: 'granted' | 'unsupported' };
}

/** The text the probe writes, and reads back to prove the write really landed. */
const PROBE_TEXT = 'PEEKOVER-FILE-PROBE';

/**
 * Runs INSIDE the `file://` page: arm a `click` listener on the document, then let a REAL mouse
 * click fire it, so the write carries the transient activation both engines require.
 *
 * ★ NO INJECTED ELEMENT AND NO LOCATOR — MEASURED. The first shape of this probe appended a
 * `<button>` and clicked it by id; on the browser's plain-text `.md` document that click never
 * resolved and the command timed out. The document the engines build for a raw text resource is
 * not an authored one, and nothing here needs it to be: a listener on `document` plus a real
 * `mouse.click` is the same trusted activation with nothing to find first.
 *
 * ★ AND NO ARGUMENT IS PASSED ACROSS THE BOUNDARY — the constant is inlined, so this is a plain
 * expression Playwright evaluates the same way in both engines rather than a stringified function
 * it has to recognise as callable.
 */
const clipboardProbeExpression = (): string => `(() => {
  window.__peekoverProbeDone = new Promise((resolve) => {
    document.addEventListener('click', async () => {
      const r = { outcome: 'resolved', errorName: null, readBack: null };
      try {
        await navigator.clipboard.writeText(${JSON.stringify(PROBE_TEXT)});
      } catch (e) {
        r.outcome = e.name + ': ' + e.message;
        r.errorName = e.name;
      }
      try { r.readBack = await navigator.clipboard.readText(); } catch { r.readBack = null; }
      resolve(r);
    }, { once: true });
  });
  return true;
})()`;

const probeFileUrlClipboard: BrowserCommand<[]> = async ({ page }): Promise<FileUrlClipboardProbe> => {
  const browser = page.context().browser();
  if (!browser) throw new Error('no Playwright Browser — the file:// probe cannot isolate a context');

  const dir = mkdtempSync(join(tmpdir(), 'peekover-file-probe-'));
  const doc = join(dir, 'report.md');
  writeFileSync(doc, FILE_URL_DOC, 'utf8');
  const url = pathToFileURL(doc).href;

  /** One arm: a fresh context, a real navigation, a real click. `grant` is attempted only if asked. */
  const runArm = async (grant: boolean): Promise<ClipboardWriteOutcome & { grant: string }> => {
    const context = await browser.newContext();
    let granted: 'granted' | 'unsupported' = 'unsupported';
    try {
      if (grant) {
        try {
          await context.grantPermissions(['clipboard-read', 'clipboard-write']);
          granted = 'granted';
        } catch {
          // Gecko has no `clipboard-write` PermissionName to grant — that IS the finding,
          // not an obstacle, and the arm still runs on the gesture alone.
          granted = 'unsupported';
        }
      }
      const probe = await context.newPage();
      await probe.goto(url);
      const armed = await probe.evaluate(clipboardProbeExpression());
      if (armed !== true) throw new Error('the file:// probe failed to arm its click listener');
      await probe.mouse.click(40, 40);
      const result = (await probe.evaluate(
        'window.__peekoverProbeDone',
      )) as ClipboardWriteOutcome;
      return { ...result, grant: granted };
    } finally {
      await context.close();
    }
  };

  try {
    const context = await browser.newContext();
    let shape: Omit<FileUrlClipboardProbe, 'noConsent' | 'withConsent'>;
    try {
      const probe = await context.newPage();
      await probe.goto(url);
      shape = (await probe.evaluate(`({
        url: location.href,
        origin: location.origin,
        isSecureContext: window.isSecureContext,
        hasClipboard: 'clipboard' in navigator,
        writeTextType: typeof navigator.clipboard?.writeText,
        preCount: document.querySelectorAll('pre').length,
        sourceStart: (document.body?.textContent ?? '').slice(0, 8),
      })`)) as Omit<FileUrlClipboardProbe, 'noConsent' | 'withConsent'>;
    } finally {
      await context.close();
    }
    const noConsent = await runArm(false);
    const withConsent = await runArm(true);
    return {
      ...shape,
      noConsent,
      withConsent: withConsent as ClipboardWriteOutcome & { grant: 'granted' | 'unsupported' },
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

// ── Shared probe shape for a bare, standalone HTML document — task 2.2's D-3 structural claim ──
// (bodyPosition/bodyBackgroundColor/hostSelectorLiteralPresent/h1Text/consoleErrors, computed
// against a fresh, isolated browser context/page opened on the document, never the runner's own
// page or context — the same isolation `probeFileUrlClipboard` uses and for the same reason).
// `ExportDownloadProbe` below extends this for the real file-download exit.
interface StandaloneRenderProbe {
  bodyPosition: string;
  bodyBackgroundColor: string;
  hostSelectorLiteralPresent: boolean;
  h1Text: string | null;
  consoleErrors: string[];
}

// ── THE REAL FILE-DOWNLOAD CODEPATH — task 3.1's own Verify demand ────────────
// D-3's "renders visually equivalent" was already proven at the SERIALIZATION exit by task 2.2's
// own browser test (since superseded by task 3.1's rewrite — see `docs/ai/decisions.md`). Task
// 3.1's own Verify calls that "re-proven at the file-download exit specifically, since a clipboard
// write and a file write are different browser codepaths" — so this drives `exportHtml`'s REAL
// `downloadAs` (a synthetic `<a download>` click over a `blob:` URL, `htmlExport.ts`'s own doc
// comment), captures the resulting Playwright `Download` on the SAME page the click fires on, and
// opens the SAVED FILE bare in a fresh isolated context (a browser test cannot navigate the
// runner's own page to `file://`/a downloaded path).
//
// Two commands, not one, because arming a `page.waitForEvent('download')` listener and the
// synchronous in-page click that satisfies it are necessarily different steps: the browser test
// (running IN-PAGE, so it can call the real `exportHtml` import directly — the actual codepath,
// not a re-implementation here) arms the listener first, then calls `exportHtml()` in-page, then
// collects the result. `pendingDownloads` is keyed by the Playwright `Page` object itself (stable
// across both command calls within one test), not a module-level singleton, so two engine
// instances (Chromium + Firefox) running this same file never share state.
const pendingDownloads = new WeakMap<Page, Promise<Download>>();

// ── Disk-backed files for the Firefox drag-folder watch test (M13, the 9.3 finding) ────────────
// The in-page code cannot write to disk, and a `new File([...])` is a frozen in-memory copy — so it
// can never show whether Firefox re-reads a dropped file from disk. These two commands give the test
// (a) a real folder on disk it can create, append to and remove, and (b) a REAL disk-backed `File`:
// Playwright's `setInputFiles` on an `<input type=file>` inside the test frame, the same kind of
// Gecko `File` a drop's entry hands over. The OS drag gesture itself still cannot be driven.
const diskFixture: BrowserCommand<
  [action: 'create' | 'append' | 'remove', target: string | Record<string, string>, text?: string]
> = async (_ctx, action, target, text) => {
  if (action === 'create') {
    const dir = mkdtempSync(join(tmpdir(), 'peekover-drag-watch-'));
    for (const [name, body] of Object.entries(target as Record<string, string>)) {
      writeFileSync(join(dir, name), body, 'utf8');
    }
    return dir;
  }
  if (action === 'append') {
    appendFileSync(target as string, text ?? '', 'utf8');
    return readFileSync(target as string, 'utf8').length;
  }
  // Retried: on Windows a folder Chromium still holds a handle on (a drop, a watch) refuses removal for a moment (EPERM).
  rmSync(target as string, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  return true;
};

const setInputFromDisk: BrowserCommand<[selector: string, paths: string | string[]]> = async (
  ctx,
  selector,
  paths,
) => {
  // BOUNDED (M13 9.3d): Playwright's setInputFiles has no timeout of its own here, so a stalled upload used to sit
  // until the TEST timed out and the failure named nothing (CI run 42871791660, firefoxDragWatch (p2): 20 s, no
  // phase). Now it fails at 10 s with Playwright's own message, after one logged retry.
  try {
    await ctx.iframe.locator(selector).setInputFiles(paths, { timeout: 10_000 });
  } catch (err) {
    console.warn(`[setInputFromDisk] ${selector}: first attempt failed, retrying once: ${String(err)}`);
    await ctx.iframe.locator(selector).setInputFiles(paths, { timeout: 10_000 });
  }
  return true;
};

// ── Save styles on a real disk file, for the atomic-save watch tests (0.1.2, the 2026-11-18 feedback) ────────
// Three ways an editor or an agent saves a file, done by the OS on a real folder (the test cannot write to disk):
//   'in-place'      — truncate and write the same file (same inode);
//   'rename'        — write a temp file IN THE SAME FOLDER, then rename it over the target (the atomic save);
//   'delete-create' — unlink the target, then create it anew (`gapMs` later; 0 = at once).
// `keepMtime` sets the new file's mtime to the OLD file's mtime, so a test can give it the same size AND the same
// modified time as the version it replaces: a detector keyed on either would miss the change. Returns both stats so
// the test can assert the fixture really has the shape it claims.
interface DiskSaveResult {
  before: { size: number; mtimeMs: number; ino: number };
  after: { size: number; mtimeMs: number; ino: number };
}

const diskSave: BrowserCommand<
  [path: string, text: string, style: 'in-place' | 'rename' | 'delete-create', keepMtime?: boolean, gapMs?: number]
> = async (_ctx, path, text, style, keepMtime = false, gapMs = 0): Promise<DiskSaveResult> => {
  const old = statSync(path);
  const shape = (s: { size: number | bigint; mtimeMs: number | bigint; ino: number | bigint }) => ({ size: Number(s.size), mtimeMs: Number(s.mtimeMs), ino: Number(s.ino) });
  const pin = (p: string) => {
    if (keepMtime) utimesSync(p, old.atimeMs / 1000, old.mtimeMs / 1000);
  };
  if (style === 'in-place') {
    writeFileSync(path, text, 'utf8');
    pin(path);
  } else if (style === 'rename') {
    const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
    writeFileSync(tmp, text, 'utf8');
    pin(tmp);
    renameSync(tmp, path);
  } else {
    unlinkSync(path);
    // `gapMs`: how long the file is absent — an agent that deletes and then writes is not instantaneous.
    if (gapMs > 0) await new Promise<void>((r) => setTimeout(r, gapMs));
    writeFileSync(path, text, 'utf8');
    pin(path);
  }
  return { before: shape(old), after: shape(statSync(path)) };
};

// ── A REAL Chromium folder drop of a real disk folder (0.1.2, the atomic-save tests) ──────────────────────────
// The OS drag gesture cannot be driven, but Chromium's DevTools protocol can dispatch a drop whose DragData carries
// FILE PATHS (`Input.dispatchDragEvent`, `data.files`). The page then gets a genuine drop: `getAsFileSystemHandle()`
// yields a real `FileSystemDirectoryHandle` on the real disk folder — the same handle `showDirectoryPicker` returns,
// and the one route to a local-disk handle with no human (the picker itself is refused under CDP interception:
// "Intercepted by Page.setInterceptFileChooserDialog()", measured 2026-11-18). CHROMIUM ONLY: the command throws on
// any other engine. The drop lands at the centre of `selector` in the test frame (Playwright's bounding box is in
// main-frame coordinates, which is what CDP wants).
const chromiumDropFolder: BrowserCommand<[selector: string, dir: string]> = async (ctx, selector, dir) => {
  const box = await ctx.iframe.locator(selector).first().boundingBox();
  if (!box) throw new Error(`chromiumDropFolder: ${selector} has no box`);
  const cdp = await ctx.page.context().newCDPSession(ctx.page);
  try {
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const data = { items: [], files: [dir], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
      await cdp.send('Input.dispatchDragEvent', { type, x, y, data });
    }
  } finally {
    await cdp.detach();
  }
  return true;
};

const armExportDownload: BrowserCommand<[]> = async ({ page }) => {
  pendingDownloads.set(page, page.waitForEvent('download'));
  return true;
};

interface ExportDownloadProbe extends StandaloneRenderProbe {
  suggestedFilename: string;
  /** The downloaded file's own raw HTML text — for structural assertions (e.g. the local-`<img>`
   *  passthrough) the computed-style probe above can't express. */
  html: string;
  /** What `script` returned, evaluated in the opened file after load (walk fix 8.1d: scroll,
   *  hit-test, computed display). `null` when no script was passed. */
  extra: unknown;
}

const collectExportDownload: BrowserCommand<[script?: string]> = async (
  { page },
  script,
): Promise<ExportDownloadProbe> => {
  const pending = pendingDownloads.get(page);
  if (!pending) {
    throw new Error('collectExportDownload: no download was armed — call armExportDownload() first');
  }
  pendingDownloads.delete(page);
  const download = await pending;

  const browser = page.context().browser();
  if (!browser) throw new Error('no Playwright Browser — the export-download probe cannot isolate a context');

  const suggestedFilename = download.suggestedFilename();
  const dir = mkdtempSync(join(tmpdir(), 'peekover-html-export-'));
  const savePath = join(dir, suggestedFilename);
  await download.saveAs(savePath);
  const html = readFileSync(savePath, 'utf8');
  const url = pathToFileURL(savePath).href;

  const context = await browser.newContext();
  try {
    const probe = await context.newPage();
    const consoleErrors: string[] = [];
    probe.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    probe.on('pageerror', (err) => consoleErrors.push(String(err)));
    await probe.goto(url);
    const result = (await probe.evaluate(`({
      bodyPosition: getComputedStyle(document.body).position,
      bodyBackgroundColor: getComputedStyle(document.body).backgroundColor,
      hostSelectorLiteralPresent: document.documentElement.outerHTML.includes(':host'),
      h1Text: document.querySelector('h1')?.textContent ?? null,
    })`)) as Omit<StandaloneRenderProbe, 'consoleErrors'>;
    const extra = script ? await probe.evaluate(script) : null;
    return { ...result, consoleErrors, suggestedFilename, html, extra };
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
};

// Two Vitest projects, run independently:
//
//   pnpm test          -> vitest run --project unit     (fast, jsdom/node)
//   pnpm test:browser  -> vitest run --project browser  (real Chromium + Firefox)
//
// Splitting them keeps the everyday suite fast and free of a browser toolchain,
// while the security-critical sanitize pass ALSO runs against real engine parsing.
// This exists because jsdom's HTML parser diverges from real browsers on mXSS
// (SVG/MathML foreign content, template/noscript reparsing) — a payload inert
// under jsdom is not proof it is inert in Chrome/Firefox (decisions.md 2026-07-14
// "Security tests run in jsdom; add an in-browser sanitize check at the golden/e2e
// milestone").
export default defineConfig({
  test: {
    projects: [
      {
        // unit — the pre-existing suite, behavior unchanged: the default node
        // environment with per-file `// @vitest-environment jsdom` pragmas deciding
        // which tests get a DOM. It must NOT pick up the real-browser tests under
        // tests/browser/ (they only run in the `browser` project below).
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
          exclude: ['tests/browser/**', '**/node_modules/**', '**/*.perf.test.ts'],
        },
      },
      {
        // unit-perf — the wall-clock budgets (`*.perf.test.ts`), run AFTER the unit project has finished
        // (`groupOrder`), so no parallel worker shares the CPU while they time (013 task 5.0, F1: the
        // parse+sanitize budget measured 25–28 ms/run alone and 62–71 ms inside the parallel unit run here,
        // 112–152 ms on the Linux cloud host). `pnpm test` runs both projects.
        test: {
          name: 'unit-perf',
          include: ['src/**/*.perf.test.ts'],
          exclude: ['**/node_modules/**'],
          sequence: { groupOrder: 1 },
        },
      },
      {
        // browser — the scheduled in-browser mXSS re-check: the SAME sanitize()
        // run against real engine parsing in headless Chromium and Firefox.
        test: {
          name: 'browser',
          include: ['tests/browser/**/*.test.ts'],
          // ── Run the browser files SERIALLY (task 4.5) ──────────────────────────────
          // Root-caused at spec-005 group 4 (docs/ai/progress.md, tasks.md 4.5): the
          // in-browser files share ONE browser window per engine, and its VIEWPORT is a
          // window-global property. When two files run concurrently, one file's
          // `page.viewport()` resize (its full-page `:host{position:fixed;inset:0}` scroll
          // box) lands under another file's scroll-geometry measurement — producing a
          // PLAUSIBLE WRONG POSITION (`expected 0 to be greater than 0`), never an error.
          // Signature: ALWAYS Firefox, ALWAYS the full-page surface, ALWAYS a geometry
          // assertion — the same silent-wrong-answer class as 003's mis-resolved scroll root.
          //
          // This is a HARNESS isolation defect, not a product one, and the proof is that
          // `--no-file-parallelism` fixes it WHILE THE SAME TEST STILL RESIZES THE SAME
          // VIEWPORT: the variable that flips pass→fail is cross-file concurrency, not the
          // resize. Measured: parallel ~40% of runs fail (~26s); serial 0 failures across
          // repeated runs (~62s). A narrower per-instance serialization (Firefox only)
          // was measured too and saved ~5s (~57s) for an asymmetric, harder-to-justify
          // config — not worth it while the whole suite runs in under a minute. The +36s
          // is dev/CI wall-clock only; `pnpm test:browser` time is not a shipped metric.
          // NO assertion was weakened — every one of these geometry checks is a real,
          // red-first-proven guard, and the failure is the instrument, not the code.
          fileParallelism: false,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            // Custom cross-engine commands callable from browser tests via
            // `commands` from 'vitest/browser' (see emulateReducedMotion above).
            commands: {
              emulateReducedMotion,
              emulateColorScheme,
              emulatePrintMedia,
              printToPdfAndExtractText,
              probeFileUrlClipboard,
              armExportDownload,
              collectExportDownload,
              diskFixture,
              setInputFromDisk,
              diskSave,
              chromiumDropFolder,
            },
            instances: [
              { browser: 'chromium' },
              { browser: 'firefox' },
            ],
          },
        },
      },
    ],
  },
});
