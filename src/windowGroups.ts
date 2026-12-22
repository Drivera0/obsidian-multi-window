import { App, Component, Notice, Plugin, TextFileView, TFolder, WorkspaceItem, WorkspaceLeaf } from "obsidian";
import { GROUP_CHANGE_EVENT } from "./events";
import type { FolderScope } from "./folderScope";
import { lowestFree, Member, neighborIndex, resolveNumbers, shownIndex } from "./groupModel";
import { forgetFoldKey, restoreFoldKey, useOwnFoldKey } from "./internals/explorer";
import { deserializeItem, getChildren, getCurrentTabIndex, getItemEl, insertChild, leavesUnder, recomputeDimensions, removeChild, serializeItem, setItemSize } from "./internals/workspace";
import { isSameOrInside, renameInLayout } from "./paths";
import { SavedHidden, SavedLayout, SavedScope, Side, withoutLeafIds } from "./savedData";
import type { ManagedWindow, WindowManager } from "./windowManager";
import { isEditorLeaf } from "./windows";

/** A combined window that is not on screen, and everything needed to show it again. */
export interface Snapshot {
	/**
	 * Its columns, still loaded, kept off screen in the window that holds
	 * them; showing it puts them back as they were. Null when only `layout`
	 * is known: after a restart, or after it moved to another window.
	 */
	items: WorkspaceItem[] | null;
	/** Its columns in Obsidian's layout format, for the disk and when `items` is null. */
	layout: Record<string, unknown>[];
	scope: SavedScope;
	collapsed: Record<Side, boolean>;
	/** Scroll positions in its columns: elements off screen lose them. */
	scrolls: { el: HTMLElement; top: number; left: number }[];
	/** The tab it was working in, to focus again. */
	editor: WorkspaceLeaf | null;
}

/** A window's number and whether it is the one on screen, for the ribbon badges. */
export interface MemberInfo {
	number: number;
	shown: boolean;
	/** The folder it shows, or null for the whole vault. */
	folder: string | null;
}

type GroupMember = Member<Snapshot>;

const SIDES: Side[] = ["left", "right"];
/** How long after a window closes to forget its open folders, unless Obsidian is quitting. Same as persistence.ts. */
const FORGET_CLOSED_MS = 3000;
/** After startup, windows still not back by now are gone: drop their open folders. Longer than persistence.ts's wait. */
const CLEANUP_AFTER_MS = 20000;
/** Window numbers checked for leftover open folders at startup. */
const MAX_NUMBER_CLEANED = 64;
const isLeaf = (x: WorkspaceItem): x is WorkspaceLeaf => x instanceof WorkspaceLeaf;

/**
 * Window groups. Windows can be combined into one: drag a window's number
 * onto another window's ribbon. The combined window shows one of them at a
 * time; click a number to switch, or drag a number away to give it its own
 * window again.
 *
 * Switching works like browser tabs: the window you leave stays loaded, off
 * screen, and the one you pick is put back in a single step, so nothing is
 * rebuilt and its scroll positions and undo history are as you left them.
 * Only a window that has not been on screen since a restart, or that just
 * moved in from another window, is built first, from its saved layout
 * (Obsidian's own layout format, the one it restores at startup).
 *
 * Every pop-out we manage has a group, usually of just itself. Its members
 * keep their numbers, and each number remembers its own open folders.
 */
export class WindowGroups extends Component {
	private groups = new Map<Window, GroupMember[]>();
	/** Windows being switched; clicks and drops on them wait until it is done. */
	private busy = new Set<Window>();
	/** Pending "forget the open folders of a closed window" timers (see onload). */
	private forgetTimers = new Set<number>();
	/** Windows whose hidden members are being given windows of their own (see sync). */
	private rescuing = new Set<Window>();

	constructor(
		private app: App,
		private manager: WindowManager,
		private scope: FolderScope,
	) {
		super();
	}

