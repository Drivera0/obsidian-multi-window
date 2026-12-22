import {
	App,
	ViewState,
	WorkspaceItem,
	WorkspaceLeaf,
	WorkspaceParent,
	WorkspaceSidedock,
} from "obsidian";
import { reapplyIconize } from "./internals/plugins";
import { createTabNextTo, getChildren, getCurrentTabIndex, getItemEl, getSidedockWidth, selectTab, setItemSize } from "./internals/workspace";
import { SIDEBAR_TOGGLE_EVENT } from "./events";
import { columnWidths, toPercents } from "./layout";
import type { Side } from "./savedData";
import { isWithin, ManagedWindow, WindowRegistry } from "./windowRegistry";
import { VIEW_TYPE_FILE_TREE } from "./windows";

export type { Side } from "./savedData";
export type { ManagedWindow } from "./windowRegistry";

interface GroupSpec {
	states: ViewState[];
	active: number;
}

const COLLAPSED_CLASS = "mw-collapsed";
/** On the column just before a collapsed one, to hide its resize handle. */
const BEFORE_COLLAPSED_CLASS = "mw-before-collapsed";
/** On a column while it slides open or shut; keeps it visible until the end. */
const ANIMATING_CLASS = "mw-animating";
/** The same timing Obsidian uses for the main window's sidebars. */
const SLIDE = { ms: 140, easing: "var(--anim-motion-swing)" };
/** A sidebar narrower than this when shown again has lost its width. */
const MIN_SIDEBAR_PX = 60;

/** Share of the window width for each part when a window opens. */
const SIZE = { side: 18, editor: 64 };

export class WindowManager {
	/** Which windows are ours and what is in them. */
	readonly windows: WindowRegistry;
	/** Width of each sidebar column just before it was collapsed. */
	private lastWidth = new WeakMap<WorkspaceItem, number>();
	/** Pixel width each sidebar column should keep when the window is resized. */
	private sidebarPx = new WeakMap<WorkspaceItem, number>();
	/** Last measured width of each window's layout, to tell window resizes from divider drags. */
	private winWidth = new WeakMap<Window, number>();
	/** The sidebar slide running in each window; `finish` jumps to its end. */
	private slides = new WeakMap<Window, { finish: () => void }>();
	/** Pending scheduleDecorationRefresh timers, cleared on unload. */
	private decorationTimers = new Set<number>();

	constructor(private app: App) {
		this.windows = new WindowRegistry(app);
	}

	// ---- which windows are ours (see WindowRegistry) ------------------------------

	rememberEditorLeaf(leaf: WorkspaceLeaf | null): void {
		this.windows.rememberEditorLeaf(leaf);
	}

	leavesIn(item: WorkspaceItem): WorkspaceLeaf[] {
		return this.windows.leavesIn(item);
	}

	getManagedWindows(): ManagedWindow[] {
		return this.windows.all();
	}

	managedFor(leafOrWin: WorkspaceLeaf | Window): ManagedWindow | null {
		return this.windows.of(leafOrWin);
	}

	isInSidebar(leaf: WorkspaceLeaf, m = this.managedFor(leaf)): boolean {
		return this.windows.isInSidebar(leaf, m);
	}

	currentEditorLeaf(m: ManagedWindow): WorkspaceLeaf | null {
		return this.windows.currentEditorLeaf(m);
	}

	mainEditorLeaf(): WorkspaceLeaf {
		return this.windows.mainEditorLeaf();
	}

	sidebarLeaves(m: ManagedWindow): WorkspaceLeaf[] {
		return this.windows.sidebarLeaves(m);
	}

	explorerLeaves(m: ManagedWindow): WorkspaceLeaf[] {
		return this.windows.explorerLeaves(m);
	}

	// ---- editor leaves ----------------------------------------------------------

	/**
	 * The leaf a sidebar in `m` should open files into: the current editor
	 * leaf (see currentEditorLeaf), else a new one placed right after the left column.
	 */
	getEditorLeaf(m: ManagedWindow): WorkspaceLeaf {
		const current = this.currentEditorLeaf(m);
		if (current) return current;
		const children = getChildren(m.container);
		const index = m.left ? children.indexOf(m.left) + 1 : 0;
		const leaf = this.app.workspace.createLeafInParent(m.container, Math.max(index, 0));
		setItemSize(this.columnOf(leaf), SIZE.editor);
		return leaf;
	}

