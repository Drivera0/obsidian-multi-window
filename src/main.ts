import { Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { FileTreeView } from "./fileTreeView";
import { beforeGetLeaf } from "./internals";
import { WindowChrome } from "./windowChrome";
import { WindowContext } from "./windowContext";
import { WindowIndicator } from "./windowIndicator";
import { Side, WindowManager } from "./windowManager";
import { leafWindow, VIEW_TYPE_FILE_TREE } from "./windows";

export default class MultiWindowPlugin extends Plugin {
	manager!: WindowManager;

	async onload(): Promise<void> {
		this.manager = new WindowManager(this.app);

		// Fallback explorer, used only when the core file explorer is disabled.
		this.registerView(VIEW_TYPE_FILE_TREE, (leaf) => new FileTreeView(leaf, this));

		this.addCommand({
			id: "open-new-window",
			name: "Open new window",
			callback: () => void this.openNewWindow(),
		});
		this.addSidebarCommand("left");
		this.addSidebarCommand("right");

		this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => this.manager.rememberEditorLeaf(leaf)));

		// Sidebars keep their pixel width when a window is resized, like the main window's.
		this.registerEvent(this.app.workspace.on("resize", () => this.manager.syncWidths()));
		this.registerEvent(this.app.workspace.on("layout-change", () => this.manager.syncWidths()));

		// When a sidebar view in one of our windows opens something (the core
		// file explorer, search results, bookmarks...), point Obsidian at that
		// window's editor first so the file opens in the SAME window.
		this.register(
			beforeGetLeaf(this.app.workspace, () => {
				const active = this.app.workspace.activeLeaf;
				if (!active) return;
				const m = this.manager.managedFor(active);
				if (!m || !this.manager.isInSidebar(active, m)) return;
				this.app.workspace.setActiveLeaf(this.manager.getEditorLeaf(m), { focus: false });
			}),
		);

		this.app.workspace.onLayoutReady(async () => {
			await this.manager.upgradeLegacyTrees();
			// Windows restored on startup: let Iconize redo their explorers too.
			this.manager.scheduleDecorationRefresh();
		});

		// Outline, backlinks... follow the note active in their own window.
		this.addChild(new WindowContext(this.app, this.manager));

		const chrome = new WindowChrome(this.app, this.manager);
		this.addChild(new WindowIndicator(this.app, this.manager, chrome));
		this.addChild(chrome);
	}

	onunload(): void {
		this.manager.expandAll();
	}

	private addSidebarCommand(side: Side): void {
		this.addCommand({
			id: `toggle-${side}-sidebar`,
			name: `Toggle ${side} sidebar in this window`,
			checkCallback: (checking) => {
				const m = this.manager.managedFor(activeWindow);
				if (!m) return false;
				if (!checking) void this.manager.toggle(m, side);
				return true;
			},
		});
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
		const m = this.manager.managedFor(treeLeaf);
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
