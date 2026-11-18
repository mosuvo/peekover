// scripts/watch-atomic-content.ts — 0.1.2: Watch on a `file://` tab across save styles (post-launch feedback,
// 2026-11-18). NOT wired into CI: the browser suite cannot load an extension, and this needs the BUILT one.
//
//   pnpm build && pnpm exec tsx scripts/watch-atomic-content.ts
//
// The route: the content script's watch polls `relayRead(location.href)` at 1 Hz; the background re-fetches the
// `file://` URL BY PATH on every tick (`entrypoints/background.ts`), so no handle is held that a swap could leave
// stale. This measures that, end to end, with the real extension in Chromium: a real `file://` tab, the reader the
// content script mounted, its own Watch pill pressed by a real click, and each save done by the OS on a real file:
//   in-place · rename (temp file in the same folder, renamed over) · delete-create (at once, and absent 300/1500 ms)
// each twice, in a fresh-size and a same-size-same-mtime variant; and a swap (delete-create at once / absent 300 or
// 1500 ms, or rename) followed by an in-place edit of the replacement file. Pass = each save gives EXACTLY ONE re-render with
// the new text, watching stays on, and no note is shown. CHROMIUM ONLY: Firefox has no content-script watch (spec 005
// §7-1: Gecko refuses the background's `file://` read), and Playwright cannot load an add-on into Firefox.
// Exit 0 when every cell passes, 1 otherwise.

import { chromium } from 'playwright';
import type { Page } from 'playwright';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const EXT_DIR = path.resolve('.output', 'chrome-mv3');
const QUIET_MS = 2600;
type Style = 'in-place' | 'rename' | 'delete-create';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function versions(sameSize: boolean): [string, string, string] {
  return sameSize
    ? ['# Watched\n\nVersion AAAA of the notes.\n', '# Watched\n\nVersion BBBB of the notes.\n', '# Watched\n\nVersion CCCC of the notes.\n']
    : ['# Watched\n\nVersion AAAA of the notes.\n', '# Watched\n\nVersion BBBB of the notes, a little longer.\n', '# Watched\n\nVersion CCCC.\n'];
}

async function save(file: string, text: string, style: Style, keepMtime: boolean, gapMs: number): Promise<void> {
  const old = fs.statSync(file);
  const pin = (p: string) => keepMtime && fs.utimesSync(p, old.atimeMs / 1000, old.mtimeMs / 1000);
  if (style === 'in-place') {
    fs.writeFileSync(file, text, 'utf8');
    pin(file);
  } else if (style === 'rename') {
    const tmp = path.join(path.dirname(file), `.notes.md.${process.pid}.tmp`);
    fs.writeFileSync(tmp, text, 'utf8');
    pin(tmp);
    fs.renameSync(tmp, file);
  } else {
    fs.unlinkSync(file);
    if (gapMs) await sleep(gapMs);
    fs.writeFileSync(file, text, 'utf8');
    pin(file);
  }
  if (keepMtime) {
    const now = fs.statSync(file);
    if (now.size !== old.size || Math.floor(now.mtimeMs / 1000) !== Math.floor(old.mtimeMs / 1000)) {
      throw new Error(`fixture: expected the same size and mtime second (${old.size}/${old.mtimeMs} → ${now.size}/${now.mtimeMs})`);
    }
  }
}

/** In-page: install a re-mount counter on the reader's shadow root (`mount()` replaces `.peekover-reader`). */
const COUNTER = `(() => {
  const root = document.querySelector('peekover-root').shadowRoot;
  window.__remounts = 0;
  new MutationObserver((batch) => {
    for (const r of batch) for (const n of r.removedNodes)
      if (n.classList && n.classList.contains('peekover-reader')) window.__remounts += 1;
  }).observe(root, { childList: true });
  return true;
})()`;
const READER_TEXT = `document.querySelector('peekover-root')?.shadowRoot?.querySelector('.peekover-reader')?.textContent ?? ''`;
const STATE = `(() => {
  const root = document.querySelector('peekover-root').shadowRoot;
  const pill = root.querySelector('.peekover-watch');
  const note = root.querySelector('.peekover-watch-note');
  return { pressed: pill ? pill.getAttribute('aria-pressed') : null, note: note && !note.hidden ? note.textContent : null };
})()`;

