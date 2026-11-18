import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// THE TRUTH PINS (013 task 1.2; plan D-12, gate-2 note G-1; spec §4 Truth). README.md and
// docs/trust/SECURITY.md may say only what ships, or say "Planned". Every sentence in them has a row
// in the claims ledger (docs/store/claims.md) with its evidence and its status, and the known false
// claims of the pre-M13 text cannot come back. Extended by 1.3 (the site) and 7.2 (PRIVACY,
// THREAT-MODEL, SECURITY final).
//
// Plain-text checks over our own markdown, not a markdown parser: no new dependency, and the shapes
// are ours. The documents are written one sentence per line (a paragraph's lines join when rendered),
// so a sentence is a line, or a line split after ". ", once markdown syntax is stripped.

const ROOT = process.cwd();
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

// 7.1: CHANGELOG.md joins (tasks.md 7.1: each CHANGELOG line has a ledger row).
// 7.2: PRIVACY.md and THREAT-MODEL.md join (tasks.md 7.2: every sentence has a ledger row).
const SURFACES = {
  README: 'README.md',
  SECURITY: 'docs/trust/SECURITY.md',
  CHANGELOG: 'CHANGELOG.md',
  PRIVACY: 'docs/trust/PRIVACY.md',
  'THREAT-MODEL': 'docs/trust/THREAT-MODEL.md',
  // 9.2: REPRODUCING.md (rows since 7.3, never checked sentence by sentence) and SOURCE_CODE_REVIEW.md (approved at
  // 7.4; its rows carried to 9.2 by HUMAN RULING) join.
  REPRODUCING: 'docs/trust/REPRODUCING.md',
  SOURCE_CODE_REVIEW: 'SOURCE_CODE_REVIEW.md',
  // GO-LIVE (2026-11-12): GitHub finds a security policy only in .github/, the root or docs/, so a pointer joins.
  'GITHUB-SECURITY': '.github/SECURITY.md',
  // 0.1.2 (2026-11-18): the repro kit's README, the steps a tester follows before a bug report.
  'REPRO-KIT': 'samples/repro-kit/README.md',
} as const;
type Surface = keyof typeof SURFACES;
const LEDGER = 'docs/store/claims.md';
const STATUSES = ['true now', 'live at release', 'planned', 'withdrawn'] as const;

