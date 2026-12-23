import { App, Component, FuzzySuggestModal, Notice, Plugin, setIcon, setTooltip, TAbstractFile, TFolder, View, WorkspaceLeaf } from "obsidian";
import { emit, MultiWindowEvents, SCOPE_CHANGE_EVENT } from "./events";
import { FileTreeView } from "./fileTreeView";
import { scopeFileExplorer } from "./internals/explorer";
import { isSameOrInside } from "./paths";
import type { WindowManager } from "./windowManager";

/** A window whose file explorer can be scoped: the main window or one of ours. */
interface ScopableWindow {
	win: Window;
	explorers: WorkspaceLeaf[];
}

export interface Scope {
	folder: TFolder;
	locked: boolean;
}

/**
 * Folder scoping: the file explorer of the main window, or of one of our
 * windows, can show just one folder
 * (as if it were the vault root). The folder's name shows in a bar at the top
 * of the explorer and in the window title. A scope can be locked so it can't
 * be changed by accident; while locked, only the lock button is shown.
 */
export class FolderScope extends Component {
	private scopes = new Map<Window, Scope>();
	/** Scope bar of each explorer view we decorated, keyed by the view. */
	private bars = new Map<View, HTMLElement>();

	constructor(
		private app: App,
		private manager: WindowManager,
	) {
		super();
	}

	onload(): void {
		const { workspace, vault } = this.app;
		workspace.onLayoutReady(() => this.refresh());
		this.registerEvent(workspace.on("layout-change", () => this.refresh()));
		this.registerEvent(workspace.on("window-close", (_w, win) => this.forget(win)));
		this.registerEvent(vault.on("rename", (file) => this.onRename(file)));
		this.registerEvent(vault.on("delete", (file) => this.onDelete(file)));
	}

	onunload(): void {
		for (const w of this.windows()) this.apply(w, null);
		for (const bar of this.bars.values()) bar.remove();
		this.bars.clear();
		this.scopes.clear();
	}

	// ---- state ---------------------------------------------------------------------

	get(win: Window): Scope | null {
		return this.scopes.get(win) ?? null;
	}

	/** Show only `folder` in the window's explorer, or the whole vault when null. */
	set(win: Window, folder: TFolder | null, locked?: boolean): void {
		const current = this.scopes.get(win);
		if (folder && !folder.isRoot()) {
			this.scopes.set(win, { folder, locked: locked ?? current?.locked ?? false });
		} else {
			this.scopes.delete(win);
		}
		const same = (current?.folder ?? null) === (this.scopes.get(win)?.folder ?? null);
		this.changed(win, same ? "lock" : "folder");
	}

	setLocked(win: Window, locked: boolean): void {
		const scope = this.scopes.get(win);
		if (!scope || scope.locked === locked) return;
		scope.locked = locked;
		this.changed(win, "lock");
	}

	/** Short label for the window title, or null when the window shows the whole vault. */
	label(win: Window): string | null {
		return this.scopes.get(win)?.folder.name ?? null;
	}

	private changed(win: Window, reason: MultiWindowEvents[typeof SCOPE_CHANGE_EVENT]["reason"]): void {
		this.refresh();
		this.tell(win, reason);
	}

	private tell(win: Window, reason: MultiWindowEvents[typeof SCOPE_CHANGE_EVENT]["reason"]): void {
		emit(this.app.workspace, SCOPE_CHANGE_EVENT, { win, scope: this.get(win), reason });
	}

	private forget(win: Window): void {
		this.scopes.delete(win);
		for (const [view, bar] of [...this.bars]) {
			if (view.containerEl.win === win || !view.containerEl.isConnected) {
				bar.remove();
				this.bars.delete(view);
			}
		}
	}

	private onDelete(file: TAbstractFile): void {
		for (const [win, scope] of [...this.scopes]) {
			if (scope.folder !== file && !isSameOrInside(scope.folder.path, file.path)) continue;
			this.set(win, null);
			new Notice(`Multi Window: "${scope.folder.name}" was deleted, so its window now shows the whole vault.`);
		}
	}

	// ---- applying it to explorers ------------------------------------------------------

	/**
	 * A scope folder keeps its TFolder through a rename, so only its bar (and
	 * the saved path) need updating, and only when the renamed item is that
	 * folder or one of its parents. Other renames used to redraw every bar and
	 * rewrite data.json.
	 */
	private onRename(file: TAbstractFile): void {
		const affected = [...this.scopes.values()].some((s) => isSameOrInside(s.folder.path, file.path));
		this.refresh(affected);
	}

	/** Apply each window's scope to its explorers. `force` redraws the bars (after a rename). */
	refresh(force = false): void {
		for (const w of this.windows()) this.apply(w, this.scopes.get(w.win) ?? null, force);
		if (force) for (const win of this.scopes.keys()) this.tell(win, "redraw");
	}

	/** Does `win` have a file explorer we can scope (the main window, or one of ours)? */
	canScope(win: Window): boolean {
		return this.windows().some((w) => w.win === win && w.explorers.length > 0);
	}