	/**
	 * A new blank tab in the window's sidebar on `side`, shown if the sidebar
	 * was collapsed, or a new column at the window's edge if it has none: what
	 * `workspace.getRightLeaf(false)` gives for the main window.
	 */
	newSidebarLeaf(m: ManagedWindow, side: Side): WorkspaceLeaf {
		const col = side === "left" ? m.left : m.right;
		const last = col ? this.leavesIn(col).pop() : undefined;
		if (col && last) {
			const leaf = createTabNextTo(this.app.workspace, last);
			if (this.isCollapsed(m, side)) this.setCollapsed(m, side, false);
			return leaf;
		}
		const leaf = this.app.workspace.createLeafInParent(m.container, side === "left" ? 0 : getChildren(m.container).length);
		setItemSize(this.columnOf(leaf), SIZE.side);
		return leaf;
	}

	/** Expand the collapsed sidebar a leaf is in, so revealing it shows it. */
	showSidebarOf(leaf: WorkspaceLeaf): void {
		const m = this.managedFor(leaf);
		if (!m) return;
		for (const side of ["left", "right"] as const) {
			const col = side === "left" ? m.left : m.right;
			if (col && isWithin(leaf, col) && this.isCollapsed(m, side)) this.setCollapsed(m, side, false);
		}
	}

	// ---- building a window --------------------------------------------------------

	/** Tab groups of the main window's sidebar on `side`, as view states. */
	private mirrorSpec(side: Side): GroupSpec[] {
		const { workspace } = this.app;
		const dock = side === "left" ? workspace.leftSplit : workspace.rightSplit;
		const groups = new Map<WorkspaceParent, GroupSpec>();
		if (dock instanceof WorkspaceSidedock) {
			workspace.iterateAllLeaves((leaf) => {
				if (leaf.getRoot() !== dock) return;
				const vs = leaf.getViewState();
				if (!vs.type || vs.type === "empty") return;
				let g = groups.get(leaf.parent);
				if (!g) groups.set(leaf.parent, (g = { states: [], active: getCurrentTabIndex(leaf.parent) }));
				g.states.push({ type: vs.type, state: vs.state });
			});
		}
		const specs = [...groups.values()];
		if (side === "left" && !specs.some((g) => g.states.some((s) => s.type === "file-explorer"))) {
			if (specs.length) specs[0].states.unshift({ type: "file-explorer" });
			else specs.push({ states: [{ type: "file-explorer" }], active: 0 });
		}
		if (side === "right" && !specs.length) {
			specs.push({ states: [{ type: "backlink" }, { type: "outline" }], active: 0 });
		}
		return specs;
	}

	/** Set a view on a fresh leaf. Swaps a missing file explorer for our own tree. */
	private async applyState(leaf: WorkspaceLeaf, vs: ViewState): Promise<void> {
		try {
			await leaf.setViewState({ ...vs, active: false });
		} catch (err) {
			console.warn(`[multi-window] could not open view "${vs.type}"`, err);
		}
		if (vs.type === "file-explorer" && leaf.view?.getViewType() !== "file-explorer") {
			// Core file explorer is disabled: use the plugin's lightweight tree.
			await leaf.setViewState({ type: VIEW_TYPE_FILE_TREE, active: false });
		}
	}

	/** Build a sidebar column next to `editor`. Returns the column item. */
	private async buildColumn(side: Side, editor: WorkspaceLeaf): Promise<WorkspaceItem | null> {
		const { workspace } = this.app;
		let anchor: WorkspaceLeaf | null = null; // first leaf of the column
		let prev: WorkspaceLeaf | null = null; // first leaf of the previous group
		for (const group of this.mirrorSpec(side)) {
			const first: WorkspaceLeaf = prev
				? workspace.createLeafBySplit(prev, "horizontal", false)
				: workspace.createLeafBySplit(editor, "vertical", side === "left");
			prev = first;
			await this.applyState(first, group.states[0]);
			const leaves = [first];
			for (const vs of group.states.slice(1)) {
				const leaf = createTabNextTo(workspace, leaves[leaves.length - 1]);
				await this.applyState(leaf, vs);
				leaves.push(leaf);
			}
			selectTab(leaves[group.active] ?? first);
			anchor ??= first;
		}
		return anchor ? this.columnOf(anchor) : null;
	}

	/** The top-level child of the window that contains `leaf`. */
	private columnOf(leaf: WorkspaceLeaf): WorkspaceItem {
		const container = leaf.getContainer() as unknown as WorkspaceItem;
		let item: WorkspaceItem = leaf.parent;
		while (item.parent && item.parent !== container) {
			item = item.parent;
		}
		return item;
	}