/** Strip inline markdown: links become "text (url)", code ticks and emphasis go. */
function inline(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1 ($2)')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*\s][^*]*)\*/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The document's sentences, outside headings and code fences, each tagged with its section heading. */
function sentences(md: string): Array<{ section: string; text: string }> {
  const out: Array<{ section: string; text: string }> = [];
  let section = '';
  let fenced = false;
  for (const raw of md.split('\n')) {
    if (/^\s*```/.test(raw)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(raw);
    if (heading) {
      section = heading[1].trim();
      continue;
    }
    const line = inline(raw.replace(/^\s*(?:>\s*|[-*]\s+|\d+\.\s+)/, ''));
    if (!line) continue;
    for (const s of line.split(/(?<=\.)\s+(?=[A-Z])/)) out.push({ section, text: s.trim() });
  }
  return out;
}

/** Everything in the document outside code fences, with its section heading. */
function linesWithSection(md: string): Array<{ section: string; text: string }> {
  const out: Array<{ section: string; text: string }> = [];
  let section = '';
  let fenced = false;
  for (const raw of md.split('\n')) {
    if (/^\s*```/.test(raw)) fenced = !fenced;
    const heading = /^#{1,6}\s+(.*)$/.exec(raw);
    if (!fenced && heading) section = heading[1].trim();
    out.push({ section, text: raw });
  }
  return out;
}

type Row = { n: string; surface: string; sentence: string; evidence: string; status: string };

function ledgerRows(): Row[] {
  if (!existsSync(join(ROOT, LEDGER))) return [];
  return read(LEDGER)
    .split('\n')
    .filter((l) => /^\|\s*\d+\s*\|/.test(l))
    .map((l) => {
      const cells = l.split('|').slice(1, -1).map((c) => c.trim());
      return { n: cells[0], surface: cells[1], sentence: inline(cells[2] ?? ''), evidence: cells[3] ?? '', status: cells[4] ?? '' };
    });
}

// A missing surface reads as empty text, so the existence test below names it instead of the whole file failing to load.
const docs = Object.fromEntries(
  (Object.keys(SURFACES) as Surface[]).map((s) => [s, existsSync(join(ROOT, SURFACES[s])) ? read(SURFACES[s]) : '']),
) as Record<Surface, string>;

describe('every surface file exists', () => {
  it.each(Object.keys(SURFACES) as Surface[])('%s exists', (surface) => {
    expect(existsSync(join(ROOT, SURFACES[surface])), SURFACES[surface]).toBe(true);
  });
});

const isPlanned = (section: string): boolean => /planned/i.test(section);

/** GO-LIVE 8.1: the store listings that exist, Chrome (2026-11-12) and Firefox Add-ons (2026-11-15). Each one's own URL
 *  may appear, exactly; any other store URL is a stray — Edge Add-ons stays banned until its listing is live (7.3). */
const CHROME_LISTING = 'https://chromewebstore.google.com/detail/peekover/bcfjejemkkoklbplcgfccboipmgiokpc';
const AMO_LISTING = 'https://addons.mozilla.org/firefox/addon/peekover/';
const LISTING_URLS: readonly string[] = [CHROME_LISTING, AMO_LISTING];
const STORE_URL = /(?:https?:\/\/)?(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore|addons\.mozilla\.org|microsoftedge\.microsoft\.com\/addons)[^\s"'<>)\]|`]*/gi;

/** Every store URL in `text` that is not one of the live listings, exactly. */
export function strayStoreUrls(text: string): string[] {
  return [...text.matchAll(STORE_URL)].map((m) => m[0]).filter((u) => !LISTING_URLS.includes(u));
}

describe('the store-URL check (GO-LIVE 8.2)', () => {
  it('passes the live Chrome and Firefox listings, and fires on every other store URL', () => {
    expect(strayStoreUrls(`See [Chrome Web Store](${CHROME_LISTING}).`)).toEqual([]);
    expect(strayStoreUrls(`<a href="${CHROME_LISTING}">x</a>`)).toEqual([]);
    expect(strayStoreUrls(`See [Firefox Add-ons](${AMO_LISTING}).`)).toEqual([]);
    expect(strayStoreUrls(`<a href="${AMO_LISTING}">x</a>`)).toEqual([]);
    for (const u of [
      'https://addons.mozilla.org/en-US/firefox/addon/peekover/',
      'https://addons.mozilla.org/addon/peekover/',
      'https://addons.mozilla.org/firefox/addon/other/',
      `${AMO_LISTING}?src=search`,
      'https://microsoftedge.microsoft.com/addons/detail/peekover/abc',
      'https://chrome.google.com/webstore/detail/peekover/bcfjejemkkoklbplcgfccboipmgiokpc',
      'https://chromewebstore.google.com/detail/other/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      `${CHROME_LISTING}?hl=en`,
    ]) {
      expect(strayStoreUrls(`a (${u}) b`), u).toEqual([u]);
    }
  });
});

/** "ZIP" in capitals names the unbuilt ZIP export (allowed only under "Planned"). One exception: GitHub's own button
 *  label "Download ZIP", which the repro kit names so a tester can get the files (0.1.2, HUMAN COPY APPROVAL 2026-11-18). */
const ZIP_EXPORT = /\bZIP\b/;
const withoutGithubZipLabel = (t: string): string => t.replace(/\bDownload ZIP\b/g, '');

const EMAIL = /hello@peekover\.dev/i;
/** Where each surface may name the address (G-1): its contact section. Surfaces not listed name it nowhere. */
const EMAIL_SECTION: Partial<Record<Surface, string>> = {
  SECURITY: 'Reporting a vulnerability',
  PRIVACY: 'Questions',
  'GITHUB-SECURITY': 'Security policy',
};

/** Whether the address appears in `section`, and every sentence naming it outside that section. */
export function emailPlacement(md: string, section: string | undefined): { inSection: boolean; elsewhere: string[] } {
  const hits = sentences(md).filter((s) => EMAIL.test(s.text));
  return {
    inSection: hits.some((s) => s.section === section),
    elsewhere: hits.filter((s) => s.section !== section).map((s) => `[${s.section}] ${s.text}`),
  };
}

describe('the claims ledger (013 task 1.2, D-12)', () => {
  it('exists, and every row has a known status; every "true now" row names evidence that exists', () => {
    const rows = ledgerRows();
    expect(rows.length, `${LEDGER} has ledger rows`).toBeGreaterThan(0);
    const badStatus = rows.filter((r) => !(STATUSES as readonly string[]).includes(r.status)).map((r) => `#${r.n}: ${r.status}`);
    expect(badStatus, 'rows with an unknown status').toEqual([]);
    const noEvidence = rows.filter((r) => r.status !== 'withdrawn' && r.evidence === '').map((r) => `#${r.n}`);
    expect(noEvidence, 'rows with an empty evidence cell').toEqual([]);
    // A backticked path in an evidence cell must exist: an evidence pointer that rots is no evidence.
    const missing = rows.flatMap((r) =>
      [...r.evidence.matchAll(/`([^`]+)`/g)]
        .map((m) => m[1].replace(/:\d+$/, ''))
        .filter((p) => /^[\w.-]+\//.test(p) || /\.(ts|md|yml|json|html)$/.test(p))
        .filter((p) => !existsSync(join(ROOT, p)))
        .map((p) => `#${r.n}: ${p}`),
    );
    expect(missing, 'evidence paths that do not exist').toEqual([]);
  });

  it.each(Object.keys(SURFACES) as Surface[])('every sentence in %s has a ledger row for that surface', (surface) => {
    const rows = ledgerRows().filter((r) => r.surface === surface && r.status !== 'withdrawn');
    const known = new Set(rows.map((r) => r.sentence));
    const unledgered = sentences(docs[surface]).map((s) => s.text).filter((t) => !known.has(t));
    expect(unledgered, `${surface} sentences with no ledger row`).toEqual([]);
  });
});

describe('THREAT-MODEL.md names only tests and checks that exist (013 task 7.2)', () => {
  it('every path it names exists, and it names at least ten test files', () => {
    // Every backticked path (anything with a `/` or a file extension), not only known extensions:
    // a misspelt extension is a missing file too (the red-first control, `.tz`, slipped a narrower match).
    const paths = [...docs['THREAT-MODEL'].matchAll(/`([^`\s]+(?:\/[^`\s]*|\.[a-z]+))`/g)].map((m) => m[1]);
    expect(paths.filter((p) => /\.test\.ts$/.test(p)).length).toBeGreaterThanOrEqual(10);
    expect(paths.filter((p) => !existsSync(join(ROOT, p))), 'paths THREAT-MODEL.md names that do not exist').toEqual([]);
  });
});

describe('README and SECURITY.md say only what ships (013 task 1.2)', () => {
  // G-1 (plan §9 note 1): once a test message arrived (GO-LIVE 4.1, 2026-11-12), hello@peekover.dev is a second
  // security channel and the contact address, in the contact section of these three surfaces and nowhere else.
  it.each(Object.keys(SURFACES) as Surface[])('%s names hello@peekover.dev only in its contact section (G-1, GO-LIVE 4.1)', (surface) => {
    const placed = emailPlacement(docs[surface], EMAIL_SECTION[surface]);
    expect(placed.elsewhere, `${surface}: the address outside its contact section`).toEqual([]);
    expect(placed.inSection, `${surface}: the address in "${EMAIL_SECTION[surface] ?? '(none)'}"`).toBe(EMAIL_SECTION[surface] !== undefined);
  });

  it('the placement check fires: an address in the wrong section, and a contact section without it', () => {
    const md = '# T\n\n## Questions\n\nOpen an issue.\n\n## Other\n\nEmail hello@peekover.dev.\n';
    expect(emailPlacement(md, 'Questions')).toEqual({ inSection: false, elsewhere: ['[Other] Email hello@peekover.dev.'] });
    expect(emailPlacement(md.replace('Open an issue.', 'Email hello@peekover.dev.'), 'Questions').inSection).toBe(true);
    expect(emailPlacement('## A\n\nEmail HELLO@peekover.dev.\n', undefined).elsewhere).toHaveLength(1);
  });

  it.each(Object.keys(SURFACES) as Surface[])('%s has no install-shaped link, and no store URL or claim for a store with no listing', (surface) => {
    const text = docs[surface];
    expect(text, 'a link whose text says Add to / Install').not.toMatch(/\[[^\]]*\b(add to|install)\b[^\]]*\]\(/i);
    expect(strayStoreUrls(text), 'a store URL other than a live listing').toEqual([]);
    expect(text, 'an "available in the store" claim').not.toMatch(/available (in|on|from) (the )?(chrome web store|store|stores|firefox add-ons|amo|edge add-ons)/i);
  });

  it.each(Object.keys(SURFACES) as Surface[])('every peekover.dev URL in %s has a "live at release" ledger row', (surface) => {
    const urls = [...docs[surface].matchAll(/https?:\/\/(?:[\w-]+\.)*peekover\.dev[^\s)>\]]*/gi)].map((m) => m[0].replace(/[.,;]$/, ''));
    const rows = ledgerRows().filter((r) => r.surface === surface && r.status === 'live at release');
    const unmarked = [...new Set(urls)].filter((u) => !rows.some((r) => r.sentence.includes(u)));
    expect(unmarked, `peekover.dev URLs in ${surface} without a "live at release" row`).toEqual([]);
  });

  it.each(Object.keys(SURFACES) as Surface[])(
    '%s presents nothing unbuilt as current: reproducibility, threat model, attestations, signed tags, audits only under "Planned"',
    (surface) => {
      // 7.2: "threat model" left this list — docs/trust/THREAT-MODEL.md exists now (its own test below).
      // GO-LIVE (2026-11-12): "attestation" left it too — v0.1.0's files are attested (Release run 43150291963,
      // GO-LIVE Done notes 5.2 / 5.4). The store listings keep it banned until GO-LIVE 8.4.
      const UNBUILT = /reproducib|signed tag|community audit|verified in CI/i;
      const outside = linesWithSection(docs[surface])
        .filter((l) => UNBUILT.test(l.text) && !isPlanned(l.section))
        .map((l) => `[${l.section || 'top'}] ${l.text.trim()}`);
      expect(outside, `unbuilt mechanisms presented outside a "Planned" section of ${surface}`).toEqual([]);
    },
  );

  it.each(Object.keys(SURFACES) as Surface[])('%s carries none of the known false figures', (surface) => {
    const text = docs[surface];
    for (const [what, re] of [
      ['"190+ languages"', /\b190\+?\s*languages\b/i],
      ['KaTeX', /\bKaTeX\b/i],
      ['MathJax', /\bMathJax\b/i],
      ['"30+ themes"', /\b30\+?\s*themes\b/i],
      ['"9 fonts"', /\b(9|nine)\s+(fonts|faces|typefaces)\b/i],
    ] as const) {
      expect(text, `${surface} claims ${what}`).not.toMatch(re);
    }
    // Not built: DOCX / ZIP export, AI features, publishing — allowed only under "Planned".
    // "ZIP" (the export) is matched by case: a lower-case "zip" is the extension's own package (REPRODUCING, 7.3).
    const NOT_BUILT = /\bDOCX\b|on-device AI|\bBYOK\b|bring[- ]your[- ]own[- ]key|AI (rewrite|features?|assist)|\bpublish(ing)?\b/i;
    const outside = linesWithSection(text)
      .filter((l) => (NOT_BUILT.test(l.text) || ZIP_EXPORT.test(withoutGithubZipLabel(l.text))) && !isPlanned(l.section))
      .map((l) => `[${l.section || 'top'}] ${l.text.trim()}`);
    expect(outside, `unbuilt features presented outside "Planned" in ${surface}`).toEqual([]);
  });

  it('the ZIP-export ban fires on "ZIP" anywhere but GitHub\'s own "Download ZIP" button label', () => {
    const hits = (t: string) => ZIP_EXPORT.test(withoutGithubZipLabel(t));
    expect(hits('On GitHub, choose Code → Download ZIP and unzip it.')).toBe(false);
    expect(hits('Exports a ZIP of the folder.')).toBe(true);
    expect(hits('Download ZIP, or export a ZIP.')).toBe(true);
    expect(hits('Download ZIPs of the folder.')).toBe(false); // \b: "ZIPs" is not the word ZIP; unchanged from before
  });

  it("every line of README's feature list has a ledger row, status true now, with evidence", () => {
    const lines = linesWithSection(docs.README).filter((l) => /^what it does/i.test(l.section) && /^\s*-\s+/.test(l.text));
    expect(lines.length, 'README has a "What it does …" feature list').toBeGreaterThanOrEqual(8);
    const rows = ledgerRows().filter((r) => r.surface === 'README');
    const bad = lines
      .map((l) => inline(l.text.replace(/^\s*-\s+/, '')))
      .flatMap((t) => t.split(/(?<=\.)\s+(?=[A-Z])/))
      .filter((t) => !rows.some((r) => r.sentence === t && r.status === 'true now' && r.evidence !== ''));
    expect(bad, 'feature-list sentences without a "true now" row with evidence').toEqual([]);
  });

  it('README has exactly one "Planned" section', () => {
    const planned = docs.README.split('\n').filter((l) => /^#{1,6}\s+.*planned/i.test(l));
    expect(planned).toHaveLength(1);
  });
});

// ── 013 task 1.3 — the site (site/index.html) joins: the same rules, over HTML ─────────────────
// The site's VISIBLE text is extracted without a parser dependency: tags are tokenized, the
// content of <script>, <style>, <svg> and <head> is skipped (the hero's demo document, `class="demo"`,
// is sample content, not a claim, and is skipped too), every tag boundary is a word break, and a
// block element (headings, paragraphs, list items, divs, buttons …) ends a text block. A link to an
// http(s) URL is written "text (url)", as in the markdown surfaces. The feature explorer's items
// live in the page script (`const F = {…}`) and are rendered at load, so they are visible text too:
// their category names and item strings are extracted from that literal. The ONE planned section is
// the element with id="planned"; text inside it is planned.

const SITE = 'site/index.html';
const site = read(SITE);

type Block = { text: string; planned: boolean; section: string; label: boolean };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…' };
const decode = (t: string): string =>
  t.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(1).replace(/^x/i, ''), /^#x/i.test(e) ? 16 : 10)) : ENTITIES[e.toLowerCase()] ?? m,
  );

