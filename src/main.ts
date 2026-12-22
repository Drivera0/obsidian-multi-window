import { Notice, Plugin, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import { Core, loadFeatures } from "./feature";
import { features } from "./features";
import { FileTreeView } from "./fileTreeView";
import { FolderScope } from "./folderScope";
import { Persistence } from "./persistence";
import { Sessions } from "./sessions";
import { WindowGroups } from "./windowGroups";
import { WindowManager } from "./windowManager";
import { keepSidebarWidths, openFromSidebarsInOwnWindow } from "./windowOpening";
import { leafWindow, VIEW_TYPE_FILE_TREE } from "./windows";

/**
 * The plugin builds the core (the windows, their folders, combined windows
 * and what is saved), then loads every feature in features.ts on top of it.
 */
export default class MultiWindowPlugin extends Plugin {
	manager!: WindowManager;
	scope!: FolderScope;
	groups!: WindowGroups;
	persistence!: Persistence;
	sessions!: Sessions;

	onload(): void {
		this.manager = new WindowManager(this.app);

		// Fallback explorer, used only when the core file explorer is disabled.
		this.registerView(VIEW_TYPE_FILE_TREE, (leaf) => new FileTreeView(leaf, this));

		openFromSidebarsInOwnWindow(this.app, this, this.manager);
		keepSidebarWidths(this.app, this, this.manager);

		this.scope = this.addChild(new FolderScope(this.app, this.manager));
		// Windows combined into one, switched with the numbers on the ribbon.
		this.groups = this.addChild(new WindowGroups(this.app, this.manager, this.scope));
		// Remember each window's folder, lock, collapsed sidebars and combined windows across restarts.
		this.persistence = this.addChild(new Persistence(this.app, this, this.manager, this.scope, this.groups));
		this.sessions = new Sessions(this.app, this.manager, this.groups, this.scope, this.persistence);

		const core: Core = {
			app: this.app,
			plugin: this,
			manager: this.manager,
			scope: this.scope,
			groups: this.groups,
			persistence: this.persistence,
			sessions: this.sessions,
			openNewWindow: () => this.openNewWindow(),
			openFolderWindow: (folder) => this.openFolderWindow(folder),
		};
		const failed = loadFeatures(features(), core, (id, err) => console.error(`[multi-window] could not load "${id}"`, err));
		if (failed.length) new Notice(`Multi Window: ${failed.length === 1 ? "one part" : `${failed.length} parts`} could not load. See the developer console for details.`);
	}

	onunload(): void {
		this.manager.unload();
	}

	/** Open a new window that shows only `folder`, locked so it can't change by accident. */
	async openFolderWindow(folder: TFolder): Promise<void> {
		try {
			const m = await this.manager.openWindow();
			if (m) this.scope.set(m.win, folder, true);
		} catch (err) {
			console.error("[multi-window] could not open window", err);
			new Notice("Multi Window: could not open a new window. See the developer console for details.");
		}
	}

	async openNewWindow(): Promise<void> {
		try {
			await this.manager.openWindow();
		} catch (err) {
			console.error("[multi-window] could not open window", err);
			new Notice("Multi Window: could not open a new window. See the developer console for details.");
		}
	}

	/** Used by the fallback tree: open `file` in the tree's own window. */
	async openFileInWindow(file: TFile, treeLeaf: WorkspaceLeaf, newTab: boolean): Promise<void> {
		const { workspace } = this.app;
		const win = leafWindow(treeLeaf);
		const m = this.manager.windows.of(treeLeaf);
		let leaf = m ? this.manager.getEditorLeaf(m) : workspace.getLeaf(false);

		if (newTab) {
			workspace.setActiveLeaf(leaf, { focus: false });
			const tab = workspace.getLeaf("tab");
			if (leafWindow(tab) === win) leaf = tab;
			else tab.detach();
		}

		await leaf.openFile(file, { active: true });
		workspace.setActiveLeaf(leaf, { focus: true });
	}
}
