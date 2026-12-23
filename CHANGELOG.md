# Changelog

All notable changes to this plugin are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html): `MAJOR.MINOR.PATCH`.

- **MAJOR**: incompatible changes (for example, saved window layouts from an older version stop working).
- **MINOR**: new features that keep existing setups working.
- **PATCH**: bug fixes only.

While the version is `0.x`, the plugin is in initial development and anything may still change.
Version tags match `manifest.json` exactly, with no `v` prefix, as Obsidian requires.

## [Unreleased]

## [0.26.0] - 2026-12-22

### Changed

- The plugin now needs Obsidian 1.12.7 or later (it was 1.7.2). On an older Obsidian you keep 0.25.2, the last version that supports it.
- The fix for Obsidian 1.7 from 0.25.2 is removed, since that version is no longer supported, and the end-to-end tests no longer run on 1.7.7.

## [0.25.2] - 2026-12-22

### Changed

- The end-to-end tests also run on Obsidian 1.7.7, the oldest version the plugin supports, and passed once on 1.8.10, 1.9.14, 1.10.6 and 1.11.7.
- A test suite that does not finish, or a test Obsidian that does not start, now fails with where it stopped instead of hanging.

### Fixed

- On Obsidian 1.7, windows get their folders and sidebars back after a restart. Obsidian 1.7 can stop saving its window layout once pop-out windows have been closed, and then restores windows the plugin does not recognise; the plugin now saves that layout itself there.

## [0.25.1] - 2026-12-22

### Changed

- The end-to-end tests now run on Windows, macOS and Linux, and on Obsidian 1.12.7 as well as 1.15.1.

### Fixed

- On Obsidian 1.12, the outline, backlinks and outgoing links panels of one window no longer switch to a note opened in another window.

## [0.25.0] - 2026-12-22

### Added

- The settings page can add as well as remove: choose a folder's color, home note or template, save the layout of an open window, and save all windows as a session, each from a **+** button on its list.

## [0.24.1] - 2026-12-22

### Fixed