	onload(): void {
		const { workspace } = this.app;
		workspace.onLayoutReady(() => this.sync());
		this.registerEvent(workspace.on("layout-change", () => this.sync()));
		this.registerEvent(
			workspace.on("window-close", (_w, win) => {
				const members = this.groups.get(win);
				if (!members) return;
				for (const m of members) if (m.snapshot) this.dispose(m.snapshot);
				this.groups.delete(win);
				this.changed(win);
				this.forgetFoldsLater(members.map((m) => m.number));
			}),
		);
		// Quitting closes every window too, but those come back after the
		// restart with their folders: keep them.
		this.registerDomEvent(window, "beforeunload", () => this.cancelForget());
		this.registerEvent(this.app.vault.on("rename", (file, oldPath) => this.onRename(file.path, oldPath)));
		// Windows closed while the plugin was off, or that did not come back.
		workspace.onLayoutReady(() => {
			const timer = window.setTimeout(() => {
				this.forgetTimers.delete(timer);
				this.forgetFolds([...Array(MAX_NUMBER_CLEANED - 1).keys()].map((i) => i + 2));
			}, CLEANUP_AFTER_MS);
			this.forgetTimers.add(timer);
		});
	}

	/**
	 * A window the user closed: forget the open folders of its numbers, so a
	 * new window that gets the same number starts fresh. Not right away:
	 * when Obsidian quits, its windows close just before it does, and their
	 * folders must stay for the next start.
	 */
	private forgetFoldsLater(numbers: number[]): void {
		const timer = window.setTimeout(() => {
			this.forgetTimers.delete(timer);
			this.forgetFolds(numbers);
		}, FORGET_CLOSED_MS);
		this.forgetTimers.add(timer);
	}

	/** Forget the open folders of these numbers, except ones a window has now. */
	private forgetFolds(numbers: number[]): void {
		const used = new Set(this.allNumbers());
		for (const n of numbers) if (!used.has(n)) forgetFoldKey(this.app, `mw-${n}`);
	}

	private cancelForget(): void {
		for (const timer of this.forgetTimers) window.clearTimeout(timer);
		this.forgetTimers.clear();
	}

	onunload(): void {
		this.cancelForget();
		for (const m of this.manager.windows.all()) {
			for (const leaf of this.manager.windows.explorerLeaves(m)) restoreFoldKey(leaf.view);
		}
		// Hidden windows close with the plugin; they are saved, and come back
		// when it is turned on again.
		for (const members of this.groups.values()) for (const m of members) if (m.snapshot) this.dispose(m.snapshot);
		this.groups.clear();
		this.busy.clear();
	}

	// ---- state ------------------------------------------------------------------------

	/** Give each managed pop-out a group of its own and a number, once; give its explorer its own folders. */
	private sync(): void {
		const added: Window[] = [];
		for (const m of this.manager.windows.all()) {
			if (!this.groups.has(m.win)) {
				this.groups.set(m.win, [{ number: lowestFree(this.allNumbers()), snapshot: null }]);
				added.push(m.win);
			}
			this.ownFolds(m);
		}
		// A window that stops looking like ours (its explorer was closed) keeps
		// its group: only closing it ends the group.
		for (const win of [...this.groups.keys()]) if (win.closed) this.groups.delete(win);
		for (const win of added) this.changed(win);
		for (const [win, members] of this.groups) {
			if (members.length > 1 && !this.busy.has(win) && !this.rescuing.has(win) && !this.manager.windows.of(win)) void this.rescue(win);
		}
	}

	/**
	 * A combined window that is no longer ours (its file explorer was closed)
	 * has no numbers to click, and is not saved: the windows hidden in it
	 * would be out of reach, and lost at the next restart. Give each its own
	 * window again.
	 */
	private async rescue(win: Window): Promise<void> {
		this.rescuing.add(win);
		try {
			const hidden = (this.groups.get(win) ?? []).filter((x) => x.snapshot).map((x) => x.number);
			if (!hidden.length) return;
			new Notice(`Multi Window: this window's file explorer was closed, so the windows combined into it (${hidden.join(", ")}) get windows of their own again.`);
			for (const number of hidden) await this.separate(win, number);
		} finally {
			this.rescuing.delete(win);
		}
	}

