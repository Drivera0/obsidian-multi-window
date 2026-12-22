// The layout tree, tabs, the ribbon, and hooks on workspace methods. See shared.ts.

import type { Workspace, WorkspaceItem, WorkspaceLeaf, WorkspaceParent } from "obsidian";
import { asElement, internal, warnOnce } from "./shared";

// ---- layout tree ------------------------------------------------------------

interface ItemInternals {
	children: unknown;
	containerEl: unknown;
	setDimension: (flexGrow: number) => void;
	/** Sidedock width in px. */
	size: unknown;
	/** Tab groups: index of the visible tab. */
	currentTab: unknown;
	selectTab: (leaf: WorkspaceLeaf) => void;
}

/** Children of a split / tab group (`WorkspaceParent.children`). */
export function getChildren(parent: WorkspaceParent | WorkspaceItem | null | undefined): WorkspaceItem[] {
	const children = internal<ItemInternals>(parent)?.children;
	if (Array.isArray(children)) return children as WorkspaceItem[];
	if (parent) warnOnce("WorkspaceParent.children");
	return [];
}

/**
 * A leaf's id (`WorkspaceLeaf.id`). Obsidian saves it in the layout and
 * restores it after a restart; `workspace.getLeafById(id)` is public API.
 */
export function getLeafId(leaf: WorkspaceLeaf): string | null {
	const id = internal<{ id: unknown }>(leaf)?.id;
	if (typeof id === "string" && id) return id;
	warnOnce("WorkspaceLeaf.id");
	return null;
}

/** DOM element of any workspace item (`WorkspaceItem.containerEl`). */
export function getItemEl(item: WorkspaceItem | null | undefined): HTMLElement | null {
	const el = asElement(internal<ItemInternals>(item)?.containerEl);
	if (!el && item) warnOnce("WorkspaceItem.containerEl");
	return el;
}

/**
 * Set the relative size (flex-grow) of a split child. Obsidian uses
 * `WorkspaceItem.setDimension(n)`, which is also saved in the layout.
 * Fallback: set flex-grow on the element (visual only, not saved).
 */
export function setItemSize(item: WorkspaceItem, flexGrow: number): boolean {
	try {
		const it = internal<ItemInternals>(item);
		if (typeof it?.setDimension === "function") {
			it.setDimension(flexGrow);
			return true;
		}
		warnOnce("WorkspaceItem.setDimension");
		const el = getItemEl(item);
		if (el) el.style.flexGrow = String(flexGrow);
	} catch (err) {
		warnOnce("WorkspaceItem.setDimension", err);
	}
	return false;
}

/** Make `leaf` the visible tab of its tab group without focusing it. */
export function selectTab(leaf: WorkspaceLeaf): boolean {
	try {
		const tabs = internal<ItemInternals>(leaf.parent);
		if (typeof tabs?.selectTab === "function") {
			tabs.selectTab(leaf);
			return true;
		}
		warnOnce("WorkspaceTabs.selectTab");
	} catch (err) {
		warnOnce("WorkspaceTabs.selectTab", err);
	}
	return false;
}

/** Index of the visible tab in a tab group (`WorkspaceTabs.currentTab`). */
export function getCurrentTabIndex(tabs: WorkspaceParent): number {
	const i = internal<ItemInternals>(tabs)?.currentTab;
	return typeof i === "number" ? i : 0;
}

interface WorkspaceInternals {
	createLeafInTabGroup: (tabs: WorkspaceParent) => WorkspaceLeaf;
	leftRibbon: { items?: unknown; ribbonItemsEl?: unknown };
}

/**
 * Add a new leaf as a tab in the same tab group as `sibling`.
 * Uses `Workspace.createLeafInTabGroup(tabs)`; falls back to the public
 * `getLeaf("tab")` after activating the sibling (which targets its group).
 */
export function createTabNextTo(workspace: Workspace, sibling: WorkspaceLeaf): WorkspaceLeaf {
	try {
		const ws = internal<WorkspaceInternals>(workspace);
		if (typeof ws?.createLeafInTabGroup === "function") return ws.createLeafInTabGroup(sibling.parent);
		warnOnce("Workspace.createLeafInTabGroup");
	} catch (err) {
		warnOnce("Workspace.createLeafInTabGroup", err);
	}
	workspace.setActiveLeaf(sibling, { focus: false });
	return workspace.getLeaf("tab");
}

