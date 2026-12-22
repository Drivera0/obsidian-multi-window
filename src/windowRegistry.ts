import { App, WorkspaceContainer, WorkspaceItem, WorkspaceLeaf } from "obsidian";
import { getChildren } from "./internals/workspace";
import { sidebarColumns } from "./layout";
import { isEditorLeaf, isLeafAttached, leafWindow, VIEW_TYPE_FILE_TREE } from "./windows";

/** A pop-out window this plugin manages: it has a sidebar column with a file explorer. */
export interface ManagedWindow {
	container: WorkspaceContainer;
	win: Window;
	left: WorkspaceItem | null;
	right: WorkspaceItem | null;
}

const EXPLORER_TYPES = new Set(["file-explorer", VIEW_TYPE_FILE_TREE]);

/** Is `item` the same as, or nested inside, `ancestor`? Public `parent` links only. */
export function isWithin(item: WorkspaceItem | null, ancestor: WorkspaceItem): boolean {
	for (let p: WorkspaceItem | null = item; p; p = p.parent ?? null) {
		if (p === ancestor) return true;
	}
	return false;
}

/**
 * Which windows are ours, and what is in them. It only reads the layout:
 * changing a window (its sidebars, their widths) is the WindowManager's job.
 *
 * Nothing is kept between calls. A window is ours by what its layout looks
 * like now (see `sidebarColumns`), which Obsidian restores after a restart
 * and the user can change at any time by closing or dragging tabs; and
 * Obsidian tells plugins about layout changes only after a delay, so a kept
 * list would be out of date right after a window is built or rearranged.
 */
export class WindowRegistry {
	/** Last editor leaf the user focused in each window. */
	private lastEditorLeaf = new WeakMap<Window, WorkspaceLeaf>();

	constructor(private app: App) {}

	// ---- which windows ----------------------------------------------------------

	/** All pop-out windows that have our layout. One pass over the leaves, however many windows. */
	all(): ManagedWindow[] {
		const out: ManagedWindow[] = [];
		for (const [container, leaves] of this.popouts()) {
			const m = this.describe(container, leaves);
			if (m) out.push(m);
		}
		return out;
	}

	/**
	 * The managed window a leaf is in, or of a browser window. Only describes
	 * that window, not every window (this runs on each file open from a sidebar).
	 */
	of(leafOrWin: WorkspaceLeaf | Window): ManagedWindow | null {
		if (leafOrWin instanceof WorkspaceLeaf) {
			const container = leafOrWin.getContainer();
			if (!container || container.win === window) return null;
			return this.describe(container, this.leavesIn(container));
		}
		if (leafOrWin === window) return null;
		for (const [container, leaves] of this.popouts()) {
			if (container.win === leafOrWin) return this.describe(container, leaves);
		}
		return null;
	}

	/** Each pop-out window's container with the leaves in it, in layout order. */
	private popouts(): Map<WorkspaceContainer, WorkspaceLeaf[]> {
		const byContainer = new Map<WorkspaceContainer, WorkspaceLeaf[]>();
		this.app.workspace.iterateAllLeaves((leaf) => {
			const container = leaf.getContainer();
			if (!container || container.win === window) return;
			const leaves = byContainer.get(container);
			if (leaves) leaves.push(leaf);
			else byContainer.set(container, [leaf]);
		});
		return byContainer;
	}

	/** `container` as one of our windows, or null if its layout is not ours. `leaves`: every leaf in it. */
	private describe(container: WorkspaceContainer, leaves: WorkspaceLeaf[]): ManagedWindow | null {
		const children = getChildren(container);
		const sides = sidebarColumns(
			children.map((child) => {
				const inside = leaves.filter((l) => isWithin(l, child));
				return {
					sidebarOnly: inside.length > 0 && inside.every((l) => l.view?.navigation === false),
					hasExplorer: inside.some((l) => EXPLORER_TYPES.has(l.view?.getViewType())),
				};
			}),
		);
		if (!sides) return null;
		return { container, win: container.win, left: children[sides.left], right: sides.right === null ? null : children[sides.right] };
	}

	// ---- what is in them ----------------------------------------------------------

	leavesIn(item: WorkspaceItem): WorkspaceLeaf[] {
		const out: WorkspaceLeaf[] = [];
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (isWithin(leaf, item)) out.push(leaf);
		});
		return out;
	}

	isInSidebar(leaf: WorkspaceLeaf, m = this.of(leaf)): boolean {
		if (!m) return false;
		return (!!m.left && isWithin(leaf, m.left)) || (!!m.right && isWithin(leaf, m.right));
	}

	/** Leaves in a window's left and right sidebar columns. */
	sidebarLeaves(m: ManagedWindow): WorkspaceLeaf[] {
		return [m.left, m.right].flatMap((col) => (col ? this.leavesIn(col) : []));
	}

	/** File explorer leaves (core or fallback) in a window's left sidebar. */
	explorerLeaves(m: ManagedWindow): WorkspaceLeaf[] {
		return m.left ? this.leavesIn(m.left).filter((l) => EXPLORER_TYPES.has(l.view?.getViewType())) : [];
	}

	// ---- editor leaves ----------------------------------------------------------

	rememberEditorLeaf(leaf: WorkspaceLeaf | null): void {
		if (leaf && isEditorLeaf(leaf) && !this.isInSidebar(leaf)) {
			this.lastEditorLeaf.set(leafWindow(leaf), leaf);
		}
	}

	/**
	 * The editor leaf the user last focused in `m`, or else any editor leaf
	 * there. Never a sidebar leaf or a leaf in another window; never creates one.
	 */
	currentEditorLeaf(m: ManagedWindow): WorkspaceLeaf | null {
		const remembered = this.lastEditorLeaf.get(m.win);
		if (
			remembered &&
			isLeafAttached(this.app, remembered) &&
			leafWindow(remembered) === m.win &&
			// The remembered tab may have switched to a non-note view (graph, canvas settings...).
			isEditorLeaf(remembered) &&
			!this.isInSidebar(remembered, m)
		) {
			return remembered;
		}
		return this.leavesIn(m.container).find((l) => isEditorLeaf(l) && !this.isInSidebar(l, m)) ?? null;
	}

	/** The main window's current note tab, like currentEditorLeaf; a new tab in its main area if there is none. */
	mainEditorLeaf(): WorkspaceLeaf {
		const { workspace } = this.app;
		const remembered = this.lastEditorLeaf.get(window);
		if (remembered && isLeafAttached(this.app, remembered) && isEditorLeaf(remembered) && remembered.getRoot() === workspace.rootSplit) {
			return remembered;
		}
		return workspace.getMostRecentLeaf(workspace.rootSplit) ?? workspace.createLeafInParent(workspace.rootSplit, 0);
	}
}
