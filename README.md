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
| Folder scoping per window (e.g. one window on `School`, another on `Coop`), lockable | planned |
| Per-window outline and backlinks that follow the note active in that window | ✅ |
| Windows restore on restart with their display, scope, sidebars and tabs | planned |
| Scope the main window too | planned |

## Install

### Manual install

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release, or build them yourself (see below).
2. Copy them into `<your vault>/.obsidian/plugins/obsidian-multi-window/`.
3. In Obsidian, open **Settings → Community plugins**, reload the list, and enable **Multi Window**.

### Build from source

```bash
npm install
npm run build
```

`npm run dev` rebuilds on save.

## Usage

- Command palette → **Multi Window: Open new window**. A new window opens laid out like your main window: a ribbon, a left sidebar with the file explorer and your other left-sidebar tabs, the editor, and a right sidebar with your right-sidebar tabs.
- Click a file in that window's explorer (or search, bookmarks...) to open it in that window. Ctrl/Cmd-click opens it in a new tab in that window.
- Collapse or expand each sidebar with the buttons in the top-left and top-right tab headers, or the commands **Toggle left/right sidebar in this window**. Drag the dividers to resize.
- The ribbon shows the same plugin buttons as the main window. They act on the window you clicked them in.
- Each extra window has a numbered badge at the bottom of its ribbon and "Window N ·" in its title.
- Outline, backlinks, outgoing links and other sidebar views that follow the active note follow the note active in *their own* window. Working in window 2 doesn't change the main window's outline, and the other way round. Views you pin or link to a tab keep doing that.

## Known limitations

- Sidebars in extra windows are split columns inside the window, not Obsidian's own sidebar docks (those only exist in the main window). They look and behave the same, but sidebar-specific settings don't apply to them.
- Whether a sidebar is collapsed is not yet remembered after a restart.
- If the core file explorer is turned off, the plugin falls back to its own lightweight file tree.
- Some behavior relies on undocumented Obsidian internals. All of it lives in `src/internals.ts` and is guarded by runtime checks, so an Obsidian update should degrade a feature instead of crashing the plugin.

## License

[MPL-2.0](LICENSE). You can use, study, change and share this plugin. If you distribute a modified version of its files, those files must stay open source under the same license.