// ---- ribbon -----------------------------------------------------------------

export interface RibbonItem {
	id: string;
	icon: string;
	title: string;
	callback: (evt: MouseEvent) => unknown;
}

function isVisibleRibbonItem(x: unknown): x is RibbonItem {
	const i = internal<RibbonItem & { hidden: boolean; buttonEl: unknown }>(x);
	return !!i && !i.hidden && !!i.buttonEl && typeof i.callback === "function" && typeof i.icon === "string";
}

/** Visible items of the main window's left ribbon (`workspace.leftRibbon.items`). */
export function getRibbonItems(workspace: Workspace): RibbonItem[] | null {
	try {
		const items = internal<WorkspaceInternals>(workspace)?.leftRibbon?.items;
		if (!Array.isArray(items)) {
			warnOnce("Workspace.leftRibbon.items");
			return null;
		}
		return (items as unknown[]).filter(isVisibleRibbonItem);
	} catch (err) {
		warnOnce("Workspace.leftRibbon.items", err);
		return null;
	}
}

/** Element holding the main ribbon's buttons, to watch for changes. */
export function getRibbonItemsEl(workspace: Workspace): HTMLElement | null {
	return asElement(internal<WorkspaceInternals>(workspace)?.leftRibbon?.ribbonItemsEl);
}

// ---- sidebars -------------------------------------------------------------------

/** Width in CSS px of one of the main window's sidebars, collapsed or not. */
export function getSidedockWidth(dock: WorkspaceItem | null | undefined): number | null {
	try {
		const size = internal<ItemInternals>(dock)?.size;
		if (typeof size === "number" && size > 0) return size;
		const width = getItemEl(dock)?.offsetWidth;
		if (width) return width;
		warnOnce("WorkspaceSidedock.size");
	} catch (err) {
		warnOnce("WorkspaceSidedock.size", err);
	}
	return null;
}

// ---- method wrapping ----------------------------------------------------------

type WorkspaceMethod = (this: unknown, ...args: unknown[]) => unknown;

/**
 * Run `before(args)` every time `workspace[name](...)` is called. Returns an
 * uninstaller. The methods are public; replacing them on the instance is the
 * internal part. If another plugin wraps one later, we only unwrap our layer.
 */
export function beforeWorkspaceCall(workspace: Workspace, name: "getLeaf" | "splitActiveLeaf", before: (args: unknown[]) => void): () => void {
	const ws = workspace as unknown as Record<string, WorkspaceMethod>;
	const original = ws[name];
	if (typeof original !== "function") {
		warnOnce(`Workspace.${name}`);
		return () => undefined;
	}
	const wrapped: WorkspaceMethod = function (this: unknown, ...args: unknown[]) {
		try {
			before(args);
		} catch (err) {
			warnOnce(`${name} hook`, err);
		}
		return original.apply(this, args);
	};
	ws[name] = wrapped;
	return () => {
		if (ws[name] === wrapped) ws[name] = original;
	};
}

/** `beforeWorkspaceCall` for `workspace.getLeaf`. */
export function beforeGetLeaf(workspace: Workspace, before: (args: unknown[]) => void): () => void {
	return beforeWorkspaceCall(workspace, "getLeaf", before);
}

/**
 * Let `instead(args)` answer calls to `workspace[name](...)`: when it returns
 * a leaf, that is the result; when it returns null, Obsidian's method runs.
 * Returns an uninstaller.
 */
export function insteadOfWorkspaceCall(
	workspace: Workspace,
	name: "getMostRecentLeaf" | "splitActiveLeaf",
	instead: (args: unknown[]) => WorkspaceLeaf | null,
): () => void {
	const ws = workspace as unknown as Record<string, WorkspaceMethod>;
	const original = ws[name];
	if (typeof original !== "function") {
		warnOnce(`Workspace.${name}`);
		return () => undefined;
	}
	const wrapped: WorkspaceMethod = function (this: unknown, ...args: unknown[]) {
		try {
			const leaf = instead(args);
			if (leaf) return leaf;
		} catch (err) {
			warnOnce(`${name} hook`, err);
		}
		return original.apply(this, args);
	};
	ws[name] = wrapped;
	return () => {
		if (ws[name] === wrapped) ws[name] = original;
	};
}

