# Architecture

How Multi Window is built, and why. For where each file is and how to run the tests, see [CONTRIBUTING.md](CONTRIBUTING.md).

## The problem

Obsidian's pop-out windows hold tabs and nothing else: no sidebars, no file explorer, no ribbon. And most of Obsidian assumes one window. Search, the graph, the outline, the quick switcher and "the active note" are all app-wide.

The plugin makes each pop-out a full window (sidebars, explorer, ribbon, status bar) and gives each window its own context: its own folder, and panels that follow that window. Obsidian has no public API for most of this, which shapes the whole design.

## Layers

```mermaid
flowchart TD
    main["main.ts<br/>builds the core, loads the features"]

    subgraph features["Features (features.ts: 27 entries, each loads on its own)"]
        direction LR
        f1["Scoped panels<br/>Search, graph, tags,<br/>backlinks, Bases, switcher"]
        f2["Per-window choices<br/>color, zoom, theme,<br/>focus mode"]
        f3["Across windows<br/>linked scroll, reading window,<br/>sessions, layouts"]
        f4["Other plugins<br/>Folder Focus Mode,<br/>Smart Connections"]
    end

    subgraph core["Core"]
        direction LR
        registry["WindowRegistry<br/>which windows are ours"]
        manager["WindowManager<br/>builds and sizes sidebars"]
        scope["FolderScope<br/>one folder per window"]
        groups["WindowGroups<br/>combined windows"]
        persistence["Persistence<br/>windows after a restart"]
        saved["Saved<br/>layouts, sessions,<br/>templates, choices"]
    end

    subgraph base["Foundations"]
        direction LR
        pure["Pure logic<br/>layout, paths, colors,<br/>groupModel, savedData"]
        store["Store<br/>data.json: versioned,<br/>one write at a time"]
        internals["internals/<br/>every undocumented<br/>Obsidian API, guarded"]
    end

    obsidian["Obsidian and Electron"]

    main --> features
    main --> core
    features --> core
    core --> base
    features --> base
    internals --> obsidian
    store --> obsidian
```

Dependencies point down. A feature may use the core and the foundations; the core never imports a feature; pure logic imports nothing from Obsidian at runtime.

| Layer | Role | Rule |
| --- | --- | --- |
| `main.ts` | Builds the core, then loads `features()` | No feature logic |
| Features | One thing the plugin does, set up from the core alone | A feature never depends on another feature loading |
| Core | Windows, their folders, combined windows, saved state | Knows nothing about features |
| Pure logic | Math and parsing | No `obsidian` import at runtime, so Node can test it |
| Store | `data.json` | The only code that reads or writes it |
| `Saved` | What the user saved or chose, one class per kind: layouts, sessions, templates, choices | Features change saved data only through it |
| `internals/` | Undocumented Obsidian and Electron APIs | The only place they are touched; never throws |

## Design decisions

### 1. Every undocumented API lives in one folder, behind a guard

Most of what the plugin does needs APIs that are not in `obsidian.d.ts`: the layout tree's children, the file explorer's item list, the Search view's result DOM, Electron's window. Obsidian changes these without notice.

All of that access is in `src/internals/`, one file per part of Obsidian. Every function there:

- checks at runtime that what it needs exists and has the expected type;
- catches its own errors and warns once in the console, naming the missing API;
- returns a neutral value (`null`, `false`, `[]`) so the caller falls back to public-API behaviour.

Where the plugin has to change what Obsidian or another plugin does, it replaces a method or a property through `internals/patch.ts` (`replaceMethod`, `replaceProperty`). Other plugins patch the same things, and plugins unload in any order. So each replacement keeps a switch: if it is still on top when the plugin unloads, what was there is put back; if another plugin has patched on top since, theirs is left alone and ours stays in the chain, passing every call straight through. Nothing of the plugin runs after it has unloaded.

**Trade-off.** It costs a wrapper function per internal, and callers must handle "not available". In return, an Obsidian update that breaks an internal turns one feature off instead of breaking the plugin, and the console says which API went missing.

### 2. A window is ours by what its layout looks like now

A pop-out is one of the plugin's windows if its first column holds only sidebar views, with a file explorer among them (`sidebarColumns` in `layout.ts`). `WindowRegistry` works this out from the live layout on every call and keeps no list.

**Why not a list of windows with ids?**

- Obsidian restores pop-outs itself after a restart, so the plugin has to recognise windows it did not open in this session.
- The user can close or drag any tab at any time, which can make a window stop being ours.
- Obsidian announces layout changes to plugins after a delay. A kept list would be wrong right after a window is built or rearranged, which is exactly when the plugin asks.

**Trade-off.** Each lookup walks the open tabs. That is one pass however many windows there are, and at a few hundred tabs it is cheap, so correctness won over caching.

`WindowRegistry` only reads. `WindowManager` is the only code that changes a window's sidebars.

### 3. Features load from a list, each on its own

`features.ts` is one ordered list. Each entry has an id and a `load(core)` that adds its commands, events and child components to the plugin. `loadFeatures` runs them in order and catches what any of them throws.

**Why.** Before, `main.ts` built everything in sequence, so one failure during startup stopped everything after it. Now a feature that fails is skipped and named in the console, and the rest still load. Adding a feature is a module plus one entry in the list.

**Trade-off.** Features cannot call each other directly. The one place this matters (the number badge takes its color from the window-colors feature) is handled inside the list, and the badge has no color if that feature failed.