const SKIP = new Set(['script', 'style', 'svg', 'head', 'title']);
const BLOCK = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'ul', 'ol', 'div', 'section', 'header', 'footer', 'nav', 'table', 'tr', 'td', 'th', 'button', 'main', 'aside']);
const VOID = new Set(['br', 'img', 'input', 'meta', 'link', 'hr', 'source', 'wbr']);

function siteBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  const stack: Array<{ tag: string; skip: boolean; planned: boolean; section: string; label: boolean; href?: string }> = [];
  let buf = '';
  const top = () => stack[stack.length - 1];
  const flush = () => {
    const t = decode(buf).replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
    if (t) blocks.push({ text: t, planned: top()?.planned ?? false, section: top()?.section ?? '', label: top()?.label ?? false });
    buf = '';
  };
  const body = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/i, '');
  for (const m of body.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)/g)) {
    const [, close, rawTag, attrs, text] = m;
    if (text !== undefined) {
      if (!top()?.skip) buf += text;
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (close) {
      const i = stack.map((s) => s.tag).lastIndexOf(tag);
      if (i < 0) continue;
      const el = stack[i];
      if (!el.skip && el.href) buf += ` (${el.href}) `;
      if (BLOCK.has(tag) && !el.skip) flush();
      stack.length = i;
      buf += ' ';
      continue;
    }
    if (VOID.has(tag)) {
      buf += ' ';
      continue;
    }
    const parent = top();
    const cls = /\bclass="([^"]*)"/.exec(attrs)?.[1] ?? '';
    const id = /\bid="([^"]*)"/.exec(attrs)?.[1];
    const href = /\bhref="(https?:[^"]*)"/.exec(attrs)?.[1];
    // Icon-only elements (a card's glyph, the theme and menu buttons, the search box's glyph) carry no words.
    const skip = (parent?.skip ?? false) || SKIP.has(tag) || /(^|\s)(demo|ic|mode|burger|exsearch)(\s|$)/.test(cls);
    if (BLOCK.has(tag) && !parent?.skip) flush();
    stack.push({
      tag,
      skip,
      planned: (parent?.planned ?? false) || id === 'planned',
      section: (tag === 'section' || tag === 'header' || tag === 'footer' || tag === 'nav') && id ? id : parent?.section ?? '',
      // A label, not a claim: headings, the navigation (top and mobile) and the footer's link lists.
      label: (parent?.label ?? false) || /^h[1-6]$/.test(tag) || tag === 'nav' || tag === 'footer' || /(^|\s)mnav(\s|$)/.test(cls),
      href,
    });
    buf += ' ';
  }
  flush();
  // The explorer's rendered items: the category names and item strings of the page script's `F`.
  const F = /const F\s*=\s*\{([\s\S]*?)\n\};/.exec(html)?.[1] ?? '';
  for (const m of F.matchAll(/"((?:[^"\\]|\\.)*)"\s*:|\["((?:[^"\\]|\\.)*)"/g)) {
    // A category name is a label; an item is a claim.
    blocks.push({ text: decode(m[1] ?? m[2]), planned: false, section: 'everything', label: m[1] !== undefined });
  }
  return blocks;
}