	/**
	 * Open a pop-out window laid out like the main window: left sidebar column
	 * (file explorer + the main window's left sidebar tabs), editor, right
	 * sidebar column (the main window's right sidebar tabs).
	 */
	async openWindow(): Promise<ManagedWindow | null> {
		const { workspace } = this.app;
		const editor = workspace.openPopoutLeaf({ size: { width: 1400, height: 900 } });
		await editor.setViewState({ type: "empty" });

		const left = await this.buildColumn("left", editor);
		const right = await this.buildColumn("right", editor);

		const m = this.managedFor(editor);
		const rightCollapsed = workspace.rightSplit instanceof WorkspaceSidedock && workspace.rightSplit.collapsed;
		this.matchSidebarWidths(m, left, right, editor);
		if (m && right && rightCollapsed) this.setCollapsed(m, "right", true, false);
		workspace.setActiveLeaf(editor, { focus: true });
		this.scheduleDecorationRefresh();
		return m;
	}

	/**
	 * Give the new window's sidebars the same pixel width as the main
	 * window's; the editor gets the rest.
	 */
	private matchSidebarWidths(m: ManagedWindow | null, left: WorkspaceItem | null, right: WorkspaceItem | null, editor: WorkspaceLeaf): void {
		const { workspace } = this.app;
		const leftPx = getSidedockWidth(workspace.leftSplit);
		const rightPx = getSidedockWidth(workspace.rightSplit);
		if (!m || !leftPx || !rightPx) {
			// Could not measure: fall back to fixed shares.
			if (left) setItemSize(left, SIZE.side);
			if (right) setItemSize(right, SIZE.side);
			setItemSize(this.columnOf(editor), SIZE.editor);
			return;
		}
		if (left) this.sidebarPx.set(left, leftPx);
		if (right) this.sidebarPx.set(right, rightPx);
		this.applyWidths(m, this.layoutWidth(m));
	}

	// ---- fixed-width sidebars -------------------------------------------------------

	/** Width of a window's layout area (the window minus our ribbon). */
	private layoutWidth(m: ManagedWindow): number {
		return getItemEl(m.container)?.offsetWidth || Math.max(m.win.innerWidth - 44, 0);
	}

	/**
	 * The main window's sidebars keep their pixel width when the window is
	 * resized; only the editor grows or shrinks. Do the same in our windows:
	 * remember each sidebar's width (updated when the user drags a divider),
	 * and when the window itself changes size, give the change to the editor.
	 * Call on every layout change and window resize.
	 */
	syncWidths(): void {
		for (const m of this.getManagedWindows()) {
			this.markBeforeCollapsed(m);
			// A sliding column has an in-between width; the slide applies widths when it ends.
			if (this.slides.has(m.win)) continue;
			const width = getItemEl(m.container)?.offsetWidth ?? 0;
			if (!width) continue;
			if (this.winWidth.get(m.win) === width) this.recordWidths(m);
			else this.applyWidths(m, width);
			this.winWidth.set(m.win, width);
		}
	}

	private sidebarsOf(m: ManagedWindow): WorkspaceItem[] {
		return [m.left, m.right].filter((c): c is WorkspaceItem => !!c);
	}

	private recordWidths(m: ManagedWindow): void {
		for (const col of this.sidebarsOf(m)) {
			const w = getItemEl(col)?.offsetWidth ?? 0;
			if (w >= MIN_SIDEBAR_PX) this.sidebarPx.set(col, w);
		}
	}

	/** Sidebars get their remembered pixel width; other columns share the rest as they do now. */
	private applyWidths(m: ManagedWindow, total: number): void {
		if (!total) return;
		const sidebars = this.sidebarsOf(m);
		const children = getChildren(m.container);
		const columns = children.map((c) => {
			const el = getItemEl(c);
			const sidebar = sidebars.includes(c);
			return {
				sidebar,
				shown: !el?.hasClass(COLLAPSED_CLASS),
				width: (sidebar ? this.sidebarPx.get(c) : undefined) ?? el?.offsetWidth ?? 0,
			};
		});
		const percents = toPercents(columnWidths(columns, total, MIN_SIDEBAR_PX));
		children.forEach((c, i) => {
			const percent = percents[i];
			if (percent !== null) setItemSize(c, percent);
		});
	}