### 4. `data.json` goes through a versioned store with a write queue

`Store` reads `data.json` once, brings it up to the current schema version one migration step at a time, and parses it defensively: anything that does not fit is dropped or replaced with a default, never passed on.

Writes run one at a time. A write asked for while another is running is folded into a single follow-up write of the latest data, so an older save can never land after a newer one.

`Persistence` debounces saves with a timer on the main window instead of Obsidian's `debounce()`. Obsidian's runs its timer in whichever window is active, and when that window closes first (a window just combined into another), the timer is lost and the change is never saved.

### 5. A window is found again after a restart by its leaf ids

Obsidian restores each pop-out's tabs, size and position, but knows nothing about its folder, lock or collapsed sidebars. The plugin saves those next to the ids of the window's leaves, which Obsidian keeps across restarts, and matches each restored window to its saved entry by any shared id.

A window the user closes is forgotten a few seconds later. Windows that close because Obsidian is quitting must keep their entry, so the forget timers are cancelled on `beforeunload`, and entries for windows that never come back are dropped at the next start.

### 6. Features talk through four events

The core triggers events on Obsidian's workspace, and features listen:

| Event | Fired when | Tells listeners |
| --- | --- | --- |
| `multi-window:scope-change` | A window's folder or lock changes | The window, its folder and lock now, and why: `folder`, `lock` or `redraw` (a folder was renamed) |
| `multi-window:sidebar-toggle` | A sidebar of one of our windows is shown or hidden | The window, the side, and whether it is now collapsed |
| `multi-window:group-change` | Windows are combined, switched, separated or renumbered | A window that changed |
| `multi-window:prefs-change` | Saved choices are loaded or changed | Nothing: listeners redo what they show from all the choices |

`events.ts` has one type, `MultiWindowEvents`, that maps each event name to what it tells. `emit()` and `workspace.on()` are typed from it, so a trigger that leaves a field out, or a listener that reads one that is not there, does not compile.

Trade-off: `prefs-change` says nothing about which choice changed. Each listener rebuilds a few CSS classes or one status bar item, so telling them apart would save little, and a listener cannot miss a choice it depends on.

Example: choosing a folder for a window.

```mermaid
sequenceDiagram
    actor User
    participant Scope as FolderScope
    participant Explorer as internals/explorer
    participant WS as workspace events
    participant Panels as Scoped panels
    participant Persist as Persistence
    participant Store

    User->>Scope: Show only this folder in this window
    Scope->>Explorer: scopeFileExplorer(view, folder)
    Scope->>WS: trigger scope-change (window)
    WS-->>Panels: refilter Search, graph, tags...
    WS-->>Persist: snapshot every window
    Persist->>Store: write() after 500 ms
    Store->>Store: one write at a time
```

`FolderScope` does not know which panels exist. A new scoped panel listens for the event and needs no change anywhere else.

### 7. The settings page is described once and drawn two ways

Obsidian 1.13 added declarative settings (`getSettingDefinitions()`), which also puts a plugin's settings in the settings search. The plugin supports Obsidian from 1.7.2, where only the older `display()` exists.

`settingsTab.ts` builds one description of the page from `Saved` (rows with a name, a line of text and their controls). `getSettingDefinitions()` hands it to Obsidian 1.13 and later; `display()` draws the same rows itself on older versions. Each list has an add button, which runs the same function as the matching command (`chooseHomeNote`, `saveSession` and so on), asking first for the folder or window the command would take from the active window. The page redraws through `Saved.onChange`, so a change made by a command shows on the open page.

Trade-off: two short drawing paths instead of one. The end-to-end suite runs both: the page as the app draws it, then `display()` called directly.

## Testing

| Level | What | How |
| --- | --- | --- |
| Unit | Pure logic: column widths, window recognition, path handling, the store and its migrations, the feature loader | Node's test runner, no Obsidian |
| End-to-end | Every feature, in a real Obsidian, across four restarts | A separate Obsidian on a throwaway vault and profile, driven over the Chrome DevTools protocol |
| Release | What the community directory checks: manifest, CSS, network use, flagged behaviour | `scripts/check-release.mjs` |

The split between pure logic and Obsidian code exists for the first row: anything that can be decided without Obsidian is a plain function, so it can be tested in milliseconds. The rest can only be trusted in the real app, which is what the end-to-end suite is for.

CI runs the whole end-to-end suite five times: on Windows, macOS and Linux with Obsidian 1.15.1; on Windows with Obsidian 1.12.7, the last version from before declarative settings; and on Windows with Obsidian 1.7.7, the last release of the oldest version the manifest allows. Each has caught something the others did not: a small screen on the Windows and macOS runners, macOS reporting a closed window later than a test waited for, a bug on Obsidian 1.12, which loads a panel's note through a different method than later versions, and Obsidian 1.7 no longer saving its window layout once pop-out windows have been closed, which the plugin now does for it. Obsidian 1.8.10, 1.9.14, 1.10.6 and 1.11.7 passed the whole suite when the 1.7.7 run was added; they are not run on every change.

A suite that does not finish in two minutes is reported as failed, with the last check it passed, and so is a test Obsidian that does not start or quit: a run cannot hang.

## Known limits

- Of Obsidian 1.7, only 1.7.7 is tested; the manifest allows 1.7.2 and later.
- The end-to-end runs on Obsidian older than 1.15.1 are on Windows only.