const siteSentences = (): Array<Block> =>
  siteBlocks(site).flatMap((b) => b.text.split(/(?<=\.)\s+(?=[A-Z])/).map((s) => ({ ...b, text: s.trim() })));

describe('the site says only what ships (013 task 1.3, D-12; F-3)', () => {
  it('has no dead link: no href="#", and every in-page anchor names an id that exists', () => {
    expect(site.match(/href="#"/g) ?? [], 'href="#" links').toEqual([]);
    const ids = new Set([...site.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    const missing = [...site.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]).filter((t) => !ids.has(t));
    expect(missing, 'in-page anchors without a target').toEqual([]);
  });

  it('has no install-shaped link or button, and no store URL or claim for a store with no listing', () => {
    const text = siteBlocks(site).map((b) => b.text).join('\n');
    expect(text, 'an "Add to …" / "Install" call to action').not.toMatch(/\badd to (chrome|edge|firefox)\b|\binstall (now|free)\b|\bone click from your browser/i);
    expect(strayStoreUrls(site), 'a store URL other than a live listing').toEqual([]);
    expect(text, 'an "available in the store" claim').not.toMatch(/available (in|on|from) (the )?(chrome web store|store|stores|firefox add-ons|amo|edge add-ons)/i);
  });

  it('every sentence of visible site text has a ledger row for the site', () => {
    const rows = ledgerRows().filter((r) => r.surface === 'site' && r.status !== 'withdrawn');
    const known = new Set(rows.map((r) => r.sentence));
    const unledgered = [...new Set(siteSentences().map((s) => s.text))].filter((t) => !known.has(t));
    expect(unledgered, 'site sentences with no ledger row').toEqual([]);
  });

  it('carries none of the known false figures, and unbuilt features appear only in the planned section', () => {
    const outside = siteSentences().filter((s) => !s.planned).map((s) => s.text);
    for (const [what, re] of [
      ['"190+ languages"', /\b190\+?\s*languages\b/i],
      ['KaTeX', /\bKaTeX\b/i],
      ['MathJax', /\bMathJax\b/i],
      ['"30+ themes"', /\b30\+?\s*themes\b/i],
      ['"9 fonts"', /\b(9|nine)\s+(research-picked\s+)?(fonts|faces|typefaces)\b/i],
      ['an unmeasured speed figure', /<\s*150\s*ms|\b150\s*ms\b/i],
      ['the feature/first counts', /\b78 features\b|\b36 (industry )?firsts\b|\bFIRST\b|industry first/],
    ] as const) {
      expect(outside.filter((t) => re.test(t)), `the site claims ${what}`).toEqual([]);
    }
    // GO-LIVE (2026-11-12): "attestation" left this list (v0.1.0's files are attested); the listings keep it banned.
    const NOT_BUILT =
      /\bDOCX\b|\bZIP\b|on-device AI|\bBYOK\b|bring[- ]your[- ]own[- ]key|chat with the document|\bAI (rewrite|features?|assist|web-clip)|\bpublish(ing)?\b|side-by-side|presentation mode|read-aloud|text-to-speech|\bTTS\b|reproducible build|threat model|signed release|hall[- ]of[- ]fame|\bcoming (soon|to)\b|\bphase 2\b/i;
    const bad = outside.filter((t) => NOT_BUILT.test(t));
    expect(bad, 'unbuilt features presented outside the planned section').toEqual([]);
    expect(site.match(/\bid="planned"/g) ?? [], 'exactly one planned section').toHaveLength(1);
  });

  it('states app-page-only features as such (the 1.2 surface table)', () => {
    // Snapshots, comparison, diagrams, math, code highlighting, export / print / copy of the document,
    // the editor and folder browsing work on the app page only (decisions.md "M13 TASK 1.2", addendum).
    // A sentence naming one must say "app page", or sit in the #editor section, whose label says it.
    // Labels (headings, navigation, category names) are exempt: they name a card, not a surface.
    const APP_ONLY = /\bsnapshot|\bcompar(e|ison)\b|\bdiagram|\bmermaid\b|\bmath\b|\btemml\b|\bhighlight|\bexport|print to PDF|\beditor\b|\bfolder\b/i;
    const unstated = siteSentences()
      .filter((s) => !s.planned && !s.label && s.section !== 'editor' && APP_ONLY.test(s.text) && !/app page/i.test(s.text))
      .map((s) => `[${s.section || 'top'}] ${s.text}`);
    expect(unstated, 'app-page-only features not stated as such').toEqual([]);
  });

  it('names no hello@peekover.dev address, and every peekover.dev / repo URL has a "live at release" row', () => {
    expect(site).not.toMatch(/hello@peekover\.dev/i);
    const urls = [...site.matchAll(/https?:\/\/(?:[\w-]+\.)*(?:peekover\.dev|github\.com\/mosuvo\/peekover)[^\s"'<)]*/gi)].map((m) => m[0]);
    const rows = ledgerRows().filter((r) => r.surface === 'site' && r.status === 'live at release');
    const unmarked = [...new Set(urls)].filter((u) => !rows.some((r) => r.sentence.includes(u)));
    expect(unmarked, 'site URLs without a "live at release" row').toEqual([]);
  });

  it('the <head> descriptions (description, og:description, twitter:description) of both pages say only ledgered sentences', () => {
    // Search results and link previews show these <head> values as the page's text, so they are claims like the visible
    // text. The plain description joined 2026-11-17, when the home page's still named a planned feature (on-device AI).
    const known = new Set(ledgerRows().filter((r) => r.surface === 'site' && r.status !== 'withdrawn').map((r) => r.sentence));
    const said = ['site/index.html', 'site/privacy/index.html'].flatMap((p) =>
      socialHead(read(p))
        .filter((t) => /^((og|twitter):)?description$/.test(t.key))
        .flatMap((t) => t.value.split(/(?<=\.)\s+(?=[A-Z])/).map((s) => `${p} ${t.key}: ${s.trim()}`)),
    );
    expect(said.length, 'both pages carry the three descriptions').toBeGreaterThanOrEqual(6);
    expect(said.filter((s) => !known.has(s.replace(/^\S+ \S+: /, ''))), 'social description sentences with no site row').toEqual([]);
  });
});

/** The description, Open Graph and Twitter <meta> values in a page's <head>: what search results and link previews show. */
export function socialHead(html: string): Array<{ key: string; value: string }> {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? '';
  return [...head.matchAll(/<meta\s+(?:property|name)="((?:og|twitter):[^"]+|description)"\s+content="([^"]*)">/g)].map((m) => ({ key: m[1], value: decode(m[2]) }));
}

// ── 013 task 9.2: the setup guide (`src/app/onboarding.ts`, surface "onboarding", rows since 6.1) sentence by sentence.
// Its copy is one object literal, `ONBOARDING_COPY`; its string values are read from the source text (no import: the
// module is browser code), split into sentences as the other surfaces are, and each must have an "onboarding" row.
// `addressCode` / `addonsCode` are code tokens shown inside a step, not sentences of their own.
const ONBOARDING = 'src/app/onboarding.ts';

export function onboardingSentences(src: string): string[] {
  const block = /export const ONBOARDING_COPY = \{([\s\S]*?)\n\}(?: as const)?;/.exec(src)?.[1];
  if (!block) throw new Error(`${ONBOARDING}: no ONBOARDING_COPY literal`);
  const out: string[] = [];
  for (const m of block.matchAll(/^\s*(\w+):\s*'((?:[^'\\]|\\.)*)',?\s*$/gm)) {
    if (m[1].endsWith('Code')) continue;
    out.push(...m[2].replace(/\\'/g, "'").split(/(?<=\.)\s+(?=[A-Z])/).map((t) => t.trim()).filter(Boolean));
  }
  return out;
}

// ── 0.1.2 (D4): the bundled sample (`src/app/sample.md`, surface "sample"), opened by the setup guide's "Try it". Its
// prose is checked sentence by sentence; its table rows and task items are example content, not claims, and a table
// row cannot sit in a ledger cell, so they are left out here and have no rows.
const SAMPLE = 'src/app/sample.md';
export function sampleSentences(md: string): string[] {
  return sentences(md)
    .map((s) => s.text)
    .filter((t) => !t.startsWith('|') && !/^\[[ x]\] /.test(t));
}

describe('the bundled sample says only what the ledger holds (0.1.2 D4)', () => {
  it('every prose sentence of the sample has a "sample" ledger row', () => {
    const said = sampleSentences(read(SAMPLE));
    expect(said.length, 'the reader finds the sample prose (non-vacuous)').toBeGreaterThanOrEqual(4);
    const known = new Set(ledgerRows().filter((r) => r.surface === 'sample' && r.status !== 'withdrawn').map((r) => r.sentence));
    expect(said.filter((t) => !known.has(t)), 'sample sentences with no ledger row').toEqual([]);
  });

  it('the reader fires on a changed sentence', () => {
    const changed = read(SAMPLE).replace('This file comes with Peekover.', 'This file comes with Peekover today.');
    const known = new Set(ledgerRows().filter((r) => r.surface === 'sample').map((r) => r.sentence));
    expect(sampleSentences(changed).filter((t) => !known.has(t))).toEqual(['This file comes with Peekover today.']);
  });
});

// ── 0.1.2 (2026-11-18): the bug-report issue form (`.github/ISSUE_TEMPLATE/bug_report.yml`, surface "issue-template").
// GitHub shows its name, descriptions, labels, markdown values and dropdown options. They are read from the source
// text (no YAML dependency), so the form keeps every shown string double-quoted on one line, and each sentence must
// have an "issue-template" row. Keys GitHub does not show (type, id, labels, validations) are not read.
const ISSUE_TEMPLATE = '.github/ISSUE_TEMPLATE/bug_report.yml';
export function issueTemplateSentences(yml: string): string[] {
  const out: string[] = [];
  for (const line of yml.replace(/\r\n/g, '\n').split('\n')) {
    const m =
      /^\s*(?:-\s+)?(?:name|description|label|value|placeholder):\s*"((?:[^"\\]|\\.)*)"\s*$/.exec(line) ??
      /^\s*-\s+"((?:[^"\\]|\\.)*)"\s*$/.exec(line);
    // A bare number is a step-number option ("Which repro-kit step failed?"), not a sentence.
    if (!m || /^\d+$/.test(m[1])) continue;
    out.push(...m[1].replace(/\\"/g, '"').split(/(?<=\.)\s+(?=[A-Z])/).map((t) => t.trim()).filter(Boolean));
  }
  return out;
}