	/**
	 * Keep hidden windows' folders and tabs pointing at renamed files and
	 * folders. Windows on screen, and kept columns, follow by themselves (they
	 * hold the folder or file, not its path); a path saved for later does not.
	 */
	private onRename(path: string, oldPath: string): void {
		const move = (p: string) => (isSameOrInside(p, oldPath) ? path + p.slice(oldPath.length) : p);
		for (const [win, members] of this.groups) {
			let touched = false;
			for (const { snapshot: s } of members) {
				if (!s) continue;
				if (s.scope && isSameOrInside(s.scope.path, oldPath)) {
					s.scope = { ...s.scope, path: move(s.scope.path) };
					touched = true;
				}
				if (!s.items && renameInLayout(s.layout, move)) touched = true;
			}
			if (touched) this.changed(win);
		}
	}

	/** Each window number remembers which folders are open in its explorer. */
	private ownFolds(m: ManagedWindow): void {
		for (const leaf of this.manager.windows.explorerLeaves(m)) {
			if (leaf.isDeferred || leaf.view.getViewType() !== "file-explorer") continue;
			const view = leaf.view;
			useOwnFoldKey(this.app, view, () => {
				const n = this.numberOf(view.containerEl.win);
				return n ? `mw-${n}` : null;
			});
		}
	}

	private allNumbers(): number[] {
		return [...this.groups.values()].flat().map((m) => m.number);
	}

	private changed(win: Window): void {
		this.app.workspace.trigger(GROUP_CHANGE_EVENT, win);
	}

	/** The number of the window shown in `win`, or null if it is not one of ours. */
	numberOf(win: Window): number | null {
		const members = this.groups.get(win);
		if (!members) return null;
		return members[shownIndex(members)]?.number ?? null;
	}

	/** The window that holds number `n`, shown or combined: the main window for 1. Null if no window has it. */
	windowWith(n: number): Window | null {
		if (n === 1) return window;
		for (const [win, members] of this.groups) {
			if (!win.closed && members.some((m) => m.number === n)) return win;
		}
		return null;
	}

	/** Every window combined in `win`, in badge order. */
	membersOf(win: Window): MemberInfo[] {
		return (this.groups.get(win) ?? []).map((m) => ({
			number: m.number,
			shown: m.snapshot === null,
			folder: m.snapshot ? (m.snapshot.scope?.path ?? null) : (this.scope.get(win)?.folder.path ?? null),
		}));
	}

	/** Pop-outs that hold a group, for "Combine with window N" menus. */
	windows(): Window[] {
		return [...this.groups.keys()].filter((win) => !win.closed);
	}

	isBusy(win: Window): boolean {
		return this.busy.has(win);
	}

	// ---- switching ----------------------------------------------------------------------

	/** Show window `number` of the group in `win`. */
	async switchTo(win: Window, number: number): Promise<void> {
		const members = this.groups.get(win);
		const m = this.manager.windows.of(win);
		if (!members || !m || this.busy.has(win)) return;
		const from = shownIndex(members);
		const to = members.findIndex((x) => x.number === number);
		const target = members[to]?.snapshot;
		if (to < 0 || to === from || !target) return;

		this.busy.add(win);
		try {
			// What goes off screen is captured at the swap itself (after any
			// build), so a column added meanwhile goes with it. The group says
			// which window is on screen before the new one gets its folder and
			// open folders, which are looked up by its number.
			await this.showIn(m.container, win, target, () => {
				const current = this.capture(this.manager.windows.of(win) ?? m);
				if (from >= 0) members[from].snapshot = current;
				members[to].snapshot = null;
			});
		} finally {
			this.busy.delete(win);
			this.changed(win);
		}
	}

