# Multi Window for Obsidian

Open **multiple full windows of the same vault**, each with its own sidebar and file explorer, so you can multitask across monitors.

Obsidian already lets you open two *different* vaults side by side, and its built-in pop-out windows can show a note, but pop-outs have no sidebars or file explorer. This plugin gives a pop-out window its own file explorer. Clicking a file there opens it in *that* window.

Every window works on the same vault in the same Obsidian process. Nothing is copied or synced: an edit in one window is the same file the other window sees, and links, search and tags stay vault-wide.

> Status: early development. Desktop only.

## Features

| Feature | Status |
| --- | --- |
| **Open new window** command: pop-out with its own file explorer; files open in that window | ✅ |
| Left and right sidebars that mirror the main window's tabs, collapsible and resizable | ✅ |
| Ribbon, sidebar toggles, vault bar and status bar in each window, like the main window | ✅ |
| "Window N" badge and title so you know it's not the main window | ✅ |
| Folder scoping per window (e.g. one window on `Work`, another on `Personal`), lockable | ✅ |
| Per-window outline and backlinks that follow the note active in that window | ✅ |
| Windows restore on restart with their display, scope, sidebars and tabs | ✅ |
| Scope the main window too | ✅ |
| Combine windows into one and switch between them with their numbers | ✅ |
| Search per window: a window's Search finds notes in its folder only | ✅ |
| Go to window N / move this tab to window N, by command or hotkey | ✅ |
| Saved window layouts: save a window by name, open it again any time | ✅ |
| New notes go into the window's folder, with a template per folder | ✅ |
| Window colors: a color per window number or per folder | ✅ |
| Graph per window: a window's graph shows its folder's notes only | ✅ |
| Tags and Bookmarks per window: only the window folder's tags and bookmarks | ✅ |
| Quick switcher per window: suggests the window folder's notes only | ✅ |
| Zoom per window, kept per window number | ✅ |
| Arrange windows side by side or in a grid | ✅ |
| Reading window: links clicked in other windows open there | ✅ |
| Linked scrolling between windows | ✅ |

## Install

### Manual install

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release, or build them yourself (see below).
2. Copy them into `<your vault>/.obsidian/plugins/multi-window/`.
3. In Obsidian, open **Settings → Community plugins**, reload the list, and enable **Multi Window**.

### Build from source

```bash
npm install
npm run build
```

`npm run dev` rebuilds on save.

### Upgrading from 0.3.0 or earlier

The plugin id changed from `obsidian-multi-window` to `multi-window` in 0.4.0 (plugin ids may not contain "obsidian"). With Obsidian closed, rename `<your vault>/.obsidian/plugins/obsidian-multi-window/` to `multi-window`, install the new files there, and in `<your vault>/.obsidian/community-plugins.json` replace `"obsidian-multi-window"` with `"multi-window"`. Your windows' saved folders (`data.json`) move with the folder. Hotkeys set for its commands have to be set again.

## Usage

- Command palette → **Multi Window: Open new window**. A new window opens laid out like your main window: a ribbon, a left sidebar with the file explorer and your other left-sidebar tabs, the editor, and a right sidebar with your right-sidebar tabs.
- Click a file in that window's explorer (or search, bookmarks...) to open it in that window. Ctrl/Cmd-click opens it in a new tab in that window.
- Collapse or expand each sidebar with the buttons in the top-left and top-right tab headers, or the commands **Toggle left/right sidebar in this window**. Drag the dividers to resize.
- The ribbon shows the same plugin buttons as the main window. They act on the window you clicked them in.
- Each extra window has a numbered badge at the bottom of its ribbon and "Window N ·" in its title.
- Outline, backlinks, outgoing links and other sidebar views that follow the active note follow the note active in *their own* window. Working in window 2 doesn't change the main window's outline, and the other way round. Views you pin or link to a tab keep doing that.

### Combining windows

