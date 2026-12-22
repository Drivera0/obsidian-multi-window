import { Notice, Plugin, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import { FileTreeView } from "./fileTreeView";
import { FolderFocusCompat } from "./folderFocus";
import { FolderScope, FolderSuggestModal } from "./folderScope";
import { addLayoutCommands } from "./layouts";
import { addSessionCommands, Sessions } from "./sessions";
import { addTemplateCommand, NewNotesInFolder } from "./newNotes";
import { beforeGetLeaf, insteadOfWorkspaceCall } from "./internals/workspace";
import { Persistence } from "./persistence";
import { ScopedGraph } from "./scopedGraph";
import { ScopedBacklinks, ScopedBases, ScopedBookmarks, ScopedTags } from "./scopedPanels";
import { ScopedSearch } from "./scopedSearch";
import { ScopedSwitcher } from "./scopedSwitcher";
import { SmartPluginsCompat } from "./smartPlugins";
import { WindowChrome } from "./windowChrome";
import { addColorCommands, colorCss, WindowColors } from "./windowColors";
import { addFocusCommand, WindowFocus } from "./windowFocus";
import { addHomeNoteCommands, HomeNotes } from "./homeNotes";
import { addThemeCommands, WindowThemes } from "./windowTheme";
import { addZoomCommands, WindowZoom } from "./windowZoom";
import { addArrangeCommands } from "./windowArrange";
import { addReadingCommands, ReadingWindow } from "./readingWindow";
import { addLinkedScrollCommands, LinkedScroll } from "./linkedScroll";
import { WindowContext } from "./windowContext";
import { WindowGroups } from "./windowGroups";
import { addWindowCommands } from "./windowHotkeys";
import { WindowIndicator } from "./windowIndicator";
import { Side, WindowManager } from "./windowManager";
import { activeLeaf, leafWindow, VIEW_TYPE_FILE_TREE } from "./windows";

export default class MultiWindowPlugin extends Plugin {
	manager!: WindowManager;
	scope!: FolderScope;
	groups!: WindowGroups;
	persistence!: Persistence;
	sessions!: Sessions;

	async onload(): Promise<void> {
		this.manager = new WindowManager(this.app);

		// Fallback explorer, used only when the core file explorer is disabled.
		this.registerView(VIEW_TYPE_FILE_TREE, (leaf) => new FileTreeView(leaf, this));

		this.addCommand({
			id: "open-new-window",
			name: "Open new window",
			callback: () => void this.openNewWindow(),
		});
		this.addCommand({
			id: "open-folder-in-new-window",
			name: "Open folder in new window",
			callback: () => new FolderSuggestModal(this.app, (folder) => void this.openFolderWindow(folder)).open(),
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
		const useWindowEditor = () => {
			const active = activeLeaf(this.app);
			if (!active) return;
			const m = this.manager.managedFor(active);
			if (!m || !this.manager.isInSidebar(active, m)) return;
			this.app.workspace.setActiveLeaf(this.manager.getEditorLeaf(m), { focus: false });
		};
		this.register(beforeGetLeaf(this.app.workspace, useWindowEditor));
		// `getMostRecentLeaf()` and `splitActiveLeaf()` only look in the main
		// window. Asked from one of our sidebars (a search result, a related
		// note...), use that window's editor instead.
		const windowEditor = (): WorkspaceLeaf | null => {
			const active = activeLeaf(this.app);
			const m = active ? this.manager.managedFor(active) : null;
			return active && m && this.manager.isInSidebar(active, m) ? this.manager.getEditorLeaf(m) : null;
		};
		this.register(insteadOfWorkspaceCall(this.app.workspace, "getMostRecentLeaf", (args) => (args[0] === undefined ? windowEditor() : null)));
		this.register(
			insteadOfWorkspaceCall(this.app.workspace, "splitActiveLeaf", (args) => {
				const editor = windowEditor();
				if (!editor) return null;
				const direction = args[0] === "horizontal" ? "horizontal" : "vertical";
				return this.app.workspace.createLeafBySplit(editor, direction);
			}),
		);

		this.app.workspace.onLayoutReady(async () => {
			await this.manager.upgradeLegacyTrees();
			// Windows restored on startup: let Iconize redo their explorers too.
			this.manager.scheduleDecorationRefresh();
		});

		this.scope = this.addChild(new FolderScope(this.app, this.manager));
		// Windows combined into one, switched with the numbers on the ribbon.
		this.groups = this.addChild(new WindowGroups(this.app, this.manager, this.scope));
		// Remember each window's folder, lock, collapsed sidebars and combined windows across restarts.
		this.persistence = this.addChild(new Persistence(this.app, this, this.manager, this.scope, this.groups));
		this.addScopeCommands();
		this.addGroupCommands();
		// Go to window N, move this tab to window N.
		addWindowCommands(this, this.manager, this.groups);
		addArrangeCommands(this, this.manager, this.groups);
		// Windows that scroll together.
		addLinkedScrollCommands(this, this.addChild(new LinkedScroll(this.app, this.manager, this.groups, this.persistence)));
		// A reading window: links clicked in other windows open there.
		addReadingCommands(this, this.addChild(new ReadingWindow(this.app, this.manager, this.groups, this.persistence)), this.groups);
		// Save a window's layout by name; open it again in a new window.
		addLayoutCommands(this, this.groups, this.scope, this.persistence);
		this.sessions = new Sessions(this.app, this.manager, this.groups, this.scope, this.persistence);
		addSessionCommands(this, this.sessions, this.persistence);
		// New notes go into the folder of the window they are made in, with that folder's template.
		this.addChild(new NewNotesInFolder(this.app, this.scope, this.persistence));
		addTemplateCommand(this, this.scope, this.persistence);
		this.addChild(new HomeNotes(this.app, this.manager, this.scope, this.persistence));
		addHomeNoteCommands(this, this.scope, this.persistence);
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (!(file instanceof TFolder) || file.isRoot()) return;
				menu.addItem((item) =>
					item
						.setSection("open")
						.setTitle("Open in new window")
						.setIcon("app-window")
						.onClick(() => void this.openFolderWindow(file)),
				);
				// In the main window or one of ours, unless its folder is locked: show only this folder here.
				const win = activeWindow;
				if (!this.scope.canScope(win)) return;
				const current = this.scope.get(win);
				if (current?.locked || current?.folder === file) return;
				menu.addItem((item) =>
					item
						.setSection("open")
						.setTitle("Show only this folder in this window")
						.setIcon("folder-search")
						.onClick(() => this.scope.set(win, file)),
				);
			}),
		);

		// Search panels find notes in their own window's folder.
		this.addChild(new ScopedSearch(this.app, this.scope));
		// And the graph view.
		this.addChild(new ScopedGraph(this.app, this.scope));
		// And the Tags and Bookmarks panels.
		this.addChild(new ScopedTags(this.app, this.scope));
		this.addChild(new ScopedBacklinks(this.app, this.scope));
		this.addChild(new ScopedBases(this.app, this.scope));
		this.addChild(new ScopedBookmarks(this.app, this.scope));
		// And the quick switcher.
		this.addChild(new ScopedSwitcher(this.app, this.scope));

		// The Folder Focus Mode plugin: a separate focused folder in each window.
		this.addChild(new FolderFocusCompat(this.app));

		// Smart Connections and Smart Lookup: their panels open and follow notes in their own window.
		this.addChild(new SmartPluginsCompat(this.app, this.manager));

		// Outline, backlinks... follow the note active in their own window.
		this.addChild(new WindowContext(this.app, this.manager));

		// Each window's color: a strip along its top and its number badge.
		const colors = this.addChild(new WindowColors(this.app, this.manager, this.groups, this.scope, this.persistence));
		addColorCommands(this, this.scope, this.persistence);
		// Each window's own zoom.
		addZoomCommands(this, this.addChild(new WindowZoom(this.app, this.manager, this.groups, this.persistence)));
		addThemeCommands(this, this.addChild(new WindowThemes(this.app, this.manager, this.groups, this.persistence)));
		addFocusCommand(this, this.addChild(new WindowFocus(this.app, this.manager, this.groups, this.persistence)));

		const chrome = new WindowChrome(this.app, this.manager);
		this.addChild(
			new WindowIndicator(
				this.app,
				this.manager,
				this.groups,
				chrome,
				(win) => this.scope.label(win),
				(number, folder) => {
					const color = colors.colorOf(number, folder);
					return color ? colorCss(color, "--mw-badge-color") : null;
				},
			),
		);
		this.addChild(chrome);
	}

	onunload(): void {
		this.manager.unload();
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

	/** Commands that act on the folder of the window they are run in. */
	private addScopeCommands(): void {
		const inWindow = (run: (win: Window) => void, when: (win: Window) => boolean) => (checking: boolean) => {
			const win = activeWindow;
			if (!this.scope.canScope(win) || !when(win)) return false;
			if (!checking) run(win);
			return true;
		};
		const unlocked = (win: Window) => !this.scope.get(win)?.locked;
		const scoped = (win: Window) => !!this.scope.get(win);
		this.addCommand({
			id: "choose-window-folder",
			name: "Show only one folder in this window",
			checkCallback: inWindow((win) => this.scope.pick(win), unlocked),
		});
		this.addCommand({
			id: "show-whole-vault",
			name: "Show the whole vault in this window",
			checkCallback: inWindow((win) => this.scope.set(win, null), (win) => scoped(win) && unlocked(win)),
		});
		this.addCommand({
			id: "toggle-folder-lock",
			name: "Lock or unlock this window's folder",
			checkCallback: inWindow((win) => this.scope.setLocked(win, !this.scope.get(win)?.locked), scoped),
		});
	}

	/** Commands for combined windows, acting on the window they are run in. */
	private addGroupCommands(): void {
		const combined = () => (this.groups.membersOf(activeWindow).length > 1 ? activeWindow : null);
		this.addCommand({
			id: "show-next-combined-window",
			name: "Show the next window combined in this window",
			checkCallback: (checking) => {
				const win = combined();
				if (!win) return false;
				if (!checking) void this.groups.switchNext(win);
				return true;
			},
		});
		this.addCommand({
			id: "separate-window",
			name: "Move the window on screen to its own window",
			checkCallback: (checking) => {
				const win = combined();
				const number = win ? this.groups.numberOf(win) : null;
				if (!win || number === null) return false;
				if (!checking) void this.groups.separate(win, number);
				return true;
			},
		});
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