	/** Show the next window of the group in `win`, wrapping around. */
	async switchNext(win: Window): Promise<void> {
		const members = this.groups.get(win);
		if (!members || members.length < 2) return;
		const next = members[(shownIndex(members) + 1) % members.length];
		await this.switchTo(win, next.number);
	}

	// ---- combining and separating ----------------------------------------------------------

	/** Move window `number` (shown in, or combined into, `from`) into the group of `to`, and show it there. */
	async combine(from: Window, number: number, to: Window): Promise<void> {
		const source = this.groups.get(from);
		const target = this.groups.get(to);
		if (!source || !target || from === to || this.busy.has(from) || this.busy.has(to)) return;
		const index = source.findIndex((x) => x.number === number);
		if (index < 0) return;

		const member = source[index];
		if (member.snapshot === null) {
			if (source.length > 1) {
				// Show another window there first, so this one is off screen.
				await this.switchTo(from, source[neighborIndex(source.length, index)].number);
				// Either window may have closed or changed while that ran.
				if (this.groups.get(from) !== source || this.groups.get(to) !== target || to.closed) return;
			} else {
				const m = this.manager.windows.of(from);
				if (!m) return;
				// Its window closes below and takes the columns with it: keep the layout only.
				member.snapshot = { ...this.capture(m), items: null, layout: this.serialize(getChildren(m.container)) };
			}
		}
		if (member.snapshot === null) return; // the switch above did not happen
		// Columns belong to the window they were made in: another window builds its own.
		this.makePortable(member.snapshot);
		source.splice(index, 1);
		target.push(member);
		if (!source.length) {
			this.groups.delete(from);
			from.close();
		}
		this.changed(from);
		await this.switchTo(to, member.number);
	}

	/**
	 * Give window `number` its own window again, at screen position `at`
	 * (where it was dropped) or just offset from its group's window.
	 */
	async separate(win: Window, number: number, at?: { x: number; y: number }): Promise<void> {
		const members = this.groups.get(win);
		if (!members || members.length < 2 || this.busy.has(win)) return;
		let index = members.findIndex((x) => x.number === number);
		if (index < 0) return;
		if (members[index].snapshot === null) {
			await this.switchTo(win, members[neighborIndex(members.length, index)].number);
			index = members.findIndex((x) => x.number === number);
		}
		const member = members[index];
		const snapshot = member?.snapshot;
		if (!snapshot) return;
		this.makePortable(snapshot);
		members.splice(index, 1);
		this.changed(win);

		const { workspace } = this.app;
		const leaf = workspace.openPopoutLeaf({
			size: { width: win.outerWidth, height: win.outerHeight },
			x: at?.x ?? win.screenX + 40,
			y: at?.y ?? win.screenY + 40,
		});
		await leaf.setViewState({ type: "empty" });
		const container = leaf.getContainer();
		const newWin = container.win;
		this.groups.set(newWin, [{ number: member.number, snapshot: null }]);
		this.busy.add(newWin);
		try {
			if (!(await this.showIn(container, newWin, snapshot, null))) {
				new Notice(`Multi Window: could not rebuild window ${member.number}. See the developer console for details.`);
			}
		} finally {
			this.busy.delete(newWin);
			this.changed(newWin);
		}
	}

	// ---- saved layouts --------------------------------------------------------------------

	/** The window on screen in `win`, ready to save as a named layout. Null if it is not one of ours. */
	layoutOf(win: Window): Omit<SavedLayout, "name"> | null {
		const m = this.manager.windows.of(win);
		if (!m) return null;
		const snapshot = this.capture(m);
		const layout = withoutLeafIds(this.serialize(snapshot.items ?? []));
		if (!layout.length) return null;
		return { layout, scope: snapshot.scope, collapsed: snapshot.collapsed, size: { width: win.outerWidth, height: win.outerHeight } };
	}

