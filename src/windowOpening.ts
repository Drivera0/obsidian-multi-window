import { App, Plugin, TFolder, WorkspaceLeaf } from "obsidian";
import type { Core } from "./feature";
import { FolderSuggestModal } from "./folderScope";
import { beforeGetLeaf, insteadOfWorkspaceCall } from "./internals/workspace";
import type { Side, WindowManager } from "./windowManager";
import { activeLeaf } from "./windows";

/** Open a new window, or a folder in one, from the command palette and a folder's menu; and toggle a window's sidebars. */
export function addOpenCommands({ app, plugin, manager, scope, openNewWindow, openFolderWindow }: Core): void {
	plugin.addCommand({
		id: "open-new-window",
		name: "Open new window",
		callback: () => void openNewWindow(),
	});
	plugin.addCommand({
		id: "open-folder-in-new-window",
		name: "Open folder in new window",
		callback: () => new FolderSuggestModal(app, (folder) => void openFolderWindow(folder)).open(),
	});
	for (const side of ["left", "right"] as Side[]) {
		plugin.addCommand({
			id: `toggle-${side}-sidebar`,
			name: `Toggle ${side} sidebar in this window`,
			checkCallback: (checking) => {
				const m = manager.windows.of(activeWindow);
				if (!m) return false;
				if (!checking) void manager.toggle(m, side);
				return true;
			},
		});
	}

	plugin.registerEvent(
		app.workspace.on("file-menu", (menu, file) => {
			if (!(file instanceof TFolder) || file.isRoot()) return;
			menu.addItem((item) =>
				item
					.setSection("open")
					.setTitle("Open in new window")
					.setIcon("app-window")
					.onClick(() => void openFolderWindow(file)),
			);
			// In the main window or one of ours, unless its folder is locked: show only this folder here.
			const win = activeWindow;
			if (!scope.canScope(win)) return;
			const current = scope.get(win);
			if (current?.locked || current?.folder === file) return;
			menu.addItem((item) =>
				item
					.setSection("open")
					.setTitle("Show only this folder in this window")
					.setIcon("folder-search")
					.onClick(() => scope.set(win, file)),
			);
		}),
	);
}

/** What a sidebar of one of our windows opens, opens in that window's editor. */
export function openFromSidebarsInOwnWindow(app: App, plugin: Plugin, manager: WindowManager): void {
	const { workspace } = app;
	plugin.registerEvent(workspace.on("active-leaf-change", (leaf) => manager.windows.rememberEditorLeaf(leaf)));

	// When a sidebar view in one of our windows opens something (the core
	// file explorer, search results, bookmarks...), point Obsidian at that
	// window's editor first so the file opens in the SAME window.
	const useWindowEditor = () => {
		const active = activeLeaf(app);
		if (!active) return;
		const m = manager.windows.of(active);
		if (!m || !manager.windows.isInSidebar(active, m)) return;
		workspace.setActiveLeaf(manager.getEditorLeaf(m), { focus: false });
	};
	plugin.register(beforeGetLeaf(workspace, useWindowEditor));
	// `getMostRecentLeaf()` and `splitActiveLeaf()` only look in the main
	// window. Asked from one of our sidebars (a search result, a related
	// note...), use that window's editor instead.
	const windowEditor = (): WorkspaceLeaf | null => {
		const active = activeLeaf(app);
		const m = active ? manager.windows.of(active) : null;
		return active && m && manager.windows.isInSidebar(active, m) ? manager.getEditorLeaf(m) : null;
	};
	plugin.register(insteadOfWorkspaceCall(workspace, "getMostRecentLeaf", (args) => (args[0] === undefined ? windowEditor() : null)));
	plugin.register(
		insteadOfWorkspaceCall(workspace, "splitActiveLeaf", (args) => {
			const editor = windowEditor();
			if (!editor) return null;
			const direction = args[0] === "horizontal" ? "horizontal" : "vertical";
			return workspace.createLeafBySplit(editor, direction);
		}),
	);
}

/** Sidebars keep their pixel width when a window is resized, like the main window's; and Iconize redoes restored explorers. */
export function keepSidebarWidths(app: App, plugin: Plugin, manager: WindowManager): void {
	const { workspace } = app;
	plugin.registerEvent(workspace.on("resize", () => manager.syncWidths()));
	plugin.registerEvent(workspace.on("layout-change", () => manager.syncWidths()));
	workspace.onLayoutReady(async () => {
		await manager.upgradeLegacyTrees();
		// Windows restored on startup: let Iconize redo their explorers too.
		manager.scheduleDecorationRefresh();
	});
}