	/** The main window (core file explorer in its sidebars) and each of our windows. */
	private windows(): ScopableWindow[] {
		const { workspace } = this.app;
		const main: WorkspaceLeaf[] = [];
		workspace.iterateAllLeaves((leaf) => {
			const root = leaf.getRoot();
			if ((root === workspace.leftSplit || root === workspace.rightSplit) && leaf.view?.getViewType() === "file-explorer") {
				main.push(leaf);
			}
		});
		return [
			{ win: window, explorers: main },
			...this.manager.windows.all().map((m) => ({ win: m.win, explorers: this.manager.windows.explorerLeaves(m) })),
		];
	}

	private apply(w: ScopableWindow, scope: Scope | null, force = false): void {
		for (const leaf of w.explorers) {
			if (leaf.isDeferred) continue; // not loaded yet: done on the next layout change
			const view = leaf.view;
			if (view instanceof FileTreeView) view.setScope(scope?.folder ?? null);
			else scopeFileExplorer(view, scope?.folder ?? null);
			this.renderBar(w.win, view, scope, force);
		}
	}

	private renderBar(win: Window, view: View, scope: Scope | null, force: boolean): void {
		let bar = this.bars.get(view);
		if (!scope) {
			bar?.remove();
			this.bars.delete(view);
			return;
		}
		const filesEl = view.containerEl.querySelector<HTMLElement>(".nav-files-container");
		if (!filesEl?.parentElement) return;
		if (!bar) {
			bar = filesEl.parentElement.createDiv({ cls: "mw-scope-bar" });
			this.bars.set(view, bar);
		}
		if (bar.nextElementSibling !== filesEl) filesEl.parentElement.insertBefore(bar, filesEl);

		const key = `${scope.folder.path}\n${scope.locked}`;
		if (!force && bar.dataset.key === key) return;
		bar.dataset.key = key;
		bar.empty();
		bar.toggleClass("is-locked", scope.locked);

		setIcon(bar.createDiv({ cls: "mw-scope-bar-icon" }), scope.locked ? "folder-lock" : "folder-open");
		const nameEl = bar.createDiv({ cls: "mw-scope-bar-name", text: scope.folder.name });
		setTooltip(nameEl, `This window shows only "${scope.folder.path}"`, { placement: "bottom" });

		const actions = bar.createDiv({ cls: "mw-scope-bar-actions" });
		const button = (icon: string, tooltip: string, onClick: () => void) => {
			const el = actions.createDiv({ cls: "clickable-icon" });
			setIcon(el, icon);
			setTooltip(el, tooltip, { placement: "bottom" });
			el.addEventListener("click", (evt) => {
				evt.stopPropagation();
				onClick();
			});
		};
		if (!scope.locked) {
			const parent = scope.folder.parent;
			button("arrow-up", "Show the parent folder", () => this.set(win, parent && !parent.isRoot() ? parent : null));
			button("folder-search", "Choose another folder", () => this.pick(win));
			button("x", "Show the whole vault", () => this.set(win, null));
		}
		button(
			scope.locked ? "lock" : "lock-open",
			scope.locked ? "Folder is locked. Click to unlock." : "Lock this folder so it can't be changed by accident",
			() => this.setLocked(win, !scope.locked),
		);
	}

	// ---- folder picker ------------------------------------------------------------------

	/** Let the user pick a folder for this window. */
	pick(win: Window): void {
		new FolderSuggestModal(this.app, (folder) => this.set(win, folder)).open();
	}
}

/** Fuzzy picker over every folder in the vault (not the root). */
export class FolderSuggestModal extends FuzzySuggestModal<TFolder> {
	constructor(
		app: App,
		private onChoose: (folder: TFolder) => void,
	) {
		super(app);
		this.setPlaceholder("Choose a folder…");
	}

	getItems(): TFolder[] {
		return this.app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder && !f.isRoot());
	}

	getItemText(folder: TFolder): string {
		return folder.path;
	}

	onChooseItem(folder: TFolder): void {
		this.onChoose(folder);
	}
}

/** Commands that act on the folder of the window they are run in. */
export function addScopeCommands(plugin: Plugin, scope: FolderScope): void {
	const inWindow = (run: (win: Window) => void, when: (win: Window) => boolean) => (checking: boolean) => {
		const win = activeWindow;
		if (!scope.canScope(win) || !when(win)) return false;
		if (!checking) run(win);
		return true;
	};
	const unlocked = (win: Window) => !scope.get(win)?.locked;
	const scoped = (win: Window) => !!scope.get(win);
	plugin.addCommand({
		id: "choose-window-folder",
		name: "Show only one folder in this window",
		checkCallback: inWindow((win) => scope.pick(win), unlocked),
	});
	plugin.addCommand({
		id: "show-whole-vault",
		name: "Show the whole vault in this window",
		checkCallback: inWindow((win) => scope.set(win, null), (win) => scoped(win) && unlocked(win)),
	});
	plugin.addCommand({
		id: "toggle-folder-lock",
		name: "Lock or unlock this window's folder",
		checkCallback: inWindow((win) => scope.setLocked(win, !scope.get(win)?.locked), scoped),
	});
}