- The same protection as in 0.23.7, for the two places where the plugin changes a property instead of a method (Folder Focus Mode's focus, and whether a sidebar panel follows the active note): turned off underneath another plugin's change, Multi Window's layer only passes reads and writes through.

## [0.24.0] - 2026-12-22

### Added

- A settings page (**Settings → Multi Window**): turn automatic window colors and folder home notes on or off, change or remove a folder's color, remove home notes and templates, and delete saved layouts and sessions. On Obsidian 1.13 and later it also shows up in the settings search.

## [0.23.9] - 2026-12-22

### Changed

- A window's home note opens when the window starts showing a folder, and no longer also when that folder is locked or renamed.
- Inside the plugin, each event now says what changed (the folder and lock, the sidebar and its state), and the compiler checks every sender and listener against it.

## [0.23.8] - 2026-12-22

### Changed

- No change in what the plugin does: saved layouts, sessions, folder templates and choices each have their own small piece of code, apart from the one that restores windows after a restart.

## [0.23.7] - 2026-12-22

### Fixed

- When another plugin changes the same part of Obsidian after Multi Window did, turning Multi Window off no longer leaves its code running underneath: its layer stays in place but only passes calls through.

## [0.23.6] - 2026-12-22

### Changed

- No change in what the plugin does: code that asks which windows are the plugin's own now asks the window registry directly, instead of going through the window manager.

## [0.23.5] - 2026-12-22

### Changed

- No change in what the plugin does. The end-to-end tests now also run on GitHub for every pull request, in a real Obsidian on Windows, and `ARCHITECTURE.md` explains how the plugin is built and why.

## [0.23.4] - 2026-12-22

### Changed

- No change in what the plugin does: finding which windows are the plugin's own, and what is in them, is now separate from changing them (sidebars and their widths), and the list of windows is made in one pass over the open tabs instead of one pass per window.

## [0.23.3] - 2026-12-22

### Changed

- Each part of the plugin (linked scrolling, Search per window, window colors...) now loads on its own from one list. If one fails to load, for example after an Obsidian update, the others still work; a notice says how many failed and the developer console names them. Before, one failure stopped everything after it.

## [0.23.2] - 2026-12-22

### Changed

- No change in what the plugin does: the code that uses undocumented parts of Obsidian is split from one file into one per part (workspace, app, file explorer, sidebar views, other plugins, Electron), so an Obsidian update that breaks one is easier to find and fix.

## [0.23.1] - 2026-12-22

### Fixed

- Two changes saved at the same moment can no longer be written to `data.json` out of order: saves now run one at a time, and the last one always holds the latest choices.
- `data.json` is read once at startup instead of twice.

### Changed

- `data.json` now records the version of its format (`version`), so later releases can convert older data instead of dropping what they don't recognize. Data from 0.23.0 and before is read as it was.

## [0.23.0] - 2026-12-17

### Added

- Bases per window: a Base (`.base` file) open in a window that shows one folder lists notes from that folder only, with the same bar and whole-vault button as Search. Bases embedded in notes are not changed.

## [0.22.0] - 2026-12-17

### Added

- Drop a note on a window: drag a note from the file explorer, Search, Bookmarks or a link onto a pop-out's ribbon to open it there in a new tab (or its empty tab). Dropped on the number of a window combined into it, that window is shown with the note. The ribbon lights up while a note is over it. Tabs are moved with **Move this tab to window N** as before.

## [0.21.0] - 2026-12-17

### Added

- Home note per folder: a window opened on a folder (or set to show one) with an empty tab opens that folder's home note: the note chosen with **Choose the home note of this window's folder**, else a note named like the folder (`Physics/Physics.md`), else its `index` or `README` note. A tab already showing a note is left alone. **Turn folder home notes on or off** switches it; it is on by default. A chosen home note follows renames.

## [0.20.0] - 2026-12-17

### Added

- Backlinks per window: the Backlinks panel in a window that shows one folder lists linked and unlinked mentions from that folder's notes only, so you see which Physics notes mention this one. The same bar and button as Search, Graph, Tags and Bookmarks show the folder and switch that panel to the whole vault and back. The backlinks shown at the bottom of a note are not changed.

## [0.19.0] - 2026-12-17

### Added

- Focus mode per window: **Turn focus mode on or off in this window** hides that window's sidebars, ribbon, tabs and status bar, leaving just the note; running it again brings back what was there, including only the sidebars that were open. Kept per window number (the main window is 1), after a restart too.

### Fixed

- Setting the main window as the reading window, linking its scrolling or giving it a color no longer marks every pop-out the same way. Obsidian copies the main window's body classes into pop-outs, so these marks are now kept on each window's own page instead.

## [0.18.0] - 2026-12-17

### Added

- Light or dark per window: **Use the light theme in this window**, **Use the dark theme in this window** and **Use Obsidian's theme in this window**, for example a light window on a projector next to a dark one to write in. Themes, CSS snippets and Style Settings follow it. Kept per window number (the main window is 1), after a restart too; a combined window takes the choice of the number on screen.

## [0.17.0] - 2026-12-17

### Added

- Sessions: **Save all windows as a session** saves every window at once under a name: each window's tabs, sidebars, folder and lock, its place on screen, windows combined into one, and the zoom, reading window and linked scrolling of their numbers, plus the main window's folder and place. **Open a session** opens them all again; with windows already open, it asks whether to replace them or open the session's windows next to them (with new numbers where theirs are taken). **Delete a session** removes one. A window saved on a screen that is no longer there opens on the nearest one.

## [0.16.0] - 2026-12-17

### Added

- **Linked scrolling.** **Link or unlink this window's scrolling** links the window you're in with the other linked windows: scrolling the note in one of them scrolls the note in each of the others to the same place, as a share of its length, so your notes and the lecture slides or PDF stay side by side. It works in editing and reading view and in PDFs, between different notes. A link mark above the number badge shows linked windows. Kept by window number, after a restart too.

## [0.15.0] - 2026-12-17

### Added

- **Reading window.** **Open links from other windows in this window** makes the window you're in the reading window: a link you click in any other window opens there, like a preview pane on a second screen, and the note you're writing in stays put. A book mark above its number badge shows which window it is. Ctrl/Cmd-click (new tab), links to a heading in the same note and links to notes that don't exist yet open as usual. **Open links in the window they're clicked in** turns it off. It is kept by window number, after a restart too.

## [0.14.0] - 2026-12-17

### Added

- **Arrange windows.** **Arrange windows side by side** puts the main window and every Multi Window window next to each other in equal columns, and **Arrange windows in a grid** puts them in a grid as square as possible, on the screen of the window you're in, above the taskbar. The main window comes first, then the others by number. Maximized and full-screen windows are restored first.

## [0.13.0] - 2026-12-17

### Added

- **Zoom per window.** **Zoom in this window**, **Zoom out this window** and **Reset this window's zoom** zoom only the window you're in (Obsidian's own zoom changes every window at once), in steps from 50% to 300%. Each window number keeps its zoom, after a restart too; the main window is number 1. A combined window takes the zoom of the number on screen. Give the commands hotkeys in Settings → Hotkeys.

## [0.12.0] - 2026-12-17

### Added

- **Quick switcher per window.** The quick switcher (Ctrl/Cmd+O) opened in a window that shows one folder suggests notes in that folder only, recent notes included. A bar under its search box says "In Alpha"; its button, or Ctrl/Cmd+Shift+A, switches that quick switcher to the whole vault and back. A note created from it goes into the folder, as before.

## [0.11.0] - 2026-12-17

### Added

- **Tags and Bookmarks per window.** In a window that shows one folder, the Tags panel lists only the tags used in that folder's notes, counted there, and the Bookmarks panel shows only the bookmarked notes, folders and headings in that folder. Bookmarked searches, graphs and web pages still show, and a bookmark group shows while anything in it does. Each panel has the same bar as Search, with a button to cover the whole vault from that panel instead. Your bookmarks and Obsidian's own tag counts are not changed.

## [0.10.0] - 2026-12-17

### Added

- **Graph per window.** The graph view in a window that shows one folder shows that folder's notes only, subfolders included. A bar in its top-left corner says "In Alpha", with a button to show the whole vault's graph there instead (and back). The graph's own filter and color groups still work on top, and what you type in its filter is not changed. The local graph is not affected.

## [0.9.0] - 2026-12-17

### Added

- **Window colors.** Each window has a color, shown as a thin strip along its top and on its number badge, so you can tell windows apart at a glance. Pop-out windows get a color from their number; the main window has none. **Choose the color of this window's folder** gives a folder its own color (or no color), which every window showing that folder uses, the main window included; subfolders use it too unless they have their own. **Turn automatic window colors on or off** switches the colors by number. The colors are your theme's own, so they fit light and dark themes.

## [0.8.0] - 2026-12-17

### Added

- **Search per window.** A Search panel in a window that shows one folder finds notes in that folder only. A bar under the search box says "In Alpha", with a button to search the whole vault from that panel (and back). The query you type is not changed, and other windows are not affected.
- **Go to a window by number.** Commands **Go to window 1** to **Go to window 9** (1 is the main window) focus that window, showing it first if it is combined into another one. **Move this tab to window N** moves the note you're in to another window. Give them hotkeys in Settings → Hotkeys, for example Ctrl+Alt+1 to 9.
- **Saved window layouts.** **Save this window's layout** stores a window's tabs, sidebars, folder, lock and size under a name. **Open a saved window layout** opens it in a new window, as many times as you like; **Delete a saved window layout** removes one. Layouts are kept in the plugin's `data.json`.
- **New notes in the window's folder.** A new note made in a window that shows one folder goes into that folder, however it is made: the new note button or command, a link to a missing note, Canvas or Bases. **Choose the template for new notes in this window's folder** gives a folder its own template, with `{{title}}`, `{{date}}` and `{{time}}` like the Templates core plugin. It fills only notes that are still empty, so Obsidian's own default template (1.16) takes priority.

### Fixed

- Obsidian 1.16: the status bar in other windows stopped updating while another window covered them. Obsidian 1.16 counts a covered window as hidden, and 0.7.1 skipped redrawing hidden windows. They are redrawn again (still at most four times a second, and only when something changed).

## [0.7.1] - 2026-12-12

### Changed

- Lighter on your computer: the copy of the status bar in other windows is redrawn at most four times a second, only when something in it actually changed, and not while the window is minimized. Plugins that update the status bar constantly (progress counters, timers) no longer make every window redraw it many times a second. Ribbon buttons are redrawn once per burst of changes.

## [0.7.0] - 2026-12-10

### Added

- Works with Smart Connections and Smart Lookup: opening either one shows its panel in the window you are in, in that window's sidebar, instead of in the main window. A Smart Connections panel shows the notes related to its own window's note, and Smart Connections no longer closes a panel you put in another window's sidebar.

### Fixed

- A note opened from a panel in another window's sidebar (a search result, a related note, "open to the right") now opens in that window instead of the main window. This helps any plugin that opens notes this way.

## [0.6.3] - 2026-12-09

### Fixed

- Works with the Folder Focus Mode plugin: each window now has its own focused folder. Focusing a folder in one window no longer changes the main window's file explorer, and new windows get the focus button too.

## [0.6.2] - 2026-12-09

### Fixed

- 0.6.1 was taken off the community directory because the sidebar slide cleared its styles in code in a way Obsidian's review does not allow. It now clears them the allowed way; nothing changes for you.

### Changed

- Development: `npm run check:release` now also flags styles written out in code, the way the directory's review does.

## [0.6.1] - 2026-12-08

### Fixed

- A window's sidebar reopened a little narrower every time it was collapsed and expanded.
- Sliding one sidebar could leave the other one only a few pixels wide.
- The divider next to a column stayed hidden if columns were added while a sidebar was collapsed.
- Turning a sidebar back on after closing all its tabs built it next to the focused note (between two notes, or inside a split) instead of at the edge of the window.
- Closing the file explorer in a window left a collapsed sidebar hidden with no way to show it again.
- A combined window that was not on screen lost its folder, and its tabs their notes, when that folder (or a folder above it) was renamed or moved.
- Closing the file explorer in a combined window left the windows hidden in it out of reach, and they were gone after a restart. They now get windows of their own.
- After a restart, a window could show another window's open folders, and overwrite its own on the next change.
- Switching or combining windows while one of them closed could lose a window or leave its tabs loaded in the background.
- A change made just before the plugin was turned off or updated (such as combining two windows) was not saved.
- Dropping the only window's number onto another window could leave the drag highlight stuck.
- Renaming a note to a name with a dot ("Lecture 3.5") in the plugin's own file list turned it into a non-note file. Names that already exist or that contain characters such as `:` or `/` now show a message instead of failing silently.
- In the plugin's own file list, the open note stayed highlighted after following a link or renaming it.
- Renaming any file no longer redraws every folder bar and rewrites the plugin's settings.

## [0.6.0] - 2026-12-08

### Added

- Combine windows: drag a window's number onto another window's ribbon. The combined window shows one at a time; click a number to switch, or drag it away to give it its own window again. Right-click a number for the same actions. Switching is instant: the windows you are not looking at stay loaded, so they come back with their scroll positions and undo history. Combined windows are remembered across restarts.
- Commands: **Show the next window combined in this window** and **Move the window on screen to its own window**.

### Fixed

- Opening or closing a folder in one window's file explorer no longer changes the other windows' (or the main window's) after they reload: each pop-out keeps its own open folders. Closing a window forgets them, so a new window with the same number starts fresh; quitting Obsidian keeps them for the restart.
- Changes stopped being saved for the rest of the session after a window closed right after a change (its folder, lock or sidebars), because the save timer ran in that window.
- A sidebar no longer opens files into a tab that has since switched to a non-note view (such as Graph view) when that was the last tab used in the window.
- Turning the plugin off right after opening a window no longer leaves timers that try to refresh Iconize afterwards.
- A hand-edited or damaged `data.json` can no longer pass a bad folder or sidebar state to a window; anything that doesn't fit is ignored.

### Changed

- Sidebars in extra windows now slide open and shut like the main window's, instead of snapping.
- Opening a file from a window's sidebar only looks at that window's layout instead of every window's.
- Window numbers stay with their window: a new window gets the lowest free number, and closing window 2 no longer renumbers window 3.
- Development: unit tests (`npm test`) for the logic that doesn't need Obsidian, run in CI. Node.js 22 or newer is needed to build; CI uses Node 24.

## [0.5.1] - 2026-12-08

### Changed

- Clicking the vault name in a pop-out window now opens Obsidian's vault switcher directly, instead of a menu listing your vaults. The plugin no longer uses Electron IPC, the last warning in the community directory's review.

## [0.5.0] - 2026-12-08

### Changed

- The plugin is now licensed under the GNU General Public License v3.0 (GPL-3.0-only) instead of MPL-2.0. Releases up to 0.4.4 stay under MPL-2.0.

## [0.4.4] - 2026-12-08

### Changed

- The vault menu and sidebar toggles in pop-out windows are made with Obsidian's `createDiv` helper, clearing the directory review's last `createEl` warnings.

## [0.4.3] - 2026-12-08

### Changed

- Clears the community directory review's code warnings. Elements are made with Obsidian's `createDiv` helpers instead of `document.createElement`, and pop-out windows' own constructors are reached without `globalThis`.
- Type-checks with the ES2019 library and without Node's types, the same setup as the directory's review, so `flatMap` is typed there too.

## [0.4.2] - 2026-12-08

### Fixed

- The destructive button in confirmation dialogs checks the Obsidian version with `requireApiVersion` before using `setDestructive()` (Obsidian 1.13+), which the community directory's review requires.

## [0.4.1] - 2026-12-08

### Changed

- Styles no longer use `!important` or `:has()`, which the community directory's review flags. Collapsed sidebar columns and their dividers are hidden with plain classes instead.

### Added

- `npm run check:release`: the directory's automated release checks (manifest, CSS, network use, behavior, obfuscation), run by `npm version`, CI and the release workflow. `npm version` also runs the end-to-end tests first.
- Releases are signed with GitHub artifact attestations.

## [0.4.0] - 2026-12-08

Ready for the Obsidian community plugin directory.

### Changed

- **The plugin id is now `multi-window`** (it was `obsidian-multi-window`; the directory does not
  allow ids that contain "obsidian"). To upgrade an existing install, see "Upgrading from 0.3.0 or
  earlier" in the README. Hotkeys set for the plugin's commands have to be set again.

### Added

- End-to-end tests (`npm run test:e2e`) that check every feature in a real Obsidian.
- A privacy section in the README.

## [0.3.0] - 2026-12-08

One folder per window, sidebars that follow their own window, and windows that come back as you
left them after a restart.

### Added

- The main window can be scoped to a folder too, with the same folder bar, lock, commands and
  right-click item. Its title starts with the folder name, and the folder is kept after a restart.
- Windows keep their folder, its lock, and which sidebars are collapsed after a restart or a plugin
  reload. Their display, size, tabs and sidebars were already restored by Obsidian.
- Folder scoping: a window's file explorer can show just one folder, as if it were the vault root.
  The folder's name shows in a bar at the top of the explorer and in the window title.
- "Open folder in new window" command (with a folder picker) and "Open in new window" when you
  right-click a folder.
- A lock for a window's folder so it can't be changed by accident. Windows opened on a folder start
  locked.
- Commands "Show only one folder in this window", "Show the whole vault in this window" and "Lock or
  unlock this window's folder", and "Show only this folder in this window" when you right-click a
  folder in a window that isn't locked.
- Outline, backlinks, outgoing links and other sidebar views that follow the active note now follow
  the note active in their own window, in the main window and in new windows. Pinned and linked
  views are unchanged.

### Changed

- Development: the code is linted with Obsidian's official ESLint rules and type-checked in strict
  mode, CI checks every push, and releases are built and published from version tags.

## [0.2.1] - 2026-12-08

New windows now look and behave like the main window.

### Fixed

- Sidebar tabs in new windows show as icons without close buttons, like the main window's sidebars.
- The right sidebar toggle is visible, sits at the end of the top-right tab bar like the main
  window's, and the tab bar keeps clear of the minimize, maximize and close buttons.
- The left sidebar toggle sits at the top of the ribbon, and both toggles use Obsidian's own icons
  and "Collapse"/"Expand" tooltips.
- New windows have the vault bar (vault switcher, help and settings) at the bottom of the left
  sidebar, replacing the extra settings button on the ribbon.
- New windows show the status bar, and clicking its items works like in the main window.
- Sidebars open at the same width as the main window's, keep that width when the window is
  resized, and come back at their old width after being collapsed.
- A new window's right sidebar starts collapsed when the main window's is collapsed.
- Iconize custom-rule icons (for example on README files) show up in new windows straight away.

## [0.2.0] - 2026-12-08

### Added

- New windows are laid out like the main window: a left sidebar with Obsidian's core file explorer
  plus the main window's other left-sidebar tabs, and a right sidebar mirroring the main window's
  right sidebar.
- A ribbon in each new window that mirrors the main window's ribbon buttons, plus a settings button.
- Collapse/expand buttons for each sidebar in the top-left and top-right tab headers, and the
  commands "Toggle left sidebar in this window" and "Toggle right sidebar in this window".
- A numbered badge on the ribbon and a "Window N ·" title prefix so extra windows are easy to tell
  apart from the main window.

### Changed

- New windows use Obsidian's core file explorer instead of the plugin's own tree, so plugin
  decorations, drag and drop and the full file menu work there. The plugin's tree is now only a
  fallback for when the core file explorer is turned off. Windows opened with 0.1.0 switch over
  automatically.

### Fixed

- Iconize icons inside folders now show up in new windows' file explorers.

## [0.1.0] - 2026-12-07

### Added

- "Open new window" command: a pop-out window with its own file explorer, where clicking a file
  opens it in that same window.
- Right-click a file or folder for new note, new folder, rename and delete.

[Unreleased]: https://github.com/Drivera0/obsidian-multi-window/compare/0.26.0...HEAD
[0.26.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.25.2...0.26.0
[0.25.2]: https://github.com/Drivera0/obsidian-multi-window/compare/0.25.1...0.25.2
[0.25.1]: https://github.com/Drivera0/obsidian-multi-window/compare/0.25.0...0.25.1
[0.25.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.24.1...0.25.0
[0.24.1]: https://github.com/Drivera0/obsidian-multi-window/compare/0.24.0...0.24.1
[0.24.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.9...0.24.0
[0.23.9]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.8...0.23.9
[0.23.8]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.7...0.23.8
[0.23.7]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.6...0.23.7
[0.23.6]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.5...0.23.6
[0.23.5]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.4...0.23.5
[0.23.4]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.3...0.23.4
[0.23.3]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.2...0.23.3
[0.23.2]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.1...0.23.2
[0.23.1]: https://github.com/Drivera0/obsidian-multi-window/compare/0.23.0...0.23.1
[0.23.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.22.0...0.23.0
[0.22.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.21.0...0.22.0
[0.21.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.20.0...0.21.0
[0.20.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.19.0...0.20.0
[0.19.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.18.0...0.19.0
[0.18.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.17.0...0.18.0
[0.17.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.16.0...0.17.0
[0.16.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.15.0...0.16.0
[0.15.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.14.0...0.15.0
[0.14.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.13.0...0.14.0
[0.13.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.12.0...0.13.0
[0.12.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.11.0...0.12.0
[0.11.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.10.0...0.11.0
[0.10.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.9.0...0.10.0
[0.9.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.8.0...0.9.0
[0.8.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.7.1...0.8.0
[0.7.1]: https://github.com/Drivera0/obsidian-multi-window/compare/0.7.0...0.7.1
[0.7.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.6.3...0.7.0
[0.6.3]: https://github.com/Drivera0/obsidian-multi-window/compare/0.6.2...0.6.3
[0.6.2]: https://github.com/Drivera0/obsidian-multi-window/compare/0.6.1...0.6.2
[0.6.1]: https://github.com/Drivera0/obsidian-multi-window/compare/0.6.0...0.6.1
[0.6.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.5.1...0.6.0
[0.5.1]: https://github.com/Drivera0/obsidian-multi-window/compare/0.5.0...0.5.1
[0.5.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.4.4...0.5.0
[0.4.4]: https://github.com/Drivera0/obsidian-multi-window/compare/0.4.3...0.4.4
[0.4.3]: https://github.com/Drivera0/obsidian-multi-window/compare/0.4.2...0.4.3
[0.4.2]: https://github.com/Drivera0/obsidian-multi-window/compare/0.4.1...0.4.2
[0.4.1]: https://github.com/Drivera0/obsidian-multi-window/compare/0.4.0...0.4.1
[0.4.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.3.0...0.4.0
[0.3.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.2.1...0.3.0
[0.2.1]: https://github.com/Drivera0/obsidian-multi-window/compare/0.2.0...0.2.1
[0.2.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.1.0...0.2.0
[0.1.0]: https://github.com/Drivera0/obsidian-multi-window/releases/tag/0.1.0
