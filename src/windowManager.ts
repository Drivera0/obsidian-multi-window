import {
	App,
	ViewState,
	WorkspaceContainer,
	WorkspaceItem,
	WorkspaceLeaf,
	WorkspaceParent,
	WorkspaceSidedock,
} from "obsidian";
import {
	createTabNextTo,
	getChildren,
	getCurrentTabIndex,
	getItemEl,
	getSidedockWidth,
	reapplyIconize,
	selectTab,
	setItemSize,
} from "./internals";
import { SIDEBAR_TOGGLE_EVENT } from "./events";
import { isEditorLeaf, isLeafAttached, leafWindow, VIEW_TYPE_FILE_TREE } from "./windows";

export type Side = "left" | "right";

/** A pop-out window this plugin manages: it has a sidebar column with a file explorer. */
export interface ManagedWindow {
	container: WorkspaceContainer;
	win: Window;
	left: WorkspaceItem | null;
	right: WorkspaceItem | null;
}

interface GroupSpec {
	states: ViewState[];
	active: number;
}

const EXPLORER_TYPES = new Set(["file-explorer", VIEW_TYPE_FILE_TREE]);
const COLLAPSED_CLASS = "mw-collapsed";
/** On the column just before a collapsed one, to hide its resize handle. */
const BEFORE_COLLAPSED_CLASS = "mw-before-collapsed";
/** A sidebar narrower than this when shown again has lost its width. */
const MIN_SIDEBAR_PX = 60;

/** Share of the window width for each part when a window opens. */
const SIZE = { side: 18, editor: 64 };

/** Is `item` the same as, or nested inside, `ancestor`? Public `parent` links only. */
function isWithin(item: WorkspaceItem | null, ancestor: WorkspaceItem): boolean {
	for (let p: WorkspaceItem | null = item; p; p = p.parent ?? null) {
		if (p === ancestor) return true;
	}
	return false;
}

export class WindowManager {
	/** Last editor leaf the user focused in each window. */
	private lastEditorLeaf = new WeakMap<Window, WorkspaceLeaf>();
	/** Width of each sidebar column just before it was collapsed. */
	private lastWidth = new WeakMap<WorkspaceItem, number>();
	/** Pixel width each sidebar column should keep when the window is resized. */
	private sidebarPx = new WeakMap<WorkspaceItem, number>();
	/** Last measured width of each window's layout, to tell window resizes from divider drags. */
	private winWidth = new WeakMap<Window, number>();

	constructor(private app: App) {}

	rememberEditorLeaf(leaf: WorkspaceLeaf | null): void {
		if (leaf && isEditorLeaf(leaf) && !this.isInSidebar(leaf)) {
			this.lastEditorLeaf.set(leafWindow(leaf), leaf);
		}
	}

	// ---- discovery ------------------------------------------------------------

