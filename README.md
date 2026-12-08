# Multi Window for Obsidian

Open **multiple full windows of the same vault**, each with its own sidebar and file explorer, so you can multitask across monitors.

Obsidian already lets you open two *different* vaults side by side, and its built-in pop-out windows can show a note, but pop-outs have no sidebars or file explorer. This plugin gives a pop-out window its own file explorer. Clicking a file there opens it in *that* window.

Every window works on the same vault in the same Obsidian process. Nothing is copied or synced: an edit in one window is the same file the other window sees, and links, search and tags stay vault-wide.

> Status: early development. Desktop only.

## Features

| Feature | Status |
| --- | --- |
| **Open new window** command: pop-out with its own left file explorer; files open in that window | ✅ |
| Folder scoping per window (e.g. one window on `School`, another on `Coop`), lockable | planned |
| Collapsible, resizable sidebars with file explorer, search and outline tabs | planned |
| Per-window outline and backlinks that follow the note active in that window | planned |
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

- Command palette → **Multi Window: Open new window**. A new window opens with a file explorer on the left and an empty tab on the right.
- Click a file in that window's explorer to open it in that window. Ctrl/Cmd-click opens it in a new tab in that window.
- Right-click a file or folder in the explorer to create a new note or folder, rename, or delete.
- Drag the divider between the explorer and the editor to resize it.

## Known limitations

- The window's explorer is the plugin's own lightweight file tree, not Obsidian's core file explorer (the core one can only exist once). It does not support drag-and-drop yet.
- Some behavior relies on undocumented Obsidian internals. All of it lives in `src/internals.ts` and is guarded by runtime checks, so an Obsidian update should degrade a feature instead of crashing the plugin.

## License

[MPL-2.0](LICENSE). You can use, study, change and share this plugin. If you distribute a modified version of its files, those files must stay open source under the same license.