- Drag a window's number (the badge at the bottom of its ribbon) onto another window's ribbon. The two become one window: its ribbon shows both numbers, and the one on screen is filled in. The window you dragged closes.
- Click a number to show that window. Each keeps its own tabs, sidebars, folder and lock.
- Drag a number away from the ribbon to give it its own window again, where you let go. Dropping it back on its own ribbon does nothing.
- Right-click a number for the same actions as menu items: **Show window N**, **Move to its own window**, **Combine with window N**.
- Commands: **Show the next window combined in this window** and **Move the window on screen to its own window**.
- Switching is instant, like browser tabs: the window you leave stays loaded off screen, so it comes back exactly as you left it, with its scroll positions, undo history and searches. Only a window not shown since a restart, or just combined in, is built once first.
- Each window number remembers its own open folders in the file explorer.
- Closing a combined window closes every window in it.
- Combined windows come back after a restart, still combined.

### Window colors

- Each pop-out window has a color from its number, shown as a thin strip along the top of the window and on its number badge. The main window has none.
- **Choose the color of this window's folder** (in a window showing one folder) gives that folder a color, or no color. Every window showing the folder uses it, the main window too, and so do its subfolders unless they have their own.
- **Turn automatic window colors on or off** switches the colors by number. Folders with a color of their own keep it.
- The colors are your theme's own red, orange, yellow, green, cyan, blue, purple and pink.

### Reading window

- **Open links from other windows in this window** makes the window you're in the reading window. A link clicked in any other window opens there, and the note you clicked it in stays put. A book mark above its number badge shows which window it is.
- Ctrl/Cmd-click (new tab), links to a heading in the same note and links to notes that don't exist yet open where you clicked, as usual. Links clicked in the reading window itself open there as usual.
- **Open links in the window they're clicked in** turns it off. The reading window is kept by number, after a restart too; the main window is number 1.

### Linked scrolling

- **Link or unlink this window's scrolling** links the window you're in. Scrolling the note in a linked window scrolls the note in every other linked window to the same place, as a share of its length (halfway down one is halfway down the other).
- It works between different notes, in editing and reading view and in PDFs. A link mark above the number badge shows linked windows. Linked windows are kept by number, after a restart too; the main window is number 1.

### Arranging windows

- **Arrange windows side by side** puts the main window and every Multi Window window next to each other in equal columns; **Arrange windows in a grid** puts them in a grid as square as possible.
- They fill the screen the window you're in is on, above the taskbar or dock. The main window comes first (top left), then the others by number.

### Zoom per window

- **Zoom in this window**, **Zoom out this window** and **Reset this window's zoom** change only the window you're in, from 50% to 300%. Obsidian's own zoom (Ctrl/Cmd + and −) still changes every window at once, and the two add up.
- Each window number keeps its zoom, after a restart too. The main window is number 1. A combined window takes the zoom of the number on screen.
- The commands have no hotkeys of their own; add them in Settings → Hotkeys.

### Going to a window by number

- Commands **Go to window 1** to **Go to window 9** focus that window (1 is the main window). A window combined into another one is shown first.
- **Move this tab to window N** moves the note you're in to window N, next to the tab you were using there.
- The plugin sets no hotkeys of its own. Add them in Settings → Hotkeys, for example Ctrl+Alt+1 to 9 for **Go to window N**.

### Saved window layouts

- In a window, **Save this window's layout** asks for a name (its folder's name by default) and saves its tabs, sidebars, folder, lock, collapsed sidebars and size.
- **Open a saved window layout** opens one in a new window. You can open the same layout more than once.
- **Delete a saved window layout** removes one. Open windows are not affected.
- For the main window, use Obsidian's Workspaces core plugin.

### After a restart

- When you quit and reopen Obsidian, each window comes back on the same display, at the same size, with the same tabs and sidebars (Obsidian saves this), and with the same folder, lock and collapsed sidebars (the plugin saves these in its `data.json`). The main window keeps its folder too.

### One folder per window