describe('the bug-report form says only what the ledger holds (0.1.2)', () => {
  it('every shown string of the form has an "issue-template" ledger row', () => {
    const said = issueTemplateSentences(read(ISSUE_TEMPLATE));
    expect(said.length, 'the reader finds the form text (non-vacuous)').toBeGreaterThanOrEqual(10);
    const known = new Set(ledgerRows().filter((r) => r.surface === 'issue-template' && r.status !== 'withdrawn').map((r) => r.sentence));
    expect(said.filter((t) => !known.has(t)), 'issue-form strings with no ledger row').toEqual([]);
  });

  it('the reader fires on a changed label, a changed option, and an unquoted value', () => {
    const src = read(ISSUE_TEMPLATE);
    const known = new Set(ledgerRows().filter((r) => r.surface === 'issue-template').map((r) => r.sentence));
    const unknown = (yml: string) => issueTemplateSentences(yml).filter((t) => !known.has(t));
    expect(unknown(src.replace('label: "Browser and version"', 'label: "Browser and build"'))).toEqual(['Browser and build']);
    expect(unknown(src.replace('- "I didn\'t use the repro kit"', '- "I skipped the kit"'))).toEqual(['I skipped the kit']);
    // An unquoted value is not read: the form must keep its shown strings quoted, or this count drops and the test above
    // stops covering them. Pinned so the shape rule is visible.
    expect(issueTemplateSentences('      label: Browser and version\n')).toEqual([]);
  });
});

