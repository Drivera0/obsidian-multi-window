import { App, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { createTabNextTo } from "./internals/workspace";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";
import { activeLeaf, isEditorLeaf, leafWindow } from "./windows";

/** Windows 1 (the main window) to 9 get commands; the digit keys stop at 9. */
const MAX_WINDOW = 9;

/**
 * Commands to reach a window by its number from the keyboard: "Go to window N"
 * and "Move this tab to window N". No default hotkeys (they could override the
 * user's own); set them in Settings → Hotkeys. A window
 * combined into another one is shown first, as a click on its number would.
 */
export function addWindowCommands(plugin: Plugin, manager: WindowManager, groups: WindowGroups): void {
	const { app } = plugin;
	for (let n = 1; n <= MAX_WINDOW; n++) {
		plugin.addCommand({
			id: `go-to-window-${n}`,
			name: `Go to window ${n}`,
			checkCallback: (checking) => {
				if (!groups.windowWith(n)) return false;
				if (!checking) void goToWindow(app, manager, groups, n);
				return true;
			},
		});
		plugin.addCommand({
			id: `move-tab-to-window-${n}`,
			name: `Move this tab to window ${n}`,
			checkCallback: (checking) => {
				const leaf = movableLeaf(app, manager);
				const target = groups.windowWith(n);
				// Not into the window it is in: that would hide the tab, or do nothing.
				if (!leaf || !target || target === leafWindow(leaf)) return false;
				if (!checking) void moveTabToWindow(app, manager, groups, leaf, n);
				return true;
			},
		});
	}
}

/** Show window `n` (switching its combined window to it if needed) and return its window. */
export async function showWindow(groups: WindowGroups, n: number): Promise<Window | null> {
	const win = groups.windowWith(n);
	if (!win) return null;
	if (win !== window && groups.numberOf(win) !== n) await groups.switchTo(win, n);
	return win;
}

/** The leaf that new tabs in `win` go next to: its current note tab. */
export function editorLeafOf(manager: WindowManager, win: Window): WorkspaceLeaf | null {
	if (win === window) return manager.windows.mainEditorLeaf();
	const m = manager.windows.of(win);
	return m ? manager.getEditorLeaf(m) : null;
}

function focus(app: App, win: Window, leaf: WorkspaceLeaf): void {
	app.workspace.setActiveLeaf(leaf, { focus: true });
	win.focus();
}

async function goToWindow(app: App, manager: WindowManager, groups: WindowGroups, n: number): Promise<void> {
	const win = await showWindow(groups, n);
	const leaf = win && editorLeafOf(manager, win);
	if (win && leaf) focus(app, win, leaf);
}

/** The focused tab, if it shows a note or file in a window's main area (not a sidebar). */
function movableLeaf(app: App, manager: WindowManager): WorkspaceLeaf | null {
	const leaf = activeLeaf(app);
	if (!leaf || !isEditorLeaf(leaf) || leaf.view.getViewType() === "empty") return null;
	if (leafWindow(leaf) === window) return leaf.getRoot() === app.workspace.rootSplit ? leaf : null;
	return manager.windows.isInSidebar(leaf) ? null : leaf;
}

/** Open `file` in window `n` (showing it first if it is combined), in its empty tab or a new tab next to its current one. */
export async function openFileInWindow(app: App, manager: WindowManager, groups: WindowGroups, file: TFile, n: number): Promise<boolean> {
	const win = await showWindow(groups, n);
	const anchor = win && editorLeafOf(manager, win);
	if (!win || !anchor) return false;
	const target = anchor.view?.getViewType() === "empty" ? anchor : createTabNextTo(app.workspace, anchor);
	await target.openFile(file, { active: true });
	focus(app, win, target);
	return true;
}

async function moveTabToWindow(app: App, manager: WindowManager, groups: WindowGroups, leaf: WorkspaceLeaf, n: number): Promise<void> {
	const state = leaf.getViewState();
	const eState: Record<string, unknown> = leaf.getEphemeralState() as Record<string, unknown>;
	const win = await showWindow(groups, n);
	const anchor = win && editorLeafOf(manager, win);
	if (!win || !anchor) return;
	// An empty tab is used as it is; otherwise the note gets a new tab next to the current one.
	const target = anchor.view?.getViewType() === "empty" ? anchor : createTabNextTo(app.workspace, anchor);
	await target.setViewState({ ...state, active: true }, eState);
	leaf.detach();
	focus(app, win, target);
}
