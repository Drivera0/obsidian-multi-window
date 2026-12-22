import { App, Component, Plugin, TFolder } from "obsidian";
import { GROUP_CHANGE_EVENT, PREFS_CHANGE_EVENT, SCOPE_CHANGE_EVENT, SIDEBAR_TOGGLE_EVENT } from "./events";
import type { FolderScope } from "./folderScope";
import { getLeafId } from "./internals/workspace";
import type { SavedLayout, SavedPrefs, SavedScope, SavedSession, SavedWindow, Side } from "./savedData";
import { Store } from "./store";
import type { WindowGroups } from "./windowGroups";
import type { ManagedWindow, WindowManager } from "./windowManager";

/** How long after startup to keep looking for saved windows that Obsidian is still restoring. */
const RESTORE_WINDOW_MS = 15000;
/** How long after a window closes to forget it, unless Obsidian is quitting. */
const FORGET_CLOSED_MS = 3000;

/**
 * Persistence across restarts. Obsidian already restores each pop-out's
 * position (display), size, tabs and sidebar columns from its layout. This
 * adds what only the plugin knows: the window's folder and lock, and which
 * sidebars are collapsed; and the main window's folder and lock. Saved in the plugin's data.json (read and
 * written by the Store, see store.ts); each window is found again by the ids
 * of its leaves, which Obsidian keeps across restarts.
 *
 * A window the user closes is forgotten a few seconds later. Windows closing
 * because Obsidian quits must not erase their entry; leftovers are dropped
 * at the next startup, for windows that did not come back.
 */
export class Persistence extends Component {
	private store: Store;
	private loaded: Promise<void> | null = null;
	private byWindow = new Map<Window, SavedWindow>();
	/** Saved windows not matched to a live window yet (only during startup). */
	private pending = new Set<SavedWindow>();
	private restoring = false;
	private ready = false;
	private pruneTimer: number | null = null;
	/** Windows closed during the session, forgotten after a delay (see onload). */
	private closeTimers = new Set<number>();
	/** Pending save, on the main window's timer (see requestSave). */
	private saveTimer: number | null = null;

	constructor(
		private app: App,
		plugin: Plugin,
		private manager: WindowManager,
		private scope: FolderScope,
		private groups: WindowGroups,
	) {
		super();
		this.store = new Store({ load: () => plugin.loadData(), save: (data) => plugin.saveData(data) });
	}

	/** The saved windows; the same array until data.json is read, then the one read from it. */
	private get entries(): SavedWindow[] {
		return this.store.data.windows;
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
		this.registerEvent(workspace.on(GROUP_CHANGE_EVENT, changed));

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
		// A change from the last half second (a window just combined) would be
		// lost, and windows hidden in a combined one close with the plugin: save now.
		if (this.saveTimer !== null) {
			window.clearTimeout(this.saveTimer);
			void this.save();
		}
		this.saveTimer = null;
		this.cancelCloseTimers();
		if (this.pruneTimer !== null) window.clearTimeout(this.pruneTimer);
	}

	/** data.json, read the first time it is needed; PREFS_CHANGE_EVENT follows, once. */
	private dataLoaded(): Promise<void> {
		this.loaded ??= this.store.load().then(() => {
			this.app.workspace.trigger(PREFS_CHANGE_EVENT, window);
		});
		return this.loaded;
	}

	// ---- saved layouts ----------------------------------------------------------------------

	async layouts(): Promise<readonly SavedLayout[]> {
		await this.dataLoaded();
		return this.store.data.layouts;
	}

	/** Save `layout`, in place of any saved one with the same name. */
	async saveLayout(layout: SavedLayout): Promise<void> {
		await this.dataLoaded();
		const { layouts } = this.store.data;
		const index = layouts.findIndex((l) => l.name === layout.name);
		if (index >= 0) layouts[index] = layout;
		else layouts.push(layout);
		await this.save();
	}

	async deleteLayout(name: string): Promise<void> {
		await this.dataLoaded();
		this.store.data.layouts = this.store.data.layouts.filter((l) => l.name !== name);
		await this.save();
	}

	// ---- sessions (every window at once) ----------------------------------------------------

	async sessions(): Promise<readonly SavedSession[]> {
		await this.dataLoaded();
		return this.store.data.sessions;
	}

