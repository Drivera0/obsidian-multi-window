import { App, View, WorkspaceLeaf } from "obsidian";

/** View type id of our per-window file tree. */
export const VIEW_TYPE_FILE_TREE = "multi-window-file-tree";

/** The browser window a leaf lives in (main window or a pop-out). Public API only. */
export function leafWindow(leaf: WorkspaceLeaf): Window {
	return leaf.view?.containerEl?.win ?? leaf.getContainer().win;
}

/**
 * A leaf that shows notes/files, as opposed to a sidebar-style view.
 * Our file tree and core sidebar views have `navigation === false`.
 */
export function isEditorLeaf(leaf: WorkspaceLeaf): boolean {
	const view = leaf.view;
	if (!view) return false;
	if (view.getViewType() === VIEW_TYPE_FILE_TREE) return false;
	return view.navigation !== false;
}

/**
 * The leaf that has focus, in any window, sidebars included (what the
 * deprecated `workspace.activeLeaf` holds).
 */
export function activeLeaf(app: App): WorkspaceLeaf | null {
	return app.workspace.getActiveViewOfType(View)?.leaf ?? null;
}

export function isLeafAttached(app: App, leaf: WorkspaceLeaf): boolean {
	let found = false;
	app.workspace.iterateAllLeaves((l) => {
		if (l === leaf) found = true;
	});
	return found;
}