	/** Open a saved layout in a new window with a number of its own. Its window, or null if it could not be built. */
	async openLayout(saved: Omit<SavedLayout, "name">): Promise<Window | null> {
		const opened = await this.openGroup([{ number: 0, layout: saved.layout, scope: saved.scope, collapsed: saved.collapsed }], 0, saved.size);
		return opened?.win ?? null;
	}

	/**
	 * Every window combined in `win` with its layout (without leaf ids), and
	 * the number on screen, for a session. Null for a window that is not ours.
	 */
	groupOf(win: Window): { members: SavedHidden[]; shown: number } | null {
		const members = this.groups.get(win);
		const m = this.manager.windows.of(win);
		if (!members || !m) return null;
		const out: SavedHidden[] = [];
		let shown = 0;
		for (const x of members) {
			const s = x.snapshot ?? this.capture(m);
			const layout = withoutLeafIds(s.items ? this.serialize(s.items) : s.layout);
			if (!layout.length) continue;
			out.push({ number: x.number, layout, scope: s.scope, collapsed: { ...s.collapsed } });
			if (x.snapshot === null) shown = x.number;
		}
		return out.length ? { members: out, shown: shown || out[0].number } : null;
	}

	/**
	 * Open `members` combined in one new window, showing the one numbered
	 * `shown`. Each keeps its number if it is free, else gets the lowest free
	 * one. The window and how numbers were changed, or null if it could not be built.
	 */
	async openGroup(
		members: SavedHidden[],
		shown: number,
		size: { width: number; height: number } | null,
	): Promise<{ win: Window; numbers: Map<number, number> } | null> {
		if (!members.length) return null;
		const used = new Set(this.allNumbers());
		const numbers = new Map<number, number>();
		for (const x of members) {
			const n = x.number >= 2 && !used.has(x.number) ? x.number : lowestFree(used);
			used.add(n);
			numbers.set(x.number, n);
		}
		const first = members.find((x) => x.number === shown) ?? members[0];
		const leaf = this.app.workspace.openPopoutLeaf(size ? { size } : undefined);
		await leaf.setViewState({ type: "empty" });
		const container = leaf.getContainer();
		const win = container.win;
		const layoutOnly = (x: SavedHidden): Snapshot => ({ items: null, layout: x.layout, scope: x.scope, collapsed: { ...x.collapsed }, scrolls: [], editor: null });
		this.groups.set(
			win,
			members.map((x) => ({ number: numbers.get(x.number) ?? 0, snapshot: x === first ? null : layoutOnly(x) })),
		);
		this.busy.add(win);
		try {
			return (await this.showIn(container, win, layoutOnly(first), null)) ? { win, numbers } : null;
		} finally {
			this.busy.delete(win);
			this.changed(win);
		}
	}

	// ---- putting columns on and off screen ---------------------------------------------------

	/** The window on screen in `m`, as it is now, ready to be put off screen. */
	private capture(m: ManagedWindow): Snapshot {
		const scope = this.scope.get(m.win);
		const items = [...getChildren(m.container)];
		return {
			items,
			layout: [],
			scope: scope ? { path: scope.folder.path, locked: scope.locked } : null,
			collapsed: { left: this.manager.isCollapsed(m, "left"), right: this.manager.isCollapsed(m, "right") },
			scrolls: captureScrolls(items),
			editor: this.manager.windows.currentEditorLeaf(m),
		};
	}

