import { App, FuzzySuggestModal, Notice, Plugin } from "obsidian";
import { confirm, promptText } from "./modals";
import type { Persistence } from "./persistence";
import type { SavedLayout } from "./savedData";
import type { FolderScope } from "./folderScope";
import type { WindowGroups } from "./windowGroups";

/**
 * Saved window layouts: save a window (its tabs, sidebars, folder, lock and
 * size) under a name, and open it again later in a new window, as many times
 * as you like. Works on our windows; Obsidian's Workspaces core plugin covers
 * the main window.
 */
export function addLayoutCommands(plugin: Plugin, groups: WindowGroups, scope: FolderScope, persistence: Persistence): void {
	const { app } = plugin;
	plugin.addCommand({
		id: "save-window-layout",
		name: "Save this window's layout",
		checkCallback: (checking) => {
			const win = activeWindow;
			if (win === window || groups.numberOf(win) === null) return false;
			if (!checking) void saveLayout(app, groups, scope, persistence, win);
			return true;
		},
	});
	plugin.addCommand({
		id: "open-window-layout",
		name: "Open a saved window layout",
		callback: () => void chooseLayout(app, persistence, "Open a saved window layout…", (l) => void openLayout(groups, l)),
	});
	plugin.addCommand({
		id: "delete-window-layout",
		name: "Delete a saved window layout",
		callback: () =>
			void chooseLayout(app, persistence, "Delete a saved window layout…", (l) => {
				void (async () => {
					if (!(await confirm(app, "Delete window layout", `Delete the saved layout "${l.name}"? Open windows are not affected.`))) return;
					await persistence.deleteLayout(l.name);
					new Notice(`Multi Window: deleted the layout "${l.name}".`);
				})();
			}),
	});
}

async function saveLayout(app: App, groups: WindowGroups, scope: FolderScope, persistence: Persistence, win: Window): Promise<void> {
	const layout = groups.layoutOf(win);
	if (!layout) {
		new Notice("Multi Window: this window has nothing to save.");
		return;
	}
	const suggested = scope.label(win) ?? `Window ${groups.numberOf(win) ?? ""}`.trim();
	const name = (await promptText(app, "Save window layout", suggested))?.trim();
	if (!name) return;
	const existing = (await persistence.layouts()).some((l) => l.name === name);
	if (existing && !(await confirm(app, "Replace window layout", `A layout named "${name}" exists. Replace it?`, "Replace"))) return;
	await persistence.saveLayout({ name, ...layout });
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

async function chooseLayout(app: App, persistence: Persistence, placeholder: string, onChoose: (l: SavedLayout) => void): Promise<void> {
	const layouts = await persistence.layouts();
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
