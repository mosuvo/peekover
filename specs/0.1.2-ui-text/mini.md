# 0.1.2 UI text reduction — mini-spec (Gear 2)
**Status:** built (design D1–D7 approved by the human 2026-12-08; full Verify green 2026-12-08; the copy approved 2026-12-08)      **Date:** 2026-12-08

## What & why (3 sentences max)
A user found the app page wordy. The approved design keeps words on the core actions and turns the less-used
controls into drawn icons with tooltips. It also states "stays on this device" once inside the app instead of
repeating it. Store listings, site, README and PRIVACY keep their privacy wording; only lines that would become
false change.

## Acceptance criteria (testable)
- [ ] D1: When the user activates the Appearance icon, the app page shall show one panel with Theme (Auto ·
  Light · Dark, a pressed choice, not a cycle) and the Code theme list. A choice applies and persists exactly
  as today (`setThemeSetting` + `saveSettings`; `saveSettings` then `reapplyCodeTheme`). Escape and an outside
  press close it, and Escape returns focus to the icon. The tab reader keeps its Theme pill.
- [ ] D2: Stored data, Export and Setup guide shall be 32 px icon buttons. Each keeps its accessible name as
  visually hidden text, shows a tooltip with the same words on hover and keyboard focus, and has a visible
  focus ring. The "⋯" menu is gone: at ≤ 863 px the icons sit at the end of row 1.
- [ ] Every icon is an inline SVG built with `createElementNS` and coloured with `currentColor`. There are no
  icon fonts, no fetch and no markup parsing. Each icon is decorative (`aria-hidden`), because the button
  carries the name. Icons on `--panel`/`--paper` meet 3:1 in both themes.
- [ ] D3: the Watch control reads "Watch" / "Watching" (app page and tab reader), with accessible names unchanged.
- [ ] D4: the status line shows the network state as an icon. "No network calls" stays as visually hidden
  text plus the tooltip, and the element is focusable. Once the network has been used, the footer shows a
  different icon and the visible words "Network used" in `--warn`. Both arms (the Load click and Resource
  Timing) are unchanged. The open file's name stays in the live region as visually hidden text. The version
  stays visible.
- [ ] D5: the one-time snapshot notice is removed, and nothing writes its dismissal row any more. On load,
  the app page deletes a dismissal row that an earlier version left. After that, the Stored data panel lists
  everything Peekover holds.
- [ ] D6: the Stored data panel note becomes the approved single statement. The summary endings ("— stored
  on-device", "kept on this device only, never uploaded", "a stored preference on this device") are dropped.
  The capture checkbox note becomes "Turn off to stop keeping new snapshots."
- [ ] D7: nothing is built; the sidebar, table, code-tool and Export-glyph items go to the 0.1.3 queue.
- [ ] Docs that would become false are fixed in the same change, with their ledger rows:
  - PRIVACY.md lines 33 and 37 (rows 362, 363) and the site's privacy page (its mirror rows).
  - The repro kit README lines 17 and 51 (rows 675, 729, 690).
  - A CHANGELOG "Changed" line, drafted for the human's approval.

## Approach
- New `src/app/icons.ts`: path data, plus `buildIcon(doc, name)` using `svgEl` from `src/theme/mark.ts`.
- New `src/app/appearanceControl.ts`: the icon, the panel, the Theme group and an inline code-theme list.
  - `buildCodeThemeControl({ inline: true })` drops its own trigger.
  - `themeControl.ts` exports the one apply-and-save step both controls share.
- `toolbar.ts`:
  - Icon-button CSS and the tooltip.
  - The Setup guide link as an icon.
  - Remove "⋯", its menu and the snapshot notice. `focusTrigger` simplifies.
- `appShell.ts`:
  - Stored data and Export toggles carry an icon plus hidden text.
  - Mount the Appearance control.
  - Drop the notice wiring; delete the old dismissal row on load.
- `statusLine.ts`: the icon, hidden texts and the tooltip.
- `store.ts`:
  - Drop the notice getter and setter.
  - Add the cleanup.
  - Remove the endings in `buildStoredLines`.
- `storageControls.ts`: the notes.
- `watchControl.ts`: the label. `DISCLOSURE_TEXT` stays, because the reader's own disclosure is unchanged.

## Out of scope
- D7 items.
- Store screenshots, which are retaken after 0.1.2 as already planned.
- The tab reader's Theme / Raw pills.
- The setup guide.

## Tasks
- [x] T1: icons + toolbar icon buttons + tooltip; remove "⋯" (D2). Tests: toolbar, appHeaderNarrow, onboarding.
- [x] T2: Appearance control (D1). Tests: theme / code-theme / settings browser tests that drove the app-page pills.
- [x] T3: Watch label (D3); status line (D4). Tests: watchControl, statusLine, remoteMedia.
- [x] T4: remove the snapshot notice + cleanup (D5); panel wording (D6). Tests: snapshotNotice, captureDisclosure, store, appShell.
- [x] T5: docs, ledger rows, CHANGELOG draft, 0.1.3 queue (D7), GO-LIVE note (AMO privacy text re-paste).
- [x] T6: full Verify.

## Verification
- `pnpm lint`, `pnpm test`, the browser suite in Chromium and Firefox, and `pnpm build` plus `pnpm exec wxt build -b firefox`.
- The size guard, and `pnpm audit --prod`.
- truthPins.
- Re-run the screenshot set (1440 / 1190 / 414, light and dark) on the real build.
- Bundle budget at kickoff: `.output` 6,700,601 B (Chrome) / 6,700,986 B (Firefox) of the 6,900,000 B guard; headroom ≈ 199 KB.
- `pnpm audit --prod`: exit 0, 2026-12-08 (the DOMPurify 3.5.1 Verify).
- Result, 2026-12-08: lint clean; unit 1,820 / 1,820 (after the commit; before it `sourcesZip` reads the three new
  files as untracked); browser, both engines, 2,881 passed / 83 skipped; `.output` 6,699,546 B (Chrome, −1,055) /
  6,699,931 B (Firefox, −1,055); content script 351,491 B (+7); the screenshot set retaken on the real build.