	/**
	 * Put the columns of `target` on screen in `container`, in place of the
	 * ones there. Kept columns go back in a single step (no frame in between
	 * shows half of each); a window known only by its layout is built first.
	 * The columns taken off are kept loaded if `keepOld` is given (they are
	 * the window being switched away from; it is called just before, to
	 * capture them), else closed.
	 */
	private async showIn(container: WorkspaceItem, win: Window, target: Snapshot, keepOld: (() => void) | null): Promise<boolean> {
		this.manager.finishSlide(win);
		const built = !target.items;
		const items = target.items ?? (await this.build(target.layout));
		if (built && (win.closed || !this.groups.has(win))) {
			// The window closed while its columns were being built: close them too.
			for (const leaf of items.flatMap((i) => leavesUnder(i, isLeaf))) leaf.detach();
			return false;
		}
		if (!items.length) return false;
		this.manager.finishSlide(win);
		keepOld?.();

		// ---- from here to the end of the swap: no awaits, so one frame ----
		const old = [...getChildren(container)];
		for (const item of items) insertChild(container, getChildren(container).length, item);
		const editor = this.editorIn(items, target.editor);
		if (editor) this.app.workspace.setActiveLeaf(editor, { focus: true });
		for (const col of old) {
			if (keepOld) {
				flushSaves(leavesUnder(col, isLeaf));
				removeChild(container, col);
			} else {
				for (const leaf of leavesUnder(col, isLeaf)) leaf.detach();
			}
		}
		recomputeDimensions(container);
		for (const s of target.scrolls) {
			s.el.scrollTop = s.top;
			s.el.scrollLeft = s.left;
		}
		target.items = null;
		target.scrolls = [];
		this.applyState(win, target);
		for (const leaf of items.flatMap((i) => leavesUnder(i, isLeaf))) leaf.view?.onResize();
		// ---- end of swap ----

		if (built) {
			// A freshly built window: load the visible tab of each tab group,
			// which a window that is still opening does not do by itself.
			for (const leaf of items.flatMap((i) => leavesUnder(i, isLeaf))) {
				if (leaf.isDeferred && getChildren(leaf.parent)[getCurrentTabIndex(leaf.parent)] === leaf) await leaf.loadIfDeferred();
			}
		}
		return true;
	}

	/** Columns built from saved layout JSON, not yet in any window. */
	private async build(layout: Record<string, unknown>[]): Promise<WorkspaceItem[]> {
		const items: WorkspaceItem[] = [];
		for (const json of layout) {
			const item = await deserializeItem(this.app.workspace, json);
			if (!item) continue;
			if (typeof json.dimension === "number") setItemSize(item, json.dimension);
			items.push(item);
		}
		return items;
	}

	/** The tab to focus in `items`: the one last used there, or the first visible note. */
	private editorIn(items: WorkspaceItem[], last: WorkspaceLeaf | null): WorkspaceLeaf | null {
		const leaves = items.flatMap((i) => leavesUnder(i, isLeaf));
		if (last && leaves.includes(last) && isEditorLeaf(last)) return last;
		const visible = leaves.filter((l) => getChildren(l.parent)[getCurrentTabIndex(l.parent)] === l);
		return visible.find((l) => isEditorLeaf(l)) ?? null;
	}

	/** Give a window put on screen its folder and collapsed sidebars. */
	private applyState(win: Window, snapshot: Snapshot): void {
		const m = this.manager.windows.of(win);
		if (!m) return;
		for (const side of SIDES) {
			if (this.manager.isCollapsed(m, side) !== snapshot.collapsed[side]) this.manager.setCollapsed(m, side, snapshot.collapsed[side], false);
		}
		const folder = snapshot.scope ? this.app.vault.getAbstractFileByPath(snapshot.scope.path) : null;
		this.scope.set(win, folder instanceof TFolder ? folder : null, snapshot.scope?.locked ?? false);
		this.ownFolds(m);
	}

	private serialize(items: WorkspaceItem[]): Record<string, unknown>[] {
		return items.map((c) => serializeItem(c)).filter((json): json is Record<string, unknown> => json !== null);
	}

	/** Keep only the layout of a hidden window and close its loaded columns (it is moving to another window). */
	private makePortable(snapshot: Snapshot): void {
		if (!snapshot.items) return;
		snapshot.layout = this.serialize(snapshot.items);
		this.dispose(snapshot);
	}