	/** Save `session`, in place of any saved one with the same name. */
	async saveSession(session: SavedSession): Promise<void> {
		await this.dataLoaded();
		const { sessions } = this.store.data;
		const index = sessions.findIndex((s) => s.name === session.name);
		if (index >= 0) sessions[index] = session;
		else sessions.push(session);
		await this.save();
	}

	async deleteSession(name: string): Promise<void> {
		await this.dataLoaded();
		this.store.data.sessions = this.store.data.sessions.filter((s) => s.name !== name);
		await this.save();
	}

	// ---- new-note templates per folder --------------------------------------------------------

	async templates(): Promise<Readonly<Record<string, string>>> {
		await this.dataLoaded();
		return this.store.data.folderTemplates;
	}

	/** Set (or with null, remove) the template for new notes in `folder`. */
	async setTemplate(folder: string, template: string | null): Promise<void> {
		await this.dataLoaded();
		const { folderTemplates } = this.store.data;
		if (template) folderTemplates[folder] = template;
		else delete folderTemplates[folder];
		await this.save();
	}

	// ---- choices made with commands -------------------------------------------------------------

	/** The saved choices as they are now (the defaults until data.json is read; PREFS_CHANGE_EVENT follows). */
	prefs(): Readonly<SavedPrefs> {
		return this.store.data.prefs;
	}

	async updatePrefs(change: (prefs: SavedPrefs) => void): Promise<void> {
		await this.dataLoaded();
		change(this.store.data.prefs);
		this.app.workspace.trigger(PREFS_CHANGE_EVENT, window);
		await this.save();
	}

	/** Follow a renamed file or folder in folder templates, colors and home notes. */
	async renamePaths(move: (path: string) => string): Promise<void> {
		await this.dataLoaded();
		let changed = false;
		const remap = <T>(map: Record<string, T>, value: (v: T) => T): Record<string, T> => {
			const next: Record<string, T> = {};
			for (const [key, v] of Object.entries(map)) {
				const k = move(key);
				const nv = value(v);
				if (k !== key || nv !== v) changed = true;
				next[k] = nv;
			}
			return next;
		};
		const data = this.store.data;
		const templates = remap(data.folderTemplates, (t) => move(t));
		const colors = remap(data.prefs.folderColors, (c) => c);
		const homes = remap(data.prefs.homeNotes, (h) => move(h));
		if (!changed) return;
		data.folderTemplates = templates;
		data.prefs.folderColors = colors;
		data.prefs.homeNotes = homes;
		this.app.workspace.trigger(PREFS_CHANGE_EVENT, window);
		await this.save();
	}

	private async start(): Promise<void> {
		await this.dataLoaded();
		this.pending = new Set(this.entries);
		this.restoreScope(window, this.store.data.main.scope);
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
			this.groups.restore(m.win, entry.number, entry.hidden, entry.shownIndex);
			this.restoreScope(m.win, scope);
			for (const side of ["left", "right"] as Side[]) {
				if (collapsed[side] !== this.manager.isCollapsed(m, side)) this.manager.setCollapsed(m, side, collapsed[side], false);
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
		this.store.data.main.scope = main ? { path: main.folder.path, locked: main.locked } : null;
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
			const group = this.groups.export(m.win);
			if (group) {
				entry.number = group.number;
				if (group.hidden.length) {
					entry.hidden = group.hidden;
					entry.shownIndex = group.shownIndex;
				} else {
					delete entry.hidden;
					delete entry.shownIndex;
				}
			}
		}
		this.requestSave();
	}

	private leafIds(m: ManagedWindow): string[] {
		return this.manager
			.leavesIn(m.container)
			.map((l) => getLeafId(l))
			.filter((id): id is string => !!id);
	}

	/**
	 * Save half a second after the last change. Not Obsidian's debounce(): it
	 * runs its timer in the window active at the time, and when that window
	 * closes first (a window just combined into another, or closed by the
	 * user) the timer is lost and no later change is saved. The main window
	 * lives as long as the plugin, so its timer always runs.
	 */
	private requestSave(): void {
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => {
			this.saveTimer = null;
			void this.save();
		}, 500);
	}

	private save(): Promise<void> {
		return this.store.write();
	}
}