/** One save of a cell: its style and, for delete-create, how long the file is absent. */
type Step = [Style, number];

async function cell(page: Page, dir: string, steps: [Step, Step], sameSize: boolean): Promise<string | null> {
  const file = path.join(dir, `notes-${steps.map(([s, g]) => `${s}${g}`).join('-')}-${sameSize ? 's' : 'n'}.md`);
  const [v0, ...next] = versions(sameSize);
  fs.writeFileSync(file, v0, 'utf8');
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
  await page.waitForFunction(`${READER_TEXT}.includes('Version AAAA')`, undefined, { timeout: 15_000 });
  await page.locator('peekover-root .peekover-watch').first().click();
  await page.evaluate(COUNTER);
  await sleep(400);
  for (const [n, text] of next.entries()) {
    const mark = /Version (\w{4})/.exec(text)![1];
    const [style, gapMs] = steps[n];
    await save(file, text, style, sameSize, gapMs);
    const seen = await page
      .waitForFunction(`${READER_TEXT}.includes('Version ${mark}')`, undefined, { timeout: 8000 })
      .then(() => true, () => false);
    await sleep(QUIET_MS);
    const remounts = (await page.evaluate('window.__remounts')) as number;
    const state = (await page.evaluate(STATE)) as { pressed: string | null; note: string | null };
    const why = `save ${n + 1}: seen=${seen} remounts=${remounts} pressed=${state.pressed} note=${state.note}`;
    if (!seen || remounts !== n + 1 || state.pressed !== 'true' || state.note) return why;
  }
  return null;
}

async function main(): Promise<void> {
  if (!fs.existsSync(path.join(EXT_DIR, 'manifest.json'))) throw new Error(`no build at ${EXT_DIR} — run pnpm build first`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'peekover-watch-atomic-'));
  const udd = fs.mkdtempSync(path.join(os.tmpdir(), 'peekover-watch-atomic-udd-'));
  const ctx = await chromium.launchPersistentContext(udd, {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`],
  });
  let failed = 0;
  try {
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Each cell saves twice. The first six repeat one style; then delete-create with the file absent; then the mixed
    // sequences (the tester, 2026-11-18): a swap, then an in-place edit of the replacement file.
    const cells: [[Step, Step], boolean][] = [];
    for (const style of ['in-place', 'rename', 'delete-create'] as Style[]) {
      for (const same of [false, true]) cells.push([[[style, 0], [style, 0]], same]);
    }
    for (const gap of [300, 1500]) cells.push([[['delete-create', gap], ['delete-create', gap]], false]);
    for (const gap of [0, 300, 1500]) cells.push([[['delete-create', gap], ['in-place', 0]], false]);
    cells.push([[['rename', 0], ['in-place', 0]], false]);
    const stepLabel = ([style, gap]: Step) => `${style}${gap ? ` (absent ${gap} ms)` : ''}`;
    for (const [steps, same] of cells) {
      const order = steps[0][0] === steps[1][0] && steps[0][1] === steps[1][1] ? `${stepLabel(steps[0])}, twice` : steps.map(stepLabel).join(', then ');
      const label = `${order}, ${same ? 'same size and mtime' : 'new size and mtime'}`;
      const fault = await cell(page, dir, steps, same);
      if (fault) failed += 1;
      console.log(`${fault ? 'FAIL' : 'PASS'}  ${process.platform}  file:// tab  ${label}${fault ? `  — ${fault}` : ''}`);
    }
    if (errors.length) {
      failed += 1;
      console.log(`FAIL  page errors: ${errors.join(' | ')}`);
    }
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    fs.rmSync(udd, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  console.log(failed ? `${failed} cell(s) failed` : 'all cells passed');
  process.exit(failed ? 1 : 0);
}

void main();