describe('the setup guide says only what the ledger holds (013 task 9.2)', () => {
  it('every sentence of ONBOARDING_COPY has an "onboarding" ledger row', () => {
    const sentences = onboardingSentences(read(ONBOARDING));
    expect(sentences.length, 'the copy was read').toBeGreaterThan(10);
    const known = new Set(ledgerRows().filter((r) => r.surface === 'onboarding' && r.status !== 'withdrawn').map((r) => r.sentence));
    expect(sentences.filter((t) => !known.has(t)), 'setup-guide sentences with no ledger row').toEqual([]);
  });

  it('the reader fires on a changed sentence', () => {
    const changed = read(ONBOARDING).replace("title: 'Set up Peekover'", "title: 'Set up Peekover now'");
    const known = new Set(ledgerRows().filter((r) => r.surface === 'onboarding').map((r) => r.sentence));
    expect(onboardingSentences(changed).filter((t) => !known.has(t))).toEqual(['Set up Peekover now']);
  });
});

// ── 013 task 9.1 (D-12; §9-1): the site loads nothing from another origin. Fonts are self-hosted from `site/fonts/`;
// no Google Fonts host appears in either page at all, and no resource-loading markup (a <link href>, a src=, a CSS
// url() or @import) points at an http(s) URL. Plain links (<a href>) navigate; they load nothing, so they are allowed.
const SITE_PAGES = ['site/index.html', 'site/privacy/index.html'] as const;