	/** Close the loaded columns of a hidden window. */
	private dispose(snapshot: Snapshot): void {
		if (!snapshot.items) return;
		if (!snapshot.layout.length) snapshot.layout = this.serialize(snapshot.items);
		for (const leaf of snapshot.items.flatMap((i) => leavesUnder(i, isLeaf))) leaf.detach();
		snapshot.items = null;
		snapshot.scrolls = [];
		snapshot.editor = null;
	}

	// ---- persistence -----------------------------------------------------------------------

	/** What to save for the group in `win`: its number and the windows combined into it. */
	export(win: Window): { number: number; hidden: SavedHidden[]; shownIndex: number } | null {
		const members = this.groups.get(win);
		const index = members ? shownIndex(members) : -1;
		if (!members || index < 0) return null;
		const hidden: SavedHidden[] = [];
		for (const x of members) {
			const s = x.snapshot;
			if (!s) continue;
			const layout = s.items ? this.serialize(s.items) : s.layout;
			if (layout.length) hidden.push({ number: x.number, layout, scope: s.scope, collapsed: s.collapsed });
		}
		return { number: members[index].number, hidden, shownIndex: index };
	}

	/** Restore a group saved by export(), for a window Obsidian brought back after a restart. */
	restore(win: Window, number: number | undefined, hidden: SavedHidden[] = [], shown = 0): void {
		const current = this.groups.get(win)?.[0];
		const members: GroupMember[] = hidden.map((h) => ({
			number: h.number,
			snapshot: { items: null, layout: h.layout, scope: h.scope, collapsed: h.collapsed, scrolls: [], editor: null },
		}));
		members.splice(Math.min(shown, members.length), 0, { number: number ?? current?.number ?? 0, snapshot: null });
		this.groups.set(win, members);
		const others = [...this.groups.entries()].filter(([w]) => w !== win).map(([, g]) => g);
		const moved = resolveNumbers([members, ...others], members);
		this.changed(win);
		for (const [w, g] of this.groups) if (w !== win && g.some((x) => moved.includes(x))) this.changed(w);
		// Their explorers loaded the open folders of the number they had until now.
		for (const w of this.groups.keys()) {
			const m = this.manager.windows.of(w);
			if (m) this.ownFolds(m);
		}
	}
}

/** Scroll positions inside `items`, to put back after they were off screen. */
function captureScrolls(items: WorkspaceItem[]): Snapshot["scrolls"] {
	const out: Snapshot["scrolls"] = [];
	for (const item of items) {
		const root = getItemEl(item);
		if (!root) continue;
		for (const el of [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))]) {
			if (el.scrollTop || el.scrollLeft) out.push({ el, top: el.scrollTop, left: el.scrollLeft });
		}
	}
	return out;
}

/** Save notes with unsaved edits now, before their tabs go off screen. */
function flushSaves(leaves: WorkspaceLeaf[]): void {
	for (const leaf of leaves) if (leaf.view instanceof TextFileView) void leaf.view.save();
}

/** Commands for combined windows, acting on the window they are run in. */
export function addGroupCommands(plugin: Plugin, groups: WindowGroups): void {
	const combined = () => (groups.membersOf(activeWindow).length > 1 ? activeWindow : null);
	plugin.addCommand({
		id: "show-next-combined-window",
		name: "Show the next window combined in this window",
		checkCallback: (checking) => {
			const win = combined();
			if (!win) return false;
			if (!checking) void groups.switchNext(win);
			return true;
		},
	});
	plugin.addCommand({
		id: "separate-window",
		name: "Move the window on screen to its own window",
		checkCallback: (checking) => {
			const win = combined();
			const number = win ? groups.numberOf(win) : null;
			if (!win || number === null) return false;
			if (!checking) void groups.separate(win, number);
			return true;
		},
	});
}
