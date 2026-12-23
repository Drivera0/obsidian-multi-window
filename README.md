# Multi Window for Obsidian

**Full Obsidian windows for one vault: each with its own sidebars, file explorer and folder.**

Obsidian's pop-out windows show a note and nothing else. Multi Window turns them into complete windows: ribbon, file explorer, sidebars, status bar. Each window can show just one folder of your vault, with Search, Graph, Tags, Bookmarks and the quick switcher following it. Keep `Physics` on one monitor and `Calculus` on the other, each working like its own vault.

All windows share the same vault in the same Obsidian, so nothing is copied or synced: an edit in one window is the same file in every other.

> Desktop only: Windows, macOS and Linux. Needs Obsidian 1.12.7 or later; tested on 1.12, 1.15 and 1.16.

## Quick start

1. Install (see [Install](#install)) and enable **Multi Window**.
2. Right-click a folder → **Open in new window**, or run **Multi Window: Open new window** from the command palette.
3. Work in it like the main window. Files you open there stay there.

## What it does

### Full windows

- **Its own sidebars:** every pop-out gets left and right sidebars with your sidebar tabs, a ribbon with your plugins' buttons, and a copy of the status bar.
- **Follows its own note:** outline, backlinks and similar views follow the note in *that* window.
- **Numbered:** each window has a number, shown on its ribbon badge and in its title ("Window 2 · Physics"). The main window is 1.
- **Restored on restart:** windows come back after a restart on the same screen, with the same tabs, folder and sidebars.

### One folder per window

Show just one folder in a window, locked or not (the main window too). In that window:

| Part | Covers |
| --- | --- |
| File explorer | only the folder, as if it were the whole vault |
| Search, Graph, Tags, Bookmarks, Backlinks, Bases | only the folder; a bar in each has a button for the whole vault |
| Quick switcher (Ctrl/Cmd+O) | only the folder's notes; Ctrl/Cmd+Shift+A for the whole vault |
| New notes | go into the folder, however they're made, with an optional template per folder |
| Home note | opens when a window opens on the folder: one you choose, a note named like the folder, or its index or README |

Links still reach the whole vault.

### Working across windows

- **Combine windows:** drag one window's number onto another's ribbon to make one window with both; click a number to switch, instantly, like browser tabs.
- **Reading window:** links you click anywhere open in one chosen window, so the note you're writing in stays put.
- **Linked scrolling:** linked windows scroll together, even with different notes or a PDF.
- **Arrange:** put all windows side by side or in a grid on the current screen.
- **Focus mode:** hide a window's sidebars, ribbon, tabs and status bar, leaving just the note.
- **Go to window N / Move this tab to window N:** by command or your own hotkeys.
- **Drop a note on a window:** drag a note from the file explorer, Search or a link onto a window's ribbon, or onto one of its numbers, to open it there.
- **Sessions:** save every window at once (folders, tabs, places on screen, combined windows, zoom, reading window, linked scrolling) under a name like "Physics study", and reopen them all with one command.
- **Saved layouts:** save a single window by name and open it again any time.

### Telling windows apart

- **Colors:** each window gets a color, as a strip along its top and on its badge, from its number or its folder.
- **Zoom:** each window can be zoomed on its own and keeps its zoom.
- **Light or dark:** each window can use the light or dark theme, whatever Obsidian uses.

## Commands

The plugin adds no hotkeys of its own. Add the ones you want in **Settings → Hotkeys** (for example Ctrl+Alt+1 to 9 for *Go to window N*).

| Command | What it does |
| --- | --- |
| Open new window | A new full window |
| Open folder in new window | A new window showing one folder (locked) |
| Show only one folder in this window | Scope the window you're in to a folder |
| Show the whole vault in this window | Remove the window's folder |
| Lock or unlock this window's folder | Stop or allow changing its folder |
| Toggle left / right sidebar in this window | Collapse or expand a sidebar |
| Go to window 1–9 | Focus that window |
| Move this tab to window 1–9 | Send the note you're in to that window |
| Show the next window combined in this window | Switch between combined windows |
| Move the window on screen to its own window | Separate a combined window |
| Save all windows as a session | Save every window at once under a name |
| Open a session / Delete a session | Reopen every window of a session, replacing the open ones or next to them; or delete one |
| Save / Open / Delete a saved window layout | Keep a window's tabs, folder and sidebars by name |
| Choose the template for new notes in this window's folder | A template for the folder's new notes |
| Choose the color of this window's folder | A color for the folder's windows |
| Choose the home note of this window's folder | The note a window opening on this folder shows |
| Turn folder home notes on or off | Open (or not) a folder's home note in new windows |
| Turn automatic window colors on or off | Colors by window number |
| Zoom in / Zoom out / Reset this window's zoom | Zoom one window, 50% to 300% |
| Use the light / dark theme in this window | Light or dark for this window only |
| Use Obsidian's theme in this window | Follow Obsidian's light or dark again |
| Turn focus mode on or off in this window | Just the note: hide sidebars, ribbon, tabs and status bar |
| Arrange windows side by side / in a grid | Tile all windows on this screen |
| Open links from other windows in this window | Make this the reading window |
| Open links in the window they're clicked in | Turn the reading window off |
| Link or unlink this window's scrolling | Scroll together with other linked windows |

Folders also have **Open in new window** and **Show only this folder in this window** in their right-click menu. Right-click a window's number for **Show**, **Move to its own window** and **Combine with window N**.

## Settings

**Settings → Multi Window** shows what you have set up with the commands, in one place:

- turn automatic window colors and folder home notes on or off;
- choose, change or remove a folder's color;
- choose or remove a folder's home note and its template for new notes;
- save the layout of an open window or all windows as a session, and delete saved ones.

Everything there can also be done with a command.

## Works with

- **Folder Focus Mode:** each window has its own focused folder.
- **Smart Connections and Smart Lookup:** their panels work in every window and follow that window's note.
- **Style Settings and themes:** used as they are. A few theme options are applied by the theme to the main window only.

## Install

**Manual install:**

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/Drivera0/obsidian-multi-window/releases/latest).
2. Put them in `<your vault>/.obsidian/plugins/multi-window/`.
3. In **Settings → Community plugins**, reload the list and enable **Multi Window**.

Every release's files carry a [GitHub build attestation](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations), so you can check they were built from this repository: `gh attestation verify main.js -R Drivera0/obsidian-multi-window`.

**Upgrading from 0.3.0 or earlier:** the plugin id changed from `obsidian-multi-window` to `multi-window` in 0.4.0. With Obsidian closed:

1. Rename the plugin's folder to `multi-window`.
2. Put the new files there.
3. Replace the id in `.obsidian/community-plugins.json`.
4. Set its hotkeys again.

## Privacy

The plugin makes no network requests and collects no data. It keeps its settings in its own `data.json` in your vault:

- each window's folder, lock, sidebars, color, zoom, light or dark, focus mode, and combined windows;
- saved layouts, sessions, folder templates and home notes;
- the reading window and linked windows.

Each window's open folders are kept in Obsidian's local storage, as Obsidian does for its own explorer. It doesn't use Electron IPC or read anything outside the vault.

## Known limitations

- **Sidebars in pop-outs:** they are columns inside the window, not Obsidian's own sidebar docks (those exist only in the main window). They look and behave the same, but sidebar-specific settings don't apply to them.
- **Obsidian's own zoom:** Ctrl/Cmd + and − still zoom every window. *Zoom in this window* adds to it.
- **Undocumented internals:** some features rely on parts of Obsidian that aren't public API. They are kept in one place and checked at runtime, so an Obsidian update turns a feature off instead of breaking the plugin.

## Contributing

How it is built, and why: [ARCHITECTURE.md](ARCHITECTURE.md).

See [CONTRIBUTING.md](CONTRIBUTING.md) for building, the tests, and how releases are made. Changes per version are in [CHANGELOG.md](CHANGELOG.md).

## License

[GPL-3.0](LICENSE). You can use, study, change and share this plugin. If you distribute it or anything built from it, the whole of that work must be open source under the GPL-3.0 too. Versions up to 0.4.4 were released under [MPL-2.0](https://www.mozilla.org/en-US/MPL/2.0/), and those releases stay under it.
