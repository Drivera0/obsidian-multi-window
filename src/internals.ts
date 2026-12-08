/*
 * ============================================================================
 *  UNDOCUMENTED OBSIDIAN INTERNALS
 * ============================================================================
 *  Everything in this module touches APIs that are NOT part of the public
 *  obsidian.d.ts. Every function:
 *    - checks at runtime that the internal it needs exists,
 *    - never throws (errors are caught and logged once),
 *    - returns a neutral value (null / false / []) when the internal is
 *      missing, so the caller can fall back to public-API behaviour.
 *  If an Obsidian update breaks something here, the feature degrades instead
 *  of the plugin crashing. Keep ALL internal access in this file.
 *
 *  Verified against Obsidian 1.15.1.
 * ============================================================================
 */

import type { App, Workspace, WorkspaceItem, WorkspaceLeaf, WorkspaceParent } from "obsidian";

/* eslint-disable @typescript-eslint/no-explicit-any */

const warned = new Set<string>();

function warnOnce(key: string, err?: unknown): void {
	if (warned.has(key)) return;
	warned.add(key);
	console.warn(`[multi-window] internal API unavailable: ${key}`, err ?? "");
}

// ---- layout tree ------------------------------------------------------------

/** Children of a split / tab group (`WorkspaceParent.children`). */
export function getChildren(parent: WorkspaceParent | WorkspaceItem | null | undefined): WorkspaceItem[] {
	const children = (parent as any)?.children;
	if (Array.isArray(children)) return children;
	if (parent) warnOnce("WorkspaceParent.children");
	return [];
}

/** DOM element of any workspace item (`WorkspaceItem.containerEl`). */
export function getItemEl(item: WorkspaceItem | null | undefined): HTMLElement | null {
	const el = (item as any)?.containerEl;
	if (el && typeof el === "object" && "classList" in el) return el as HTMLElement;
	if (item) warnOnce("WorkspaceItem.containerEl");
	return null;
}

/**
 * Set the relative size (flex-grow) of a split child. Obsidian uses
 * `WorkspaceItem.setDimension(n)`, which is also saved in the layout.
 * Fallback: set flex-grow on the element (visual only, not saved).
 */
export function setItemSize(item: WorkspaceItem, flexGrow: number): boolean {
	try {
		const anyItem = item as any;
		if (typeof anyItem.setDimension === "function") {
			anyItem.setDimension(flexGrow);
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
		const tabs = leaf.parent as any;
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
	const i = (tabs as any)?.currentTab;
	return typeof i === "number" ? i : 0;
}

/**
 * Add a new leaf as a tab in the same tab group as `sibling`.
 * Uses `Workspace.createLeafInTabGroup(tabs)`; falls back to the public
 * `getLeaf("tab")` after activating the sibling (which targets its group).
 */
export function createTabNextTo(workspace: Workspace, sibling: WorkspaceLeaf): WorkspaceLeaf {
	try {
		const ws = workspace as any;
		if (typeof ws.createLeafInTabGroup === "function") {
			return ws.createLeafInTabGroup(sibling.parent) as WorkspaceLeaf;
		}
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

/** Visible items of the main window's left ribbon (`workspace.leftRibbon.items`). */
export function getRibbonItems(workspace: Workspace): RibbonItem[] | null {
	try {
		const items = (workspace as any).leftRibbon?.items;
		if (!Array.isArray(items)) {
			warnOnce("Workspace.leftRibbon.items");
			return null;
		}
		return items.filter(
			(i: any) => i && !i.hidden && i.buttonEl && typeof i.callback === "function" && typeof i.icon === "string",
		);
	} catch (err) {
		warnOnce("Workspace.leftRibbon.items", err);
		return null;
	}
}

/** Element holding the main ribbon's buttons, to watch for changes. */
export function getRibbonItemsEl(workspace: Workspace): HTMLElement | null {
	const el = (workspace as any).leftRibbon?.ribbonItemsEl;
	return el && "classList" in el ? (el as HTMLElement) : null;
}

// ---- other plugins ------------------------------------------------------------

/**
 * Iconize (id "obsidian-icon-folder") decorates each file explorer once, the
 * first time it sees it on a layout change, and caches it in
 * `registeredFileExplorers` (a Set). A pop-out explorer can be seen before it has
 * settled, so its nested icons never appear. Drop our explorers from that
 * cache and ask Iconize to run its layout pass again. Returns false if
 * Iconize is not installed or its internals changed.
 */
export function reapplyIconize(app: App, explorerLeaves: WorkspaceLeaf[]): boolean {
	try {
		const iconize = (app as any).plugins?.getPlugin?.("obsidian-icon-folder");
		if (!iconize) return false;
		// Iconize 2.14.x uses a Set; accept any Set-like cache with delete().
		const registered = iconize.registeredFileExplorers;
		if (typeof registered?.delete !== "function" || typeof iconize.handleChangeLayout !== "function") {
			warnOnce("Iconize.registeredFileExplorers / handleChangeLayout");
			return false;
		}
		for (const leaf of explorerLeaves) registered.delete(leaf.view);
		iconize.handleChangeLayout();
		return true;
	} catch (err) {
		warnOnce("Iconize refresh", err);
		return false;
	}
}

// ---- method wrapping ----------------------------------------------------------

/**
 * Run `before(args)` every time `workspace.getLeaf(...)` is called. Returns an
 * uninstaller. `getLeaf` itself is public; replacing it on the instance is the
 * internal part. If another plugin wraps it later, we only unwrap our layer.
 */
export function beforeGetLeaf(workspace: Workspace, before: (args: unknown[]) => void): () => void {
	const ws = workspace as any;
	const original = ws.getLeaf;
	if (typeof original !== "function") {
		warnOnce("Workspace.getLeaf");
		return () => undefined;
	}
	const wrapped = function (this: unknown, ...args: unknown[]) {
		try {
			before(args);
		} catch (err) {
			warnOnce("getLeaf hook", err);
		}
		return original.apply(this, args);
	};
	ws.getLeaf = wrapped;
	return () => {
		if (ws.getLeaf === wrapped) ws.getLeaf = original;
	};
}
