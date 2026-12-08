import { Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { FileTreeView } from "./fileTreeView";
import { setTabGroupSize } from "./internals";
import { isEditorLeaf, isLeafAttached, leafWindow, VIEW_TYPE_FILE_TREE } from "./windows";

/** Share of the window width given to the file tree when a window opens. */
const TREE_SHARE = 22;

export default class MultiWindowPlugin extends Plugin {
	/** Last editor leaf the user focused in each window (main window included). */
	private lastEditorLeaf = new WeakMap<Window, WorkspaceLeaf>();

	async onload(): Promise<void> {
		this.registerView(VIEW_TYPE_FILE_TREE, (leaf) => new FileTreeView(leaf, this));

		this.addCommand({
			id: "open-new-window",
			name: "Open new window",
			callback: () => void this.openNewWindow(),
		});

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", (leaf) => {
				if (leaf && isEditorLeaf(leaf)) this.lastEditorLeaf.set(leafWindow(leaf), leaf);
			}),
		);
	}

	/**
	 * Open a pop-out window with a file tree on the left and an editor on the
	 * right. Obsidian saves pop-outs and their leaves in the workspace layout,
	 * so these windows come back after a restart.
	 */
	async openNewWindow(): Promise<WorkspaceLeaf | null> {
		const { workspace } = this.app;
		try {
			const editorLeaf = workspace.openPopoutLeaf({ size: { width: 1200, height: 800 } });
			await editorLeaf.setViewState({ type: "empty" });

			const treeLeaf = workspace.createLeafBySplit(editorLeaf, "vertical", true);
			await treeLeaf.setViewState({ type: VIEW_TYPE_FILE_TREE, active: false });

			setTabGroupSize(treeLeaf, TREE_SHARE);
			setTabGroupSize(editorLeaf, 100 - TREE_SHARE);

			workspace.setActiveLeaf(editorLeaf, { focus: true });
			return treeLeaf;
		} catch (err) {
			console.error("[multi-window] could not open window", err);
			new Notice("Multi Window: could not open a new window. See the developer console for details.");
			return null;
		}
	}

	/**
	 * Find the editor leaf a file tree should open files into: the leaf most
	 * recently focused in the tree's own window, else any editor leaf in that
	 * window, else a new one split to the right of the tree. Never a leaf in
	 * another window.
	 */
	getEditorLeafFor(treeLeaf: WorkspaceLeaf): WorkspaceLeaf {
		const win = leafWindow(treeLeaf);

		const remembered = this.lastEditorLeaf.get(win);
		if (remembered && isLeafAttached(this.app, remembered) && leafWindow(remembered) === win) {
			return remembered;
		}

		let found: WorkspaceLeaf | null = null;
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (found || leaf === treeLeaf || leaf.parent === treeLeaf.parent) return;
			if (leafWindow(leaf) === win && isEditorLeaf(leaf)) found = leaf;
		});
		if (found) return found;

		const leaf = this.app.workspace.createLeafBySplit(treeLeaf, "vertical", false);
		setTabGroupSize(treeLeaf, TREE_SHARE);
		setTabGroupSize(leaf, 100 - TREE_SHARE);
		return leaf;
	}

	/** Open `file` in the same window as `treeLeaf`, optionally in a new tab. */
	async openFileInWindow(file: TFile, treeLeaf: WorkspaceLeaf, newTab: boolean): Promise<void> {
		const { workspace } = this.app;
		const win = leafWindow(treeLeaf);
		let leaf = this.getEditorLeafFor(treeLeaf);

		if (newTab) {
			// getLeaf("tab") adds a tab next to the active leaf, so make the
			// target leaf active first, then check the new tab landed in this window.
			workspace.setActiveLeaf(leaf, { focus: false });
			const tab = workspace.getLeaf("tab");
			if (leafWindow(tab) === win) leaf = tab;
			else tab.detach();
		}

		await leaf.openFile(file, { active: true });
		workspace.setActiveLeaf(leaf, { focus: true });
		this.lastEditorLeaf.set(win, leaf);
	}
}
