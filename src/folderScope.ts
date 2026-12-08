import { App, Component, FuzzySuggestModal, Notice, setIcon, setTooltip, TAbstractFile, TFolder, View } from "obsidian";
import { FileTreeView } from "./fileTreeView";
import { scopeFileExplorer } from "./internals";
import type { ManagedWindow, WindowManager } from "./windowManager";

export interface Scope {
	folder: TFolder;
	locked: boolean;
}

/** Workspace event fired (with the window) when a window's folder or lock changes. */
export const SCOPE_CHANGE_EVENT = "multi-window:scope-change";

/**
 * Folder scoping: a managed window's file explorer can show just one folder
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
		this.registerEvent(vault.on("rename", () => this.refresh(true)));
		this.registerEvent(vault.on("delete", (file) => this.onDelete(file)));
	}

	onunload(): void {
		for (const m of this.manager.getManagedWindows()) this.apply(m, null);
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
		this.changed(win);
	}

	setLocked(win: Window, locked: boolean): void {
		const scope = this.scopes.get(win);
		if (!scope || scope.locked === locked) return;
		scope.locked = locked;
		this.changed(win);
	}

	/** Short label for the window title, or null when the window shows the whole vault. */
	label(win: Window): string | null {
		return this.scopes.get(win)?.folder.name ?? null;
	}

	private changed(win: Window): void {
		this.refresh();
		this.app.workspace.trigger(SCOPE_CHANGE_EVENT, win);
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
			if (scope.folder !== file && !scope.folder.path.startsWith(file.path + "/")) continue;
			this.set(win, null);
			new Notice(`Multi Window: "${scope.folder.name}" was deleted, so its window now shows the whole vault.`);
		}
	}

	// ---- applying it to explorers ------------------------------------------------------

	/** Apply each window's scope to its explorers. `force` redraws the bars (after a rename). */
	refresh(force = false): void {
		for (const m of this.manager.getManagedWindows()) this.apply(m, this.scopes.get(m.win) ?? null, force);
		if (force) for (const win of this.scopes.keys()) this.app.workspace.trigger(SCOPE_CHANGE_EVENT, win);
	}

	private apply(m: ManagedWindow, scope: Scope | null, force = false): void {
		for (const leaf of this.manager.explorerLeaves(m)) {
			if (leaf.isDeferred) continue; // not loaded yet: done on the next layout change
			const view = leaf.view;
			if (view instanceof FileTreeView) view.setScope(scope?.folder ?? null);
			else scopeFileExplorer(view, scope?.folder ?? null);
			this.renderBar(m, view, scope, force);
		}
	}

	private renderBar(m: ManagedWindow, view: View, scope: Scope | null, force: boolean): void {
		let bar = this.bars.get(view);
		if (!scope) {
			bar?.remove();
			this.bars.delete(view);
			return;
		}
		const filesEl = view.containerEl.querySelector<HTMLElement>(".nav-files-container");
		if (!filesEl?.parentElement) return;
		if (!bar) {
			bar = view.containerEl.doc.createElement("div");
			bar.className = "mw-scope-bar";
			this.bars.set(view, bar);
		}
		if (bar.nextElementSibling !== filesEl) filesEl.parentElement.insertBefore(bar, filesEl);

		const key = `${scope.folder.path}\n${scope.locked}`;
		if (!force && bar.dataset.key === key) return;
		bar.dataset.key = key;
		bar.empty();
		bar.toggleClass("is-locked", scope.locked);

		const win = m.win;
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