	leavesIn(item: WorkspaceItem): WorkspaceLeaf[] {
		const out: WorkspaceLeaf[] = [];
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (isWithin(leaf, item)) out.push(leaf);
		});
		return out;
	}

	/** Is this column made only of sidebar-style views (no note editors)? */
	private isSidebarColumn(item: WorkspaceItem | undefined): boolean {
		if (!item) return false;
		const leaves = this.leavesIn(item);
		return leaves.length > 0 && leaves.every((l) => l.view?.navigation === false);
	}

	private describe(container: WorkspaceContainer): ManagedWindow | null {
		const children = getChildren(container);
		const first = children[0];
		if (!this.isSidebarColumn(first)) return null;
		if (!this.leavesIn(first).some((l) => EXPLORER_TYPES.has(l.view.getViewType()))) return null;
		const last = children.length > 1 ? children[children.length - 1] : undefined;
		return {
			container,
			win: container.win,
			left: first,
			right: last && last !== first && this.isSidebarColumn(last) ? last : null,
		};
	}

	/** All pop-out windows that have our layout. */
	getManagedWindows(): ManagedWindow[] {
		const seen = new Set<WorkspaceContainer>();
		const out: ManagedWindow[] = [];
		this.app.workspace.iterateAllLeaves((leaf) => {
			const container = leaf.getContainer();
			if (!container || seen.has(container) || container.win === window) return;
			seen.add(container);
			const m = this.describe(container);
			if (m) out.push(m);
		});
		return out;
	}

	managedFor(leafOrWin: WorkspaceLeaf | Window): ManagedWindow | null {
		const win = leafOrWin instanceof WorkspaceLeaf ? leafWindow(leafOrWin) : leafOrWin;
		return this.getManagedWindows().find((m) => m.win === win) ?? null;
	}

	isInSidebar(leaf: WorkspaceLeaf, m = this.managedFor(leaf)): boolean {
		if (!m) return false;
		return (!!m.left && isWithin(leaf, m.left)) || (!!m.right && isWithin(leaf, m.right));
	}

	// ---- editor leaves ----------------------------------------------------------

	/**
	 * The leaf a sidebar in `m` should open files into: the last focused editor
	 * leaf in that window, else any editor leaf there, else a new one placed
	 * right after the left column. Never a leaf in another window.
	 */
	/** The editor leaf the user last used in `m`, or any editor leaf there. Never creates one. */
	currentEditorLeaf(m: ManagedWindow): WorkspaceLeaf | null {
		const remembered = this.lastEditorLeaf.get(m.win);
		if (remembered && isLeafAttached(this.app, remembered) && leafWindow(remembered) === m.win && !this.isInSidebar(remembered, m)) {
			return remembered;
		}
		return this.leavesIn(m.container).find((l) => isEditorLeaf(l) && !this.isInSidebar(l, m)) ?? null;
	}

	/** Leaves in a window's left and right sidebar columns. */
	sidebarLeaves(m: ManagedWindow): WorkspaceLeaf[] {
		return [m.left, m.right].flatMap((col) => (col ? this.leavesIn(col) : []));
	}

	getEditorLeaf(m: ManagedWindow): WorkspaceLeaf {
		const remembered = this.lastEditorLeaf.get(m.win);
		if (
			remembered &&
			isLeafAttached(this.app, remembered) &&
			leafWindow(remembered) === m.win &&
			isEditorLeaf(remembered) &&
			!this.isInSidebar(remembered, m)
		) {
			return remembered;
		}
		const candidates = this.leavesIn(m.container).filter((l) => isEditorLeaf(l) && !this.isInSidebar(l, m));
		if (candidates.length) return candidates[0];

		const children = getChildren(m.container);
		const index = m.left ? children.indexOf(m.left) + 1 : 0;
		const leaf = this.app.workspace.createLeafInParent(m.container, Math.max(index, 0));
		setItemSize(this.columnOf(leaf), SIZE.editor);
		return leaf;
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
		if (m && right && rightCollapsed) this.setCollapsed(m, "right", true);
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
		const shown = (c: WorkspaceItem) => !getItemEl(c)?.hasClass(COLLAPSED_CLASS);
		const sidebarWidth = (c: WorkspaceItem) => this.sidebarPx.get(c) ?? getItemEl(c)?.offsetWidth ?? 0;
		const fixed = sidebars.filter(shown).reduce((sum, c) => sum + sidebarWidth(c), 0);
		const others = children.filter((c) => !sidebars.includes(c));
		const now = others.map((c) => (shown(c) ? getItemEl(c)?.offsetWidth ?? 0 : 0));
		const nowSum = now.reduce((a, b) => a + b, 0);
		const room = Math.max(total - fixed, MIN_SIDEBAR_PX);
		const widths = children.map((c) => {
			if (sidebars.includes(c)) return sidebarWidth(c);
			const i = others.indexOf(c);
			return nowSum > 0 ? (now[i] / nowSum) * room : room / others.length;
		});
		this.setPixelWidths(children, widths);
	}

	/**
	 * Obsidian stores each column's size as a percentage (0-100, exclusive)
	 * and drops anything else, so turn pixel widths into percentages.
	 */
	private setPixelWidths(children: WorkspaceItem[], widths: number[]): void {
		const sum = widths.reduce((a, b) => a + Math.max(b, 0), 0);
		if (!sum) return;
		children.forEach((c, i) => {
			if (widths[i] > 0) setItemSize(c, Math.min(Math.max((100 * widths[i]) / sum, 0.5), 99.5));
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
		for (const delay of [300, 1500]) window.setTimeout(() => this.refreshDecorations(), delay);
	}

	private refreshDecorations(): void {
		const explorers = this.getManagedWindows()
			.flatMap((m) => this.explorerLeaves(m))
			.filter((l) => l.view?.getViewType() === "file-explorer");
		if (explorers.length) reapplyIconize(this.app, explorers);
	}

	/** File explorer leaves (core or fallback) in a window's left sidebar. */
	explorerLeaves(m: ManagedWindow): WorkspaceLeaf[] {
		return m.left ? this.leavesIn(m.left).filter((l) => EXPLORER_TYPES.has(l.view?.getViewType())) : [];
	}

	// ---- collapse / expand ----------------------------------------------------------

	isCollapsed(m: ManagedWindow, side: Side): boolean {
		const col = side === "left" ? m.left : m.right;
		return !col || !!getItemEl(col)?.hasClass(COLLAPSED_CLASS);
	}

	setCollapsed(m: ManagedWindow, side: Side, collapsed: boolean): void {
		const col = side === "left" ? m.left : m.right;
		const el = getItemEl(col);
		if (!col || !el) return;
		if (collapsed && el.offsetWidth >= MIN_SIDEBAR_PX) this.lastWidth.set(col, el.offsetWidth);
		el.toggleClass(COLLAPSED_CLASS, collapsed);
		el.previousElementSibling?.toggleClass(BEFORE_COLLAPSED_CLASS, collapsed);
		if (!collapsed) this.restoreWidth(m, col, side);
		for (const leaf of this.leavesIn(m.container)) leaf.view?.onResize();
		this.app.workspace.trigger(SIDEBAR_TOGGLE_EVENT, m.win);
	}

	/**
	 * While a column is hidden it measures 0 px, and dragging any divider in
	 * the window makes Obsidian save that 0 as its size. When it is shown
	 * again, give it back its old width (or the main window's sidebar width),
	 * taken from the widest other column.
	 */
	private restoreWidth(m: ManagedWindow, col: WorkspaceItem, side: Side): void {
		const colEl = getItemEl(col);
		if (!colEl || colEl.offsetWidth >= MIN_SIDEBAR_PX) return;
		const { workspace } = this.app;
		const want =
			this.lastWidth.get(col) ??
			this.sidebarPx.get(col) ??
			getSidedockWidth(side === "left" ? workspace.leftSplit : workspace.rightSplit) ??
			300;
		this.sidebarPx.set(col, want);
		this.applyWidths(m, this.layoutWidth(m));
	}

	async toggle(m: ManagedWindow, side: Side): Promise<void> {
		const col = side === "left" ? m.left : m.right;
		if (col) {
			this.setCollapsed(m, side, !this.isCollapsed(m, side));
			return;
		}
		// No column on this side yet (e.g. a phase 1 window): build one.
		const built = await this.buildColumn(side, this.getEditorLeaf(m));
		if (built) setItemSize(built, SIZE.side);
		this.app.workspace.trigger(SIDEBAR_TOGGLE_EVENT, m.win);
	}

	/** Show every collapsed column again (used on unload). */
	expandAll(): void {
		for (const m of this.getManagedWindows()) {
			for (const col of [m.left, m.right]) {
				const el = getItemEl(col);
				el?.removeClass(COLLAPSED_CLASS);
				el?.previousElementSibling?.removeClass(BEFORE_COLLAPSED_CLASS);
			}
		}
	}
}
