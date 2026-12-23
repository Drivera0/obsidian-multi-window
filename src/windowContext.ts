import { App, Component, FileView, TFile, View, WorkspaceLeaf } from "obsidian";
import { followOwnWindow, showFileInView, unfollowOwnWindow } from "./internals/views";
import type { WindowManager } from "./windowManager";
import { activeLeaf, leafWindow } from "./windows";

interface WindowSidebars {
	leaves: WorkspaceLeaf[];
	/** The note this window is showing (its last used editor), or null. */
	currentFile: () => TFile | null;
}

function fileOf(leaf: WorkspaceLeaf | null): TFile | null {
	const view = leaf?.view;
	return view instanceof FileView ? view.file : null;
}

/**
 * Per-window context: outline, backlinks, outgoing links and other sidebar
 * views that follow "the active note" follow the note active in THEIR
 * window. Clicking around in window 2 no longer changes the main window's
 * outline, and the reverse. Pinned or linked views are left alone.
 */
export class WindowContext extends Component {
	private patched = new Set<View>();

	constructor(
		private app: App,
		private manager: WindowManager,
	) {
		super();
	}

	onload(): void {
		const { workspace } = this.app;
		workspace.onLayoutReady(() => this.refresh());
		this.registerEvent(workspace.on("layout-change", () => this.refresh()));
	}

	onunload(): void {
		for (const view of this.patched) unfollowOwnWindow(view);
		this.patched.clear();
	}

	/** Sidebar leaves of the main window and of each of our windows. */
	private windows(): WindowSidebars[] {
		const { workspace } = this.app;
		const mainLeaves: WorkspaceLeaf[] = [];
		workspace.iterateAllLeaves((leaf) => {
			const root = leaf.getRoot();
			if (root === workspace.leftSplit || root === workspace.rightSplit) mainLeaves.push(leaf);
		});
		return [
			{ leaves: mainLeaves, currentFile: () => fileOf(workspace.getMostRecentLeaf(workspace.rootSplit)) },
			...this.manager.windows.all().map((m) => ({
				leaves: this.manager.windows.sidebarLeaves(m),
				currentFile: () => fileOf(this.manager.windows.currentEditorLeaf(m)),
			})),
		];
	}

	/** Patch sidebar views we have not seen yet, and show them their window's note. */
	private refresh(): void {
		const live = new Set<View>();
		for (const w of this.windows()) {
			for (const leaf of w.leaves) {
				if (leaf.isDeferred) continue; // loaded later; patched on a later layout change
				const view = leaf.view;
				live.add(view);
				if (this.patched.has(view)) continue;
				if (!followOwnWindow(view, () => this.isForeign(view))) continue;
				this.patched.add(view);
				showFileInView(view, w.currentFile());
			}
		}
		// Views that were closed: drop our reference (their patch dies with them).
		for (const view of [...this.patched]) if (!live.has(view) && !view.containerEl.isConnected) this.patched.delete(view);
	}

	/** Is the active leaf in another window than `view`? */
	private isForeign(view: View): boolean {
		const active = activeLeaf(this.app);
		if (!active) return false;
		return leafWindow(active) !== view.containerEl.win;
	}
}