- Command palette → **Multi Window: Open folder in new window**, then pick a folder. Or right-click a folder in any file explorer → **Open in new window**.
- That window's file explorer shows only that folder, as if it were the whole vault. Its name shows in a bar at the top of the explorer and in the window title ("Window 2 · Work · ...").
- New notes and folders made from that explorer (its buttons, or right-clicking empty space) go inside the folder. So do files dropped on the empty space under the tree.
- A window opened on a folder starts **locked**: the bar shows only a lock button, and the folder can't be changed until you click it to unlock.
- Unlocked, the bar has buttons to go up to the parent folder, choose another folder, or show the whole vault. Right-clicking a folder in that window also offers **Show only this folder in this window**.
- The main window works the same way: right-click a folder there → **Show only this folder in this window**, or use the commands below. Its title then starts with the folder name.
- Commands for the window you are in: **Show only one folder in this window**, **Show the whole vault in this window**, **Lock or unlock this window's folder**.
- **Search** in that window finds notes in the folder only. A bar under the search box shows the folder; its button searches the whole vault from that panel instead, and back.
- **New notes** made in that window go into the folder, however they are made (new note button or command, a link to a missing note, Canvas, Bases). Notes Obsidian already puts somewhere inside the folder stay there.
- **Choose the template for new notes in this window's folder** gives the folder a template, filled into new notes there that are still empty. It supports `{{title}}`, `{{date}}`, `{{time}}`, `{{date:FORMAT}}` and `{{time:FORMAT}}`, using the Templates core plugin's date and time formats if set. A subfolder can have its own.
- **Graph view** in that window shows the folder's notes only. A bar in its top-left corner shows the folder; its button shows the whole vault's graph instead, and back. The graph's own filter and color groups still apply. The local graph is not changed.
- **Tags** in that window lists only the tags used in the folder's notes, with their counts there. **Bookmarks** shows only bookmarks of notes, folders and headings in the folder, plus bookmarked searches, graphs and web pages; a group shows while anything in it does. Both have the same bar and button as Search.
- **Quick switcher** (Ctrl/Cmd+O) opened in that window suggests notes in the folder only. A bar under its search box shows the folder; its button, or Ctrl/Cmd+Shift+A, switches to the whole vault and back.
- Links still reach the whole vault.

## Privacy

The plugin makes no network requests and collects no data. It saves each window's folder, lock, collapsed sidebars and combined windows, your saved window layouts, folder templates, window colors and zoom in its own `data.json` inside your vault, and each window's open folders in Obsidian's local storage, as Obsidian does for its own explorer. It does not use Electron IPC or read anything outside the vault. Clicking the vault name in a window opens Obsidian's own vault switcher.

## Known limitations

- Sidebars in extra windows are split columns inside the window, not Obsidian's own sidebar docks (those only exist in the main window). They look and behave the same, but sidebar-specific settings don't apply to them.
- If the core file explorer is turned off, the plugin falls back to its own lightweight file tree.
- Some behavior relies on undocumented Obsidian internals. All of it lives in `src/internals.ts` and is guarded by runtime checks, so an Obsidian update should degrade a feature instead of crashing the plugin.

## Development

Needs Node.js 22 or newer.

```bash
npm install
npm run dev        # rebuild main.js on save
npm run build      # type-check and build a production main.js
npm run check      # type-check and lint (eslint-plugin-obsidianmd)
npm test           # unit tests (no Obsidian needed)
npm run test:e2e   # end-to-end tests in a real Obsidian (see below)
npm run check:release  # the community directory's release checks (see below)
```