// ---- saving and rebuilding part of a layout (window groups) -----------------

/**
 * A workspace item as Obsidian saves it in the layout (`WorkspaceItem.serialize()`):
 * plain JSON with the item's id, type, children, view states and `dimension`.
 */
export function serializeItem(item: WorkspaceItem): Record<string, unknown> | null {
	try {
		const fn = internal<{ serialize: () => unknown }>(item)?.serialize;
		if (typeof fn !== "function") {
			warnOnce("WorkspaceItem.serialize");
			return null;
		}
		const json: unknown = fn.call(item);
		return typeof json === "object" && json !== null ? (json as Record<string, unknown>) : null;
	} catch (err) {
		warnOnce("WorkspaceItem.serialize", err);
		return null;
	}
}

/**
 * Build a workspace item from saved JSON, the way Obsidian restores its
 * layout at startup (`Workspace.deserializeLayout(json, null)`). The item is
 * not attached anywhere yet; see insertChild. Tabs other than the visible one
 * stay unloaded (deferred) until they are shown, as after a restart.
 */
export async function deserializeItem(workspace: Workspace, json: unknown): Promise<WorkspaceItem | null> {
	try {
		const fn = internal<{ deserializeLayout: (json: unknown, parent: null) => Promise<unknown> }>(workspace)?.deserializeLayout;
		if (typeof fn !== "function") {
			warnOnce("Workspace.deserializeLayout");
			return null;
		}
		// Obsidian edits the JSON it is given (drops children it cannot restore): pass a copy.
		const item = await fn.call(workspace, structuredClone(json), null);
		return internal<ItemInternals>(item)?.containerEl ? (item as WorkspaceItem) : null;
	} catch (err) {
		warnOnce("Workspace.deserializeLayout", err);
		return null;
	}
}

/** Insert `child` into a split or window at `index` (`WorkspaceParent.insertChild`). */
export function insertChild(parent: WorkspaceParent | WorkspaceItem, index: number, child: WorkspaceItem): boolean {
	try {
		const fn = internal<{ insertChild: (index: number, child: WorkspaceItem) => void }>(parent)?.insertChild;
		if (typeof fn !== "function") {
			warnOnce("WorkspaceParent.insertChild");
			return false;
		}
		fn.call(parent, index, child);
		return true;
	} catch (err) {
		warnOnce("WorkspaceParent.insertChild", err);
		return false;
	}
}

/** Let a split re-share its space after children were added or removed. */
export function recomputeDimensions(parent: WorkspaceParent | WorkspaceItem): void {
	try {
		const fn = internal<{ recomputeChildrenDimensions: () => void }>(parent)?.recomputeChildrenDimensions;
		if (typeof fn === "function") fn.call(parent);
	} catch (err) {
		warnOnce("WorkspaceParent.recomputeChildrenDimensions", err);
	}
}

/**
 * Take `child` out of a split or window without closing it
 * (`WorkspaceSplit.removeChild`): its views stay loaded, off screen, and it
 * can be put back with insertChild. Leaves in it are no longer found by
 * `iterateAllLeaves`. Used to keep combined windows ready to show.
 */
export function removeChild(parent: WorkspaceParent | WorkspaceItem, child: WorkspaceItem): boolean {
	try {
		const fn = internal<{ removeChild: (child: WorkspaceItem) => void }>(parent)?.removeChild;
		if (typeof fn !== "function") {
			warnOnce("WorkspaceParent.removeChild");
			return false;
		}
		fn.call(parent, child);
		return true;
	} catch (err) {
		warnOnce("WorkspaceParent.removeChild", err);
		return false;
	}
}

/** Every leaf inside `item`, also when it is not in the workspace (see removeChild). */
export function leavesUnder(item: WorkspaceItem, isLeaf: (x: WorkspaceItem) => x is WorkspaceLeaf): WorkspaceLeaf[] {
	if (isLeaf(item)) return [item];
	const children = internal<ItemInternals>(item)?.children;
	if (!Array.isArray(children)) return [];
	return (children as WorkspaceItem[]).flatMap((c) => leavesUnder(c, isLeaf));
}
