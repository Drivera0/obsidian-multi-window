import {
	debounce,
	FileView,
	ItemView,
	Keymap,
	Menu,
	Notice,
	setIcon,
	TAbstractFile,
	TFile,
	TFolder,
	ViewStateResult,
	WorkspaceLeaf,
} from "obsidian";
import type MultiWindowPlugin from "./main";
import { confirm, promptText } from "./modals";
import { nameProblem } from "./paths";
import { activeLeaf, leafWindow, VIEW_TYPE_FILE_TREE } from "./windows";

interface FileTreeState extends Record<string, unknown> {
	expanded?: string[];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function byName(a: TAbstractFile, b: TAbstractFile): number {
	const aFolder = a instanceof TFolder;
	const bFolder = b instanceof TFolder;
	if (aFolder !== bFolder) return aFolder ? -1 : 1;
	return collator.compare(a.name, b.name);
}

function joinPath(folder: TFolder, name: string): string {
	return folder.isRoot() ? name : `${folder.path}/${name}`;
}

/**
 * Lightweight file explorer that lives inside one window. The core file
 * explorer can only exist once per workspace, so each window gets one of these.
 * Clicking a file opens it in an editor leaf of the SAME window.
 */
export class FileTreeView extends ItemView {
	navigation = false;

	private expanded = new Set<string>();
	private activePath: string | null = null;
	private treeEl!: HTMLElement;
	/** Folder shown as the top of the tree (folder scoping), or null for the whole vault. */
	private scopeFolder: TFolder | null = null;

	private requestRender = debounce(() => this.render(), 50, true);

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: MultiWindowPlugin,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_FILE_TREE;
	}

	getDisplayText(): string {
		return "Files";
	}

	getIcon(): string {
		return "folder-tree";
	}

	/** Show only `folder` (as the top of the tree), or the whole vault when null. */
	setScope(folder: TFolder | null): void {
		if (this.scopeFolder === folder) return;
		this.scopeFolder = folder;
		this.render();
	}

	private rootFolder(): TFolder {
		return this.scopeFolder ?? this.app.vault.getRoot();
	}

	// ---- state (saved in the workspace layout) ------------------------------

	getState(): Record<string, unknown> {
		const state: FileTreeState = { expanded: [...this.expanded] };
		return { ...super.getState(), ...state };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const s = (state ?? {}) as FileTreeState;
		if (Array.isArray(s.expanded)) this.expanded = new Set(s.expanded);
		await super.setState(state, result);
		this.render();
	}

	// ---- lifecycle ----------------------------------------------------------

