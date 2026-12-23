import { App, FuzzySuggestModal, Notice, Plugin } from "obsidian";
import { confirm, promptText } from "./modals";
import type { Saved } from "./saved";
import type { SavedLayout } from "./savedData";
import type { FolderScope } from "./folderScope";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";

/**
 * Saved window layouts: save a window (its tabs, sidebars, folder, lock and
 * size) under a name, and open it again later in a new window, as many times
 * as you like. Works on our windows; Obsidian's Workspaces core plugin covers
 * the main window.
 */
export function addLayoutCommands(plugin: Plugin, groups: WindowGroups, scope: FolderScope, saved: Saved): void {
	const { app } = plugin;
	plugin.addCommand({
		id: "save-window-layout",
		name: "Save this window's layout",
		checkCallback: (checking) => {
			const win = activeWindow;
			if (win === window || groups.numberOf(win) === null) return false;
			if (!checking) void saveLayout(app, groups, scope, saved, win);
			return true;
		},
	});
	plugin.addCommand({
		id: "open-window-layout",
		name: "Open a saved window layout",
		callback: () => void chooseLayout(app, saved, "Open a saved window layout…", (l) => void openLayout(groups, l)),
	});
	plugin.addCommand({
		id: "delete-window-layout",
		name: "Delete a saved window layout",
		callback: () =>
			void chooseLayout(app, saved, "Delete a saved window layout…", (l) => {
				void (async () => {
					if (!(await confirm(app, "Delete window layout", `Delete the saved layout "${l.name}"? Open windows are not affected.`))) return;
					await saved.layouts.delete(l.name);
					new Notice(`Multi Window: deleted the layout "${l.name}".`);
				})();
			}),
	});
}

/**
 * Ask which of our open windows to save the layout of (the settings page is
 * not in one of them), then for a name.
 */
export function chooseWindowToSave(app: App, manager: WindowManager, groups: WindowGroups, scope: FolderScope, saved: Saved): void {
	const windows = manager.windows
		.all()
		.map((m) => m.win)
		.filter((win) => win !== window && groups.numberOf(win) !== null);
	if (!windows.length) {
		new Notice("Multi Window: open a window first; its layout is what gets saved.");
		return;
	}
	const label = (win: Window) => [`Window ${groups.numberOf(win) ?? ""}`, scope.label(win)].filter(Boolean).join(" · ");
	new WindowSuggestModal(app, windows, label, (win) => void saveLayout(app, groups, scope, saved, win)).open();
}

class WindowSuggestModal extends FuzzySuggestModal<Window> {
	constructor(
		app: App,
		private windows: Window[],
		private label: (win: Window) => string,
		private onChoose: (win: Window) => void,
	) {
		super(app);
		this.setPlaceholder("Save the layout of which window…");
	}

	getItems(): Window[] {
		return this.windows;
	}

	getItemText(win: Window): string {
		return this.label(win);
	}

	onChooseItem(win: Window): void {
		this.onChoose(win);
	}
}

/** Ask for a name and save the layout of `win` under it. */
async function saveLayout(app: App, groups: WindowGroups, scope: FolderScope, saved: Saved, win: Window): Promise<void> {
	const layout = groups.layoutOf(win);
	if (!layout) {
		new Notice("Multi Window: this window has nothing to save.");
		return;
	}
	const suggested = scope.label(win) ?? `Window ${groups.numberOf(win) ?? ""}`.trim();
	const name = (await promptText(app, "Save window layout", suggested))?.trim();
	if (!name) return;
	const existing = (await saved.layouts.all()).some((l) => l.name === name);
	if (existing && !(await confirm(app, "Replace window layout", `A layout named "${name}" exists. Replace it?`, "Replace"))) return;
	await saved.layouts.save({ name, ...layout });
	new Notice(`Multi Window: saved the layout "${name}". Open it with "Open a saved window layout".`);
}

async function openLayout(groups: WindowGroups, layout: SavedLayout): Promise<void> {
	try {
		if (!(await groups.openLayout(layout))) new Notice(`Multi Window: could not open the layout "${layout.name}". See the developer console for details.`);
	} catch (err) {
		console.error("[multi-window] could not open layout", err);
		new Notice(`Multi Window: could not open the layout "${layout.name}". See the developer console for details.`);
	}
}

async function chooseLayout(app: App, saved: Saved, placeholder: string, onChoose: (l: SavedLayout) => void): Promise<void> {
	const layouts = await saved.layouts.all();
	if (!layouts.length) {
		new Notice('Multi Window: no saved window layouts yet. Use "Save this window\'s layout" in a window first.');
		return;
	}
	new LayoutSuggestModal(app, [...layouts], placeholder, onChoose).open();
}

class LayoutSuggestModal extends FuzzySuggestModal<SavedLayout> {
	constructor(
		app: App,
		private layouts: SavedLayout[],
		placeholder: string,
		private onChoose: (l: SavedLayout) => void,
	) {
		super(app);
		this.setPlaceholder(placeholder);
	}

	getItems(): SavedLayout[] {
		return this.layouts;
	}

	getItemText(l: SavedLayout): string {
		return l.scope ? `${l.name}  (${l.scope.path})` : l.name;
	}

	onChooseItem(l: SavedLayout): void {
		this.onChoose(l);
	}
}