	/** Phase 1 windows used the plugin's own tree; switch them to the core explorer. */
	async upgradeLegacyTrees(): Promise<void> {
		for (const m of this.getManagedWindows()) {
			if (!m.left) continue;
			for (const leaf of this.leavesIn(m.left)) {
				if (leaf.view.getViewType() !== VIEW_TYPE_FILE_TREE) continue;
				await this.applyState(leaf, { type: "file-explorer" });
			}
		}
	}

	// ---- other plugins' decorations ---------------------------------------------------

	/**
	 * Ask plugins that decorate the file explorer (Iconize) to redo our
	 * windows' explorers once they have settled. Runs twice: soon, and again
	 * after slower vaults finish building the tree.
	 */
	scheduleDecorationRefresh(): void {
		for (const delay of [300, 1500]) {
			const timer = window.setTimeout(() => {
				this.decorationTimers.delete(timer);
				this.refreshDecorations();
			}, delay);
			this.decorationTimers.add(timer);
		}
	}

	private refreshDecorations(): void {
		const explorers = this.getManagedWindows()
			.flatMap((m) => this.explorerLeaves(m))
			.filter((l) => l.view?.getViewType() === "file-explorer");
		if (explorers.length) reapplyIconize(this.app, explorers);
	}

	// ---- collapse / expand ----------------------------------------------------------

	isCollapsed(m: ManagedWindow, side: Side): boolean {
		const col = side === "left" ? m.left : m.right;
		return !col || !!getItemEl(col)?.hasClass(COLLAPSED_CLASS);
	}

	/**
	 * Collapse or expand a sidebar column. It slides like the main window's
	 * sidebars unless `animate` is false (restoring windows on startup).
	 * The collapsed state changes at once; only the picture catches up.
	 */
	setCollapsed(m: ManagedWindow, side: Side, collapsed: boolean, animate = true): void {
		const col = side === "left" ? m.left : m.right;
		const el = getItemEl(col);
		if (!col || !el) return;
		this.slides.get(m.win)?.finish();
		// Widths before anything changes, for the slide.
		const before = new Map(this.sidebarsOf(m).map((c) => [c, getItemEl(c)?.offsetWidth ?? 0]));
		const from = before.get(col) ?? 0;
		if (collapsed && from >= MIN_SIDEBAR_PX) this.lastWidth.set(col, from);
		el.toggleClass(COLLAPSED_CLASS, collapsed);
		this.markBeforeCollapsed(m);
		const to = collapsed ? 0 : this.expandedWidth(col, el, side);
		if (!collapsed) this.sidebarPx.set(col, to);

		if (animate && from !== to && el.isConnected) {
			this.slide(m, col, before, from, to);
		} else {
			this.applyWidths(m, this.layoutWidth(m));
			for (const leaf of this.leavesIn(m.container)) leaf.view?.onResize();
		}
		this.app.workspace.trigger(SIDEBAR_TOGGLE_EVENT, m.win);
	}

	/** Show a column again that we hid, in a window we no longer manage (its explorer was closed). */
	uncollapseColumn(el: HTMLElement): void {
		el.removeClass(COLLAPSED_CLASS);
		(el.previousElementSibling as HTMLElement | null)?.removeClass(BEFORE_COLLAPSED_CLASS);
	}

	/** Jump a sidebar slide running in `win` to its end (before rebuilding the window). */
	finishSlide(win: Window): void {
		this.slides.get(win)?.finish();
	}

	/**
	 * How wide a column being shown again should be: the width it had before
	 * it was collapsed. Not its width as laid out now: while hidden it keeps
	 * a share of the window that no longer matches (it reopened narrower each
	 * time), or 0 px if a divider was dragged meanwhile. With nothing
	 * remembered (restored collapsed), its width now if usable, else the main
	 * window's sidebar width.
	 */
	private expandedWidth(col: WorkspaceItem, el: HTMLElement, side: Side): number {
		const remembered = this.lastWidth.get(col) ?? this.sidebarPx.get(col);
		if (remembered !== undefined) return remembered;
		const now = el.offsetWidth;
		if (now >= MIN_SIDEBAR_PX) return now;
		const { workspace } = this.app;
		return getSidedockWidth(side === "left" ? workspace.leftSplit : workspace.rightSplit) ?? 300;
	}

	/**
	 * Hide the divider before each collapsed column (it would be a handle
	 * for nothing), and only there: columns added or moved since it was
	 * collapsed must not keep a hidden divider.
	 */
	private markBeforeCollapsed(m: ManagedWindow): void {
		const els = getChildren(m.container).map((c) => getItemEl(c));
		els.forEach((el, i) => el?.toggleClass(BEFORE_COLLAPSED_CLASS, !!els[i + 1]?.hasClass(COLLAPSED_CLASS)));
	}