	async onOpen(): Promise<void> {
		this.contentEl.addClass("mw-file-tree");
		this.treeEl = this.contentEl.createDiv({ cls: "nav-files-container mw-file-tree-container" });

		// Right-click on empty space: create at the top of the tree.
		this.registerDomEvent(this.treeEl, "contextmenu", (evt) => {
			if (evt.target !== this.treeEl) return;
			evt.preventDefault();
			const menu = new Menu();
			this.addCreateItems(menu, this.rootFolder());
			menu.showAtMouseEvent(evt);
		});

		const { vault, workspace } = this.app;
		this.registerEvent(vault.on("create", () => this.requestRender()));
		this.registerEvent(vault.on("delete", () => this.requestRender()));
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				if (file instanceof TFolder) this.remapExpanded(oldPath, file.path);
				if (this.activePath === oldPath) this.activePath = file.path;
				this.requestRender();
			}),
		);
		this.registerEvent(workspace.on("active-leaf-change", (leaf) => this.onActiveLeafChange(leaf)));
		this.registerEvent(workspace.on("file-open", () => this.onActiveLeafChange(activeLeaf(this.app))));

		this.render();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	// ---- rendering ----------------------------------------------------------

	private render(): void {
		if (!this.treeEl) return;
		const scrollTop = this.contentEl.scrollTop;
		this.treeEl.empty();
		this.renderChildren(this.rootFolder(), this.treeEl);
		this.contentEl.scrollTop = scrollTop;
	}

	private renderChildren(folder: TFolder, parentEl: HTMLElement): void {
		const children = [...folder.children].sort(byName);
		for (const child of children) {
			if (child instanceof TFolder) this.renderFolder(child, parentEl);
			else if (child instanceof TFile) this.renderFile(child, parentEl);
		}
	}

	private renderFolder(folder: TFolder, parentEl: HTMLElement): void {
		const isOpen = this.expanded.has(folder.path);
		const itemEl = parentEl.createDiv({ cls: "tree-item nav-folder" });
		if (!isOpen) itemEl.addClass("is-collapsed");

		const selfEl = itemEl.createDiv({
			cls: "tree-item-self nav-folder-title is-clickable mod-collapsible",
			attr: { "data-path": folder.path },
		});
		const iconEl = selfEl.createDiv({ cls: "tree-item-icon collapse-icon" });
		setIcon(iconEl, "right-triangle");
		if (!isOpen) iconEl.addClass("is-collapsed");
		selfEl.createDiv({ cls: "tree-item-inner nav-folder-title-content", text: folder.name });

		selfEl.addEventListener("click", () => this.toggleFolder(folder));
		selfEl.addEventListener("contextmenu", (evt) => {
			evt.preventDefault();
			this.showFolderMenu(folder, evt);
		});

		if (isOpen) {
			const childrenEl = itemEl.createDiv({ cls: "tree-item-children nav-folder-children" });
			this.renderChildren(folder, childrenEl);
		}
	}

	private renderFile(file: TFile, parentEl: HTMLElement): void {
		const itemEl = parentEl.createDiv({ cls: "tree-item nav-file" });
		const selfEl = itemEl.createDiv({
			cls: "tree-item-self nav-file-title is-clickable",
			attr: { "data-path": file.path },
		});
		if (file.path === this.activePath) selfEl.addClass("is-active");
		selfEl.createDiv({
			cls: "tree-item-inner nav-file-title-content",
			text: file.extension === "md" ? file.basename : file.name,
		});
		if (file.extension !== "md") {
			selfEl.createDiv({ cls: "nav-file-tag", text: file.extension });
		}

		selfEl.addEventListener("click", (evt) => {
			const mod = Keymap.isModEvent(evt);
			void this.plugin.openFileInWindow(file, this.leaf, mod !== false);
		});
		selfEl.addEventListener("auxclick", (evt) => {
			if (evt.button === 1) void this.plugin.openFileInWindow(file, this.leaf, true);
		});
		selfEl.addEventListener("contextmenu", (evt) => {
			evt.preventDefault();
			this.showFileMenu(file, evt);
		});
	}

	private toggleFolder(folder: TFolder): void {
		if (this.expanded.has(folder.path)) this.expanded.delete(folder.path);
		else this.expanded.add(folder.path);
		this.render();
		this.app.workspace.requestSaveLayout();
	}

	private remapExpanded(oldPath: string, newPath: string): void {
		const next = new Set<string>();
		for (const p of this.expanded) {
			if (p === oldPath) next.add(newPath);
			else if (p.startsWith(oldPath + "/")) next.add(newPath + p.slice(oldPath.length));
			else next.add(p);
		}
		this.expanded = next;
	}

	/** Highlight the file shown in the editor leaf this window last focused. */
	private onActiveLeafChange(leaf: WorkspaceLeaf | null): void {
		if (!leaf || leafWindow(leaf) !== leafWindow(this.leaf)) return;
		if (!(leaf.view instanceof FileView)) return;
		const path = leaf.view.file?.path ?? null;
		if (path === this.activePath) return;
		this.activePath = path;
		this.treeEl?.querySelectorAll(".nav-file-title.is-active").forEach((el) => el.removeClass("is-active"));
		if (path) {
			this.treeEl
				?.querySelector(`.nav-file-title[data-path="${CSS.escape(path)}"]`)
				?.addClass("is-active");
		}
	}

	// ---- context menus ------------------------------------------------------

	private showFileMenu(file: TFile, evt: MouseEvent): void {
		const menu = new Menu();
		menu.addItem((i) =>
			i
				.setTitle("Open in new tab")
				.setIcon("file-plus")
				.onClick(() => this.plugin.openFileInWindow(file, this.leaf, true)),
		);
		menu.addSeparator();
		this.addRenameDeleteItems(menu, file);
		this.app.workspace.trigger("file-menu", menu, file, "multi-window-file-tree", this.leaf);
		menu.showAtMouseEvent(evt);
	}

	private showFolderMenu(folder: TFolder, evt: MouseEvent): void {
		const menu = new Menu();
		this.addCreateItems(menu, folder);
		menu.addSeparator();
		this.addRenameDeleteItems(menu, folder);
		this.app.workspace.trigger("file-menu", menu, folder, "multi-window-file-tree", this.leaf);
		menu.showAtMouseEvent(evt);
	}

	private addCreateItems(menu: Menu, folder: TFolder): void {
		menu.addItem((i) =>
			i
				.setTitle("New note")
				.setIcon("edit")
				.onClick(() => this.createNote(folder)),
		);
		menu.addItem((i) =>
			i
				.setTitle("New folder")
				.setIcon("folder-plus")
				.onClick(() => this.createFolder(folder)),
		);
	}

	private addRenameDeleteItems(menu: Menu, file: TAbstractFile): void {
		menu.addItem((i) =>
			i
				.setTitle("Rename...")
				.setIcon("pencil")
				.onClick(() => this.rename(file)),
		);
		menu.addItem((i) => {
			i.setTitle("Delete")
				.setIcon("trash")
				.onClick(() => this.delete(file));
			// `setWarning` exists on recent versions only.
			(i as unknown as { setWarning?: (v: boolean) => void }).setWarning?.(true);
		});
	}

	// ---- file operations (public API only) ----------------------------------

	private uniquePath(folder: TFolder, base: string, ext: string): string {
		const suffix = ext ? `.${ext}` : "";
		let path = joinPath(folder, base + suffix);
		for (let n = 1; this.app.vault.getAbstractFileByPath(path); n++) {
			path = joinPath(folder, `${base} ${n}${suffix}`);
		}
		return path;
	}

	private expand(folder: TFolder): void {
		for (let f: TFolder | null = folder; f && !f.isRoot(); f = f.parent) this.expanded.add(f.path);
	}

	private async createNote(folder: TFolder): Promise<void> {
		const file = await this.app.vault.create(this.uniquePath(folder, "Untitled", "md"), "");
		this.expand(folder);
		this.requestRender();
		await this.plugin.openFileInWindow(file, this.leaf, false);
	}

	private async createFolder(folder: TFolder): Promise<void> {
		const name = await promptText(this.app, "New folder", "Untitled", "Create");
		if (!name) return;
		const problem = nameProblem(name);
		if (problem) return void new Notice(problem);
		const path = joinPath(folder, name);
		if (this.app.vault.getAbstractFileByPath(path)) return void new Notice(`"${name}" already exists here.`);
		try {
			await this.app.vault.createFolder(path);
		} catch (err) {
			return void new Notice(`Could not create the folder: ${errorText(err)}`);
		}
		this.expand(folder);
		this.requestRender();
	}

	private async rename(file: TAbstractFile): Promise<void> {
		// Notes are renamed by their name without ".md" (like Obsidian's own
		// rename), so a dot in the new name ("Lecture 3.5") stays part of it.
		const isNote = file instanceof TFile && file.extension === "md";
		const initial = isNote ? file.basename : file.name;
		let name = await promptText(this.app, "Rename", initial, "Rename");
		if (!name || name === initial) return;
		if (isNote) name = name.replace(/\.md$/i, "") + ".md";
		const problem = nameProblem(name);
		if (problem) return void new Notice(problem);
		const parent = file.parent ?? this.app.vault.getRoot();
		const path = joinPath(parent, name);
		if (path !== file.path && this.app.vault.getAbstractFileByPath(path)) return void new Notice(`"${name}" already exists here.`);
		try {
			await this.app.fileManager.renameFile(file, path);
		} catch (err) {
			new Notice(`Could not rename "${file.name}": ${errorText(err)}`);
		}
	}

	private async delete(file: TAbstractFile): Promise<void> {
		const what = file instanceof TFolder ? "folder and everything in it" : "file";
		const ok = await confirm(this.app, "Delete", `Delete "${file.name}"? This ${what} will be moved to the trash.`);
		if (ok) await this.app.fileManager.trashFile(file);
	}
}

function errorText(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}
