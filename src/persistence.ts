import { App, Component, debounce, Plugin, TFolder } from "obsidian";
import { SCOPE_CHANGE_EVENT, SIDEBAR_TOGGLE_EVENT } from "./events";
import type { FolderScope } from "./folderScope";
import { getLeafId } from "./internals";
import type { ManagedWindow, Side, WindowManager } from "./windowManager";

/** What the plugin remembers about one window (Obsidian remembers the rest). */
interface SavedWindow {
	/** Ids of the window's leaves when it was last saved; used to find it again after a restart. */
	leafIds: string[];
	scope: SavedScope;
	collapsed: Record<Side, boolean>;
}

type SavedScope = { path: string; locked: boolean } | null;

interface SavedData {
	/** The main window's folder. */
	main: { scope: SavedScope };
	windows: SavedWindow[];
}

/** How long after startup to keep looking for saved windows that Obsidian is still restoring. */
const RESTORE_WINDOW_MS = 15000;
/** How long after a window closes to forget it, unless Obsidian is quitting. */
const FORGET_CLOSED_MS = 3000;

/**
 * Persistence across restarts. Obsidian already restores each pop-out's
 * position (display), size, tabs and sidebar columns from its layout. This
 * adds what only the plugin knows: the window's folder and lock, and which
 * sidebars are collapsed; and the main window's folder and lock. Saved in the plugin's data.json; each window is
 * found again by the ids of its leaves, which Obsidian keeps across restarts.
 *
 * A window the user closes is forgotten a few seconds later. Windows closing
 * because Obsidian quits must not erase their entry; leftovers are dropped
 * at the next startup, for windows that did not come back.
 */
export class Persistence extends Component {
	private entries: SavedWindow[] = [];
	private mainScope: SavedScope = null;
	private byWindow = new Map<Window, SavedWindow>();
	/** Saved windows not matched to a live window yet (only during startup). */
	private pending = new Set<SavedWindow>();
	private restoring = false;
	private ready = false;
	private pruneTimer: number | null = null;
	/** Windows closed during the session, forgotten after a delay (see onload). */
	private closeTimers = new Set<number>();
	private requestSave = debounce(() => void this.save(), 500, true);

	constructor(
		private app: App,
		private plugin: Plugin,
		private manager: WindowManager,
		private scope: FolderScope,
	) {
		super();
	}

	onload(): void {
		const { workspace } = this.app;
		workspace.onLayoutReady(() => void this.start());
		const changed = () => {
			// Restoring a window changes its folder and sidebars, which fires these
			// events: ignore them until the restore is done.
			if (!this.ready || this.restoring) return;
			this.matchPending();
			this.snapshot();
		};
		this.registerEvent(workspace.on("layout-change", changed));
		this.registerEvent(workspace.on(SCOPE_CHANGE_EVENT, changed));
		this.registerEvent(workspace.on(SIDEBAR_TOGGLE_EVENT, changed));

		// A window the user closes is forgotten a little later. When Obsidian
		// quits, its windows close too, but then the app is gone before the
		// timer runs, so their entries are kept for the next start.
		this.registerEvent(
			workspace.on("window-close", (_w, win) => {
				const entry = this.byWindow.get(win);
				if (!entry) return;
				this.byWindow.delete(win);
				const timer = window.setTimeout(() => {
					this.closeTimers.delete(timer);
					this.entries.remove(entry);
					this.requestSave();
				}, FORGET_CLOSED_MS);
				this.closeTimers.add(timer);
			}),
		);
		// Quitting: keep every entry.
		this.registerDomEvent(window, "beforeunload", () => this.cancelCloseTimers());
	}

	private cancelCloseTimers(): void {
		for (const timer of this.closeTimers) window.clearTimeout(timer);
		this.closeTimers.clear();
	}

	onunload(): void {
		this.requestSave.cancel();
		this.cancelCloseTimers();
		if (this.pruneTimer !== null) window.clearTimeout(this.pruneTimer);
	}

	private async start(): Promise<void> {
		const data = (await this.plugin.loadData()) as Partial<SavedData> | null;
		this.entries = Array.isArray(data?.windows) ? data.windows.filter(isSavedWindow) : [];
		this.pending = new Set(this.entries);
		const main = data?.main?.scope;
		this.mainScope = main && typeof main.path === "string" ? { path: main.path, locked: !!main.locked } : null;
		this.restoreScope(window, this.mainScope);
		this.ready = true;
		this.matchPending();
		// Windows that have not come back by now were closed: forget them.
		this.pruneTimer = window.setTimeout(() => {
			this.pruneTimer = null;
			for (const entry of this.pending) this.entries.remove(entry);
			this.pending.clear();
			this.snapshot();
		}, RESTORE_WINDOW_MS);
	}

	/** Give saved state back to windows Obsidian has restored. */
	private matchPending(): void {
		if (!this.pending.size || this.restoring) return;
		for (const m of this.manager.getManagedWindows()) {
			if (this.byWindow.has(m.win)) continue;
			const ids = new Set(this.leafIds(m));
			const entry = [...this.pending].find((e) => e.leafIds.some((id) => ids.has(id)));
			if (!entry) continue;
			this.pending.delete(entry);
			this.byWindow.set(m.win, entry);
			this.restore(m, entry);
		}
	}

	private restore(m: ManagedWindow, entry: SavedWindow): void {
		const { scope, collapsed } = entry;
		this.restoring = true;
		try {
			this.restoreScope(m.win, scope);
			for (const side of ["left", "right"] as Side[]) {
				if (collapsed[side] !== this.manager.isCollapsed(m, side)) this.manager.setCollapsed(m, side, collapsed[side]);
			}
		} finally {
			this.restoring = false;
		}
	}

	private restoreScope(win: Window, saved: SavedScope): void {
		const folder = saved ? this.app.vault.getAbstractFileByPath(saved.path) : null;
		if (saved && folder instanceof TFolder) this.scope.set(win, folder, saved.locked);
	}

	/** Record the current state of every live window, then save. */
	private snapshot(): void {
		if (this.restoring) return;
		const main = this.scope.get(window);
		this.mainScope = main ? { path: main.folder.path, locked: main.locked } : null;
		for (const m of this.manager.getManagedWindows()) {
			let entry = this.byWindow.get(m.win);
			if (!entry) {
				entry = { leafIds: [], scope: null, collapsed: { left: false, right: false } };
				this.entries.push(entry);
				this.byWindow.set(m.win, entry);
			}
			const scope = this.scope.get(m.win);
			entry.leafIds = this.leafIds(m);
			entry.scope = scope ? { path: scope.folder.path, locked: scope.locked } : null;
			entry.collapsed = { left: this.manager.isCollapsed(m, "left"), right: this.manager.isCollapsed(m, "right") };
		}
		this.requestSave();
	}

	private leafIds(m: ManagedWindow): string[] {
		return this.manager
			.leavesIn(m.container)
			.map((l) => getLeafId(l))
			.filter((id): id is string => !!id);
	}

	private async save(): Promise<void> {
		const data: SavedData = { main: { scope: this.mainScope }, windows: this.entries };
		await this.plugin.saveData(data);
	}
}

function isSavedWindow(x: unknown): x is SavedWindow {
	const w = x as SavedWindow;
	return !!w && Array.isArray(w.leafIds) && typeof w.collapsed === "object" && w.collapsed !== null;
}