/** Resource-loading references to an absolute http(s) URL (or a protocol-relative one) in a page. */
export function thirdPartyLoads(html: string): string[] {
  const found: string[] = [];
  for (const m of html.matchAll(/<link\b[^>]*\bhref\s*=\s*["']((?:https?:)?\/\/[^"']+)["'][^>]*>/gi)) found.push(`<link> ${m[1]}`);
  for (const m of html.matchAll(/<(?!a\b)[a-z][a-z0-9]*\b[^>]*\b(?:src|srcset|poster|data)\s*=\s*["']((?:https?:)?\/\/[^"']+)["']/gi)) found.push(`src ${m[1]}`);
  for (const m of html.matchAll(/url\(\s*["']?((?:https?:)?\/\/[^"')]+)["']?\s*\)/gi)) found.push(`url() ${m[1]}`);
  for (const m of html.matchAll(/@import\s+(?:url\()?\s*["']?((?:https?:)?\/\/[^"')\s;]+)/gi)) found.push(`@import ${m[1]}`);
  return found;
}

describe('the site makes no third-party request (013 task 9.1, D-12; §9-1)', () => {
  for (const page of SITE_PAGES) {
    it(`${page}: no fonts.googleapis.com / fonts.gstatic.com, and no resource loaded from another origin`, () => {
      expect(existsSync(join(ROOT, page)), `${page} exists`).toBe(true);
      const html = read(page);
      expect(html.match(/fonts\.googleapis\.com|fonts\.gstatic\.com/gi) ?? [], 'a Google Fonts host').toEqual([]);
      expect(thirdPartyLoads(html), 'resource-loading markup pointing off-site').toEqual([]);
    });
  }

  it('the instrument fires on each loading shape, and not on a plain link', () => {
    expect(thirdPartyLoads('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?x">')).toHaveLength(1);
    expect(thirdPartyLoads('<img src="//cdn.example.com/a.png">')).toHaveLength(1);
    expect(thirdPartyLoads('<style>@font-face{src:url(https://x.example/f.woff2)}</style>')).toHaveLength(1);
    expect(thirdPartyLoads('<style>@import "https://x.example/a.css";</style>')).toHaveLength(1);
    expect(thirdPartyLoads('<script src="https://x.example/a.js"></script>')).toHaveLength(1);
    expect(thirdPartyLoads('<a href="https://github.com/mosuvo/peekover">x</a><link rel="icon" href="fonts/a.woff2">')).toEqual([]);
  });
});

// ── M13 task 7.5 (gate-1 Q19, Q20): the store listings. Each `## ` section of docs/store/<store>.md is one store field,
// pasted as written; its heading names the field and its limit, read from that store's current docs (decisions.md,
// "M13 TASK 7.5"). Sections marked "not published" or "not displayed", and the file's own preamble, are not listing text.
const LISTINGS = { chrome: 'docs/store/chrome.md', firefox: 'docs/store/firefox.md', edge: 'docs/store/edge.md' } as const;
type Listing = keyof typeof LISTINGS;
type Field = { heading: string; body: string };

function fields(md: string): Field[] {
  return md
    .split(/^## /m)
    .slice(1)
    .map((chunk) => {
      const [heading, ...rest] = chunk.split('\n');
      return { heading: heading.trim(), body: rest.join('\n').trim() };
    });
}

const unpublished = (heading: string): boolean => /not published|not displayed/.test(heading) || /listing — Peekover$/.test(heading);
const listingText = (l: Listing): string => read(LISTINGS[l]);
const publishedFields = (l: Listing): Field[] => fields(listingText(l)).filter((f) => !unpublished(f.heading));
const num = (s: string): number => Number(s.replace(/,/g, ''));
const manifestDescription = /description:\s*\n?\s*'([^']+)'/.exec(read('wxt.config.ts'))?.[1] ?? '';

/**
 * Every email address in a listing file, except hello@peekover.dev inside a section that is not published (the
 * submission notes record the store's support-email field there; GO-LIVE 4.1). A published field names no address.
 */
export function listingAddressStrays(md: string): string[] {
  const ADDRESS = /[\w.+-]+@[\w-]+\.[a-z]{2,}/gi;
  let published = md;
  const strays: string[] = [];
  for (const f of fields(md).filter((x) => unpublished(x.heading))) {
    published = published.replace(f.body, '');
    strays.push(...[...f.body.matchAll(ADDRESS)].map((m) => m[0]).filter((a) => !/^hello@peekover\.dev$/i.test(a)));
  }
  return [...strays, ...[...published.matchAll(ADDRESS)].map((m) => m[0])];
}

describe('the store listings say only what ships, within each store\'s limits (013 task 7.5)', () => {
  const all = Object.keys(LISTINGS) as Listing[];

  it.each(all)('every field of the %s listing is within the limit its heading cites', (l) => {
    const over: string[] = [];
    for (const f of fields(listingText(l))) {
      const len = [...f.body].length;
      const max = /max ([\d,]+) characters/.exec(f.heading);
      if (max && len > num(max[1])) over.push(`${f.heading}: ${len} > ${max[1]}`);
      const range = /([\d,]+) to ([\d,]+) characters/.exec(f.heading);
      if (range && (len < num(range[1]) || len > num(range[2]))) over.push(`${f.heading}: ${len} not in ${range[1]}–${range[2]}`);
      const terms = /at most (\d+) terms, each at most (\d+) characters, (\d+) words/.exec(f.heading);
      if (terms) {
        const list = f.body.split('\n').map((t) => t.trim()).filter(Boolean);
        if (list.length > num(terms[1])) over.push(`${f.heading}: ${list.length} terms`);
        for (const t of list) if (t.length > num(terms[2])) over.push(`${f.heading}: "${t}" is ${t.length} characters`);
        const words = list.join(' ').split(/\s+/).length;
        if (words > num(terms[3])) over.push(`${f.heading}: ${words} words`);
      }
    }
    // Firing control: the limits this task cites are parsed.
    expect(fields(listingText(l)).some((f) => /characters/.test(f.heading)), `${l} cites a limit`).toBe(true);
    expect(over, `${l} fields over their limit`).toEqual([]);
  });

  it('the Chrome summary and the Edge short description are the manifest description, word for word', () => {
    expect(manifestDescription.length, 'the manifest description is read').toBeGreaterThan(0);
    const chrome = fields(listingText('chrome')).find((f) => /^Summary/.test(f.heading));
    const edge = fields(listingText('edge')).find((f) => /^Short description/.test(f.heading));
    expect(chrome?.body).toBe(manifestDescription);
    expect(edge?.body).toBe(manifestDescription);
  });

  it.each(all)('every sentence of the %s listing has a ledger row for that store', (l) => {
    const rows = ledgerRows().filter((r) => r.surface === l && r.status !== 'withdrawn');
    const known = new Set(rows.map((r) => r.sentence));
    const text = sentences(listingText(l)).filter((s) => !unpublished(s.section)).map((s) => s.text);
    expect(text.length, `${l} has listing sentences`).toBeGreaterThan(20);
    expect(text.filter((t) => !known.has(t)), `${l} sentences with no ledger row`).toEqual([]);
  });

  it.each(all)('the %s listing links the privacy policy, names no address, and has no superlative or unbuilt feature', (l) => {
    const published = publishedFields(l).map((f) => f.body).join('\n');
    expect(published, 'the privacy policy URL').toContain('https://peekover.dev/privacy/');
    expect(listingAddressStrays(listingText(l)), 'an email address other than the support email in the notes').toEqual([]);
    const SUPERLATIVE = /\b(best|fastest|greatest|most (secure|private|powerful|advanced)|number one|ultimate|revolutionary|blazing|world'?s|unmatched|perfect|military[- ]grade)\b|#1\b/i;
    expect(published.split('\n').filter((t) => SUPERLATIVE.test(t)), 'superlatives').toEqual([]);
    const NOT_BUILT = /\bDOCX\b|on-device AI|\bBYOK\b|bring[- ]your[- ]own[- ]key|\bAI (rewrite|features?|assist)|\bpublish(ing)?\b|reproducible build|attestation|signed release|presentation mode|read-aloud/i;
    expect(published.split('\n').filter((t) => NOT_BUILT.test(t) || /\bZIP\b/.test(t)), 'unbuilt features').toEqual([]);
    const urls = [...published.matchAll(/https?:\/\/(?:[\w-]+\.)*peekover\.dev[^\s)>\]]*/gi)].map((m) => m[0].replace(/[.,;]$/, ''));
    const live = ledgerRows().filter((r) => r.surface === l && r.status === 'live at release');
    expect([...new Set(urls)].filter((u) => !live.some((r) => r.sentence.includes(u))), 'peekover.dev URLs without a "live at release" row').toEqual([]);
  });

  // HUMAN RULING 2026-11-10 ("a Firefox listing claim about files from disk must name the setting"): since Firefox 153,
  // files from disk render only with "Access local files on your computer" on (measured on the AMO-signed 0.0.9).
  it('every Firefox listing line about files from disk names the "Access local files on your computer" setting', () => {
    const lines = publishedFields('firefox').flatMap((f) => f.body.split('\n'));
    const fromDisk = lines.filter((t) => /from (your own )?disk/i.test(t));
    expect(fromDisk.length, 'the listing does speak of files from disk (non-vacuous)').toBeGreaterThan(0);
    expect(fromDisk.filter((t) => !t.includes('Access local files on your computer')), 'from-disk lines without the setting').toEqual([]);
  });

  it('the Firefox submission notes record the support email (GO-LIVE 4.1 passed; 7.2 pastes it)', () => {
    const notes = fields(listingText('firefox')).filter((f) => unpublished(f.heading)).map((f) => f.body).join('\n');
    expect(notes).toMatch(/^- Support email: hello@peekover\.dev\b/m);
  });

  it('the address check fires on an address in a published field, or another address in the notes', () => {
    const md = '# x listing — Peekover\n\n## Description (max 10 characters)\n\nHi.\n\n## Submission notes — not published\n\n- Support email: hello@peekover.dev\n';
    expect(listingAddressStrays(md)).toEqual([]);
    expect(listingAddressStrays(md.replace('Hi.', 'Mail hello@peekover.dev.'))).toEqual(['hello@peekover.dev']);
    expect(listingAddressStrays(md.replace('hello@peekover.dev', 'me@example.com'))).toEqual(['me@example.com']);
  });

  it('the from-disk guard fires on a line that omits the setting', () => {
    const planted = ['Opens markdown files from disk.', 'Files from disk once "Access local files on your computer" is on.'];
    expect(planted.filter((t) => /from (your own )?disk/i.test(t) && !t.includes('Access local files on your computer'))).toEqual(['Opens markdown files from disk.']);
  });
});

// ── M13 task 7.6 (plan §9 note 7): the go-live checklist. Every §9-7 item is a step with an evidence ("Check") line,
// and the URL-resolution step names every "live at release" ledger row, and every URL in those rows — a row added to
// the ledger later must be added to the walk too.
const GO_LIVE = 'docs/store/GO-LIVE.md';

/** The checklist's steps: each top-level "- [ ] **n.n …**" item with its body, up to the next one or heading. */
function goLiveSteps(md: string): Array<{ title: string; body: string }> {
  return md
    .split(/^(?=- \[ \] \*\*|## )/m)
    .filter((chunk) => chunk.startsWith('- [ ] **'))
    .map((chunk) => ({ title: /^- \[ \] \*\*([^*]+)\*\*/.exec(chunk)?.[1] ?? '', body: chunk }));
}

describe('the go-live checklist covers §9-7 and every "live at release" row (013 task 7.6)', () => {
  const steps = goLiveSteps(existsSync(join(ROOT, GO_LIVE)) ? read(GO_LIVE) : '');

  const ITEMS: Array<[string, RegExp]> = [
    ['point DNS at GitHub Pages', /Point DNS at GitHub Pages/],
    ['set the custom domain', /Set the custom domain/],
    ['run pages.yml', /Run the Pages workflow/],
    ['every "live at release" URL resolves', /Every "live at release" URL resolves/],
    ['a test message to the address', /Test `hello@peekover\.dev`/],
    ['make the repository public', /Make the repository public/],
    ['private vulnerability reporting', /private vulnerability reporting/i],
    ['the v0.1.0 tag pushed', /Tag the release commit and push the tag/],
    ['the release run attests', /release run is green, with attestations/],
    ['gh attestation verify', /attestation of each file/],
    ['the zips against SHA256SUMS', /check every file/],
    ['publish the release', /Publish the release/],
    ['Chrome Web Store', /^\d+\.\d+ Chrome Web Store/],
    ['AMO', /^\d+\.\d+ Firefox Add-ons \(AMO\)/],
    ['Edge Add-ons', /^\d+\.\d+ Microsoft Edge Add-ons\.$/],
  ];

  it.each(ITEMS)('has a step for "%s", with a Check line', (_name, title) => {
    const step = steps.find((s) => title.test(s.title));
    expect(step, `no step titled ${title}`).toBeDefined();
    expect(step?.body).toMatch(/\*\*Check:\*\*/);
  });

  it('the commands that make the evidence are spelt out', () => {
    const text = steps.map((s) => s.body).join('\n');
    expect(text).toContain('git push origin v0.1.0');
    expect(text).toContain('sha256sum -c SHA256SUMS');
    expect(text).toContain('gh attestation verify');
    expect(text).toContain('gh workflow run pages.yml --ref main');
    expect(steps.find((s) => /^\d+\.\d+ Firefox Add-ons \(AMO\)\.$/.test(s.title))?.body, 'AMO gets the sources zip').toContain('peekover-0.1.0-sources.zip');
  });

  it('the URL-resolution step names every "live at release" ledger row and every URL in them', () => {
    const live = ledgerRows().filter((r) => r.status === 'live at release');
    expect(live.length, 'the ledger has "live at release" rows').toBeGreaterThan(20);
    const step = steps.find((s) => /Every "live at release" URL resolves/.test(s.title))?.body ?? '';
    const named = new Set([...step.matchAll(/#(\d+)\b/g)].map((m) => m[1]));
    expect(live.filter((r) => !named.has(r.n)).map((r) => `#${r.n} (${r.surface})`), 'rows the step does not name').toEqual([]);
    const urls = live.flatMap((r) => [...r.sentence.matchAll(/https?:\/\/[^\s)|`]+/g)].map((m) => m[0].replace(/[.,;]+$/, '')));
    const listed = new Set([...step.matchAll(/^\s*\| (https:\/\/\S+) \|/gm)].map((m) => m[1]));
    expect([...new Set(urls)].filter((u) => !listed.has(u)), 'URLs the step does not list').toEqual([]);
    expect([...named].filter((n) => !live.some((r) => r.n === n)), 'rows named that are not "live at release"').toEqual([]);
  });
});

// ── 013 task 9.2 — the other direction: no live row whose sentence has left its surface. The checks above prove every
// published sentence has a row; this proves every row that is not withdrawn still names a sentence its surface says, so
// a drifted or deleted sentence cannot leave a stale "true now" row behind. The site's rows may also name the privacy
// page's own words (site/privacy/index.html, outside the PRIVACY.md text).
function surfaceSentences(surface: string): Set<string> | null {
  if (surface in SURFACES) return new Set(sentences(docs[surface as Surface]).map((s) => s.text));
  if (surface in LISTINGS) return new Set(sentences(listingText(surface as Listing)).map((s) => s.text));
  if (surface === 'onboarding') return new Set(onboardingSentences(read(ONBOARDING)));
  if (surface === 'sample') return new Set(sampleSentences(read(SAMPLE)));
  if (surface === 'issue-template') return new Set(issueTemplateSentences(read(ISSUE_TEMPLATE)));
  if (surface === 'site') {
    const privacy = siteBlocks(read('site/privacy/index.html')).flatMap((b) => b.text.split(/(?<=\.)\s+(?=[A-Z])/));
    // The privacy page's meta description is shown by search engines; it is the one <head> text with a row.
    const description = /<meta name="description" content="([^"]+)">/.exec(read('site/privacy/index.html'))?.[1] ?? '';
    // The social preview tags of both pages (2026-11-17) are shown by link previews: their values, and their sentences.
    const social = ['site/index.html', 'site/privacy/index.html'].flatMap((p) =>
      socialHead(read(p)).flatMap((t) => [t.value, ...t.value.split(/(?<=\.)\s+(?=[A-Z])/).map((s) => s.trim())]),
    );
    return new Set([...siteSentences().map((s) => s.text), ...privacy.map((t) => t.trim()), decode(description), ...social]);
  }
  return null;
}

export function staleRows(rows: Row[], said: (surface: string) => Set<string> | null): string[] {
  const cache = new Map<string, Set<string> | null>();
  return rows
    .filter((r) => r.status !== 'withdrawn')
    .filter((r) => {
      if (!cache.has(r.surface)) cache.set(r.surface, said(r.surface));
      const set = cache.get(r.surface);
      return set !== null && set !== undefined && !set.has(r.sentence);
    })
    .map((r) => `#${r.n} (${r.surface}): ${r.sentence}`);
}

describe('every live ledger row still names a sentence of its surface (013 task 9.2)', () => {
  it('no row that is not withdrawn names a sentence its surface no longer says', () => {
    const unknown = [...new Set(ledgerRows().map((r) => r.surface))].filter((s) => surfaceSentences(s) === null);
    expect(unknown, 'ledger surfaces this check cannot read').toEqual([]);
    expect(staleRows(ledgerRows(), surfaceSentences), 'stale rows').toEqual([]);
  });

  it('the check fires on a row whose sentence has drifted', () => {
    const planted: Row = { n: '0', surface: 'README', sentence: 'Peekover is a paid extension.', evidence: 'x', status: 'true now' };
    expect(staleRows([planted], surfaceSentences)).toEqual(['#0 (README): Peekover is a paid extension.']);
  });
});