To try a build, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/multi-window/` and reload the plugin.

| File | What it does |
| --- | --- |
| `src/main.ts` | Plugin entry: commands, menus, wiring |
| `src/windowManager.ts` | Opens pop-outs and builds their sidebar columns |
| `src/windowChrome.ts`, `src/windowIndicator.ts` | Ribbon, status bar, sidebar toggles, window number |
| `src/folderScope.ts` | One folder per window, the folder bar and lock |
| `src/windowContext.ts` | Outline, backlinks and similar views follow their own window |
| `src/persistence.ts` | Restores each window's folder and sidebars after a restart |
| `src/windowGroups.ts`, `src/groupModel.ts` | Combined windows: switching, combining, separating |
| `src/savedData.ts` | The shape of `data.json`, read back safely |
| `src/layout.ts`, `src/paths.ts` | Column width math and vault path checks |
| `src/internals.ts` | Every use of undocumented Obsidian internals, with runtime checks |

### Unit tests

```bash
npm test
```

Fast tests for the logic that doesn't need Obsidian: reading `data.json`, sidebar and editor widths, folder paths, and window numbering. They live in `test/unit/*.test.ts` and run with Node's test runner. Code they cover must not import `obsidian` at runtime (type imports are fine), so keep such logic in its own module.

### End-to-end tests

```bash
npm run test:e2e
```

This builds the plugin, starts a separate Obsidian with its own profile on a throwaway vault in your temp folder, and checks every feature over Chrome's DevTools protocol: folder scoping, the folder bar and lock, commands, menus, drag and drop, the main window's folder, outline and backlinks per window, combining, switching and separating windows, and restoring windows across four restarts. Your own Obsidian, vaults and settings are not touched, and it can run while your Obsidian is open. Its windows are invisible (they don't show, take focus or appear in the taskbar), so you can keep working while it runs; set `E2E_SHOW=1` to watch them. It closes the "trust the author" dialog its fresh test vault gets.

It needs Obsidian installed. It runs on the newest Obsidian version your own Obsidian downloaded (early access included), copied into its own profile, and prints that version first; `E2E_APP=installer` runs it on the version bundled with the installer instead. Set `OBSIDIAN_PATH` if it isn't in the default place, `E2E_PORT` to use another port than 9333, and `E2E_KEEP=1` to keep the test vault afterwards. Suites live in `test/e2e/suites.mjs`; each runs inside Obsidian and records checks with `check(name, actual, expected)`.

### Release checks

```bash
npm run check:release
```

`scripts/check-release.mjs` runs the same kinds of checks the Obsidian community directory runs on each new version, on the built files:

- **Manifest:** required fields, the id (lowercase, no "obsidian"), the description (at most 250 characters, ends with a period), `x.y.z` versions, and that `package.json` and `versions.json` agree with it.
- **Release files and changelog:** `main.js`, `manifest.json` and `styles.css` exist, and `CHANGELOG.md` has a section for the version.
- **CSS:** no `!important` and no `:has()`.
- **main.js:** no network use (`fetch`, `requestUrl`, URLs...), no `eval` or `new Function`, no `innerHTML`, no Node `fs` or `child_process`, no raw adapter writes, not obfuscated, not a dev build.
- **Behavior the review flags:** Electron IPC is not allowed. Clipboard, listing vault files and writing to the vault are allowed only with the reason written in the script. A new one that isn't listed fails the check.

Errors fail it; warnings don't. `--tag 0.4.1` also checks a tag, and `--audit` runs `npm audit`.

CI runs on every push to `main` and every pull request, in two jobs: **Build** (type-check, build and unit tests) and **Obsidian directory checks** (the obsidianmd lint and these release checks). The run's Summary page shows the Obsidian checks as a table, one row per directory category. The end-to-end tests need Obsidian, so they run locally (see Releasing), not in CI.

### Releasing

1. Move the changes under a new version heading in `CHANGELOG.md`, e.g. `## [0.4.1] - 2026-12-08`.
2. Run `npm version 0.4.1 --no-git-tag-version`. Before it changes anything, it runs type-check, lint and the end-to-end tests. Then it updates `manifest.json` and `versions.json`, builds, and runs the release checks. If any of these fail, fix it and run it again. Commit.
3. Run `git tag 0.4.1 && git push origin main 0.4.1` (no `v` prefix).

The release workflow builds, runs the release checks against the tag, attests `main.js`, `manifest.json` and `styles.css` (GitHub artifact attestations, which the directory checks), and publishes a GitHub release with them and that version's changelog notes.

## License

[GPL-3.0](LICENSE). You can use, study, change and share this plugin. If you distribute it or anything built from it, the whole of that work must be open source under the GPL-3.0 too.

Versions up to 0.4.4 were released under [MPL-2.0](https://www.mozilla.org/en-US/MPL/2.0/), and those releases stay under it.