	/**
	 * Slide `col` from `from` to `to` px, the way Obsidian slides its own
	 * sidebars: the column's width changes while its content keeps its full
	 * width and is clipped, and the other sidebars hold still. The editor
	 * takes up the difference. At the end the columns get their usual sizes.
	 */
	private slide(m: ManagedWindow, col: WorkspaceItem, before: Map<WorkspaceItem, number>, from: number, to: number): void {
		const el = getItemEl(col);
		if (!el) return;
		const full = Math.max(from, to);
		// Obsidian sizes columns with flex-grow alone, and the `flex` shorthand
		// reads "" then: keep each part, or putting it back wipes the size.
		const pinned: { el: HTMLElement; grow: string; shrink: string; basis: string }[] = [];
		const pin = (target: HTMLElement, px: number) => {
			const { flexGrow: grow, flexShrink: shrink, flexBasis: basis } = target.style;
			pinned.push({ el: target, grow, shrink, basis });
			target.style.flex = `0 0 ${px}px`;
		};
		for (const [c, px] of before) {
			const cEl = getItemEl(c);
			if (cEl && c !== col && !cEl.hasClass(COLLAPSED_CLASS)) pin(cEl, px);
		}
		pin(el, from);
		const content = Array.from(el.querySelectorAll<HTMLElement>(":scope > :not(.workspace-leaf-resize-handle)"));
		for (const child of content) child.style.minWidth = `${full}px`;
		el.addClass(ANIMATING_CLASS);

		let done = false;
		let timer = 0;
		const finish = () => {
			if (done) return;
			done = true;
			m.win.clearTimeout(timer);
			el.removeEventListener("transitionend", onEnd);
			this.slides.delete(m.win);
			el.removeClass(ANIMATING_CLASS);
			el.style.removeProperty("transition");
			for (const child of content) child.style.removeProperty("min-width");
			// Pinned flex was inline-only; put back what was there (Obsidian's size).
			for (const p of pinned) {
				p.el.style.removeProperty("flex");
				p.el.setCssStyles({ flexGrow: p.grow, flexShrink: p.shrink, flexBasis: p.basis });
			}
			this.applyWidths(m, this.layoutWidth(m));
			for (const leaf of this.leavesIn(m.container)) leaf.view?.onResize();
		};
		const onEnd = (evt: TransitionEvent) => {
			if (evt.target === el) finish();
		};
		this.slides.set(m.win, { finish });

		void el.offsetWidth; // lay out the starting width before the transition starts
		el.style.transition = `flex-basis ${SLIDE.ms}ms ${SLIDE.easing}`;
		el.style.flexBasis = `${to}px`;
		el.addEventListener("transitionend", onEnd);
		timer = m.win.setTimeout(finish, SLIDE.ms + 50);
	}

	async toggle(m: ManagedWindow, side: Side): Promise<void> {
		const col = side === "left" ? m.left : m.right;
		if (col) {
			this.setCollapsed(m, side, !this.isCollapsed(m, side));
			return;
		}
		// No column on this side yet (e.g. a phase 1 window, or every tab of
		// it was closed): build one at the window's edge, not next to whichever
		// editor has focus (between two editors, or inside a split). A blank tab
		// at the edge marks the spot and goes once the column is beside it.
		const edge = this.app.workspace.createLeafInParent(m.container, side === "left" ? 0 : getChildren(m.container).length);
		let built: WorkspaceItem | null = null;
		try {
			built = await this.buildColumn(side, edge);
		} finally {
			edge.detach();
		}
		if (built) setItemSize(built, SIZE.side);
		this.app.workspace.trigger(SIDEBAR_TOGGLE_EVENT, m.win);
	}

	/** Undo what the manager changed in open windows and stop its timers (on unload). */
	unload(): void {
		for (const timer of this.decorationTimers) window.clearTimeout(timer);
		this.decorationTimers.clear();
		this.expandAll();
	}

	/** Show every collapsed column again. */
	private expandAll(): void {
		for (const m of this.getManagedWindows()) {
			this.slides.get(m.win)?.finish();
			for (const col of [m.left, m.right]) {
				const el = getItemEl(col);
				el?.removeClass(COLLAPSED_CLASS);
			}
			this.markBeforeCollapsed(m);
		}
	}
}
