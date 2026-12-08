# Peekover repro kit

These files help you check three things in Peekover: reading a file from your computer, Watch and Compare.
If a step doesn't do what it says, the step's number tells us where to look.
The files are short sample text, so you can attach them to a report or paste them into one.

## Known limits

- Peekover hasn't been tested on macOS. Reports from macOS are welcome, whether the steps work or not.
- In Firefox, Watch isn't offered for a folder opened with "Open a folder". Drag the folder in instead.
- In a Chromium-based browser whose app page says "Snapshot" for a folder opened with "Open a folder", such as Brave, a file changed after you picked the folder can't be opened until you pick the folder again. Watch isn't offered there either. Drag the folder in instead.

## Before you start

On Peekover's GitHub page, choose Code → Download ZIP and unzip it. The kit is in samples/repro-kit.
Peekover's app page opens from its toolbar button.
The setup guide opens from "Setup guide" in the app page's toolbar; in a narrow window, it is in the toolbar's ⋯ menu.

## Step 1: read a file from your computer

1. Drag `1-file-access.md` onto an open browser window.

You should see: a formatted page with the heading "File access check", a table, and a table of contents.

If you see the file's raw text, with # signs, Peekover can't read files on your computer yet:

- Chrome, Edge and Brave: open the setup guide and turn on "Allow access to file URLs".
- Firefox: open the setup guide and turn on "Access local files on your computer", under Peekover's Permissions and data in about:addons.

## Steps 2 to 4: open the kit folder on the app page

2. Open the app page.
3. Drag the `repro-kit` folder onto the app page. In Chrome and Edge you can choose "Open a folder" and pick the folder instead.

You should see: the kit's files in the file sidebar (in a narrow window, under "Files").

4. Click `1-file-access.md`.

You should see: the same formatted page as in step 1.

## Steps 5 to 8: Watch

Steps 6 to 8 change `2-watch.md` from a terminal.
Editors save files in different ways, and each command makes one kind of save directly.
First go to the kit folder: on macOS and Linux in Terminal, on Windows in PowerShell.

```text
cd path/to/repro-kit
```

5. Click `2-watch.md`, then "Watch this file".

You should see: the control says "Watching".

6. Save the file in place (the same file is written over).

```sh
# macOS and Linux
printf 'First save.\n' >> 2-watch.md
```

```powershell
# Windows (PowerShell)
Add-Content 2-watch.md 'First save.'
```

You should see: within a few seconds, "First save." at the end of the page, and the control still says "Watching".

7. Delete the file, then write a new one with the same name a second later. This step needs Peekover 0.1.2 or later.

```sh
# macOS and Linux
rm 2-watch.md; sleep 1; printf '# Watch check\n\nSecond save.\n' > 2-watch.md
```

```powershell
# Windows (PowerShell)
Remove-Item 2-watch.md; Start-Sleep 1; Set-Content 2-watch.md "# Watch check`n`nSecond save."
```

You should see: within a few seconds, the heading and "Second save." only, and the control still says "Watching".

8. Save the new file in place.

```sh
# macOS and Linux
printf 'Third save.\n' >> 2-watch.md
```

```powershell
# Windows (PowerShell)
Add-Content 2-watch.md 'Third save.'
```

You should see: within a few seconds, "Third save." after "Second save.", and the control still says "Watching".

If the page doesn't change, or a message says Peekover stopped watching, note the step and the message.

## Steps 9 to 11: Compare

Compare needs the folder opened as in step 3: dragged in, or in Chrome and Edge opened with "Open a folder".

9. Click `3-compare-a.md`, then "Compare".

You should see: a list that includes `3-compare-b.md`.

10. Choose `3-compare-b.md`.

You should see: "Comparing 3-compare-a.md with 3-compare-b.md — removed lines are 3-compare-b.md's, added lines are 3-compare-a.md's." The line about the chair is marked as removed ("red chair") and added ("blue chair").

11. Click "Close comparison".

You should see: `3-compare-a.md` as it was before step 9.

## Reporting a problem

Open an issue on Peekover's GitHub repository and choose "Bug report".
Say which step failed, what you saw and what you expected.
Please don't include personal data, and don't attach private files.
