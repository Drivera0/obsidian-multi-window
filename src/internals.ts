/*
 * ============================================================================
 *  UNDOCUMENTED OBSIDIAN INTERNALS
 * ============================================================================
 *  Everything in this module touches APIs that are NOT part of the public
 *  obsidian.d.ts. Every function:
 *    - checks at runtime that the internal it needs exists,
 *    - never throws (errors are caught and logged once),
 *    - returns a neutral value (null / false / []) when the internal is
 *      missing, so the caller can fall back to public-API behaviour.
 *  If an Obsidian update breaks something here, the feature degrades instead
 *  of the plugin crashing. Keep ALL internal access in this file.
 *
 *  Verified against Obsidian 1.15.1.
 * ============================================================================
 */

import type { App, TAbstractFile, TFile, TFolder, Workspace, WorkspaceItem, WorkspaceLeaf, WorkspaceParent } from "obsidian";

/* eslint-disable @typescript-eslint/no-explicit-any */

const warned = new Set<string>();

function warnOnce(key: string, err?: unknown): void {
	if (warned.has(key)) return;
	warned.add(key);
	console.warn(`[multi-window] internal API unavailable: ${key}`, err ?? "");
}

// ---- layout tree ------------------------------------------------------------

/** Children of a split / tab group (`WorkspaceParent.children`). */
export function getChildren(parent: WorkspaceParent | WorkspaceItem | null | undefined): WorkspaceItem[] {
	const children = (parent as any)?.children;
	if (Array.isArray(children)) return children;
	if (parent) warnOnce("WorkspaceParent.children");
	return [];
}

/**
 * A leaf's id (`WorkspaceLeaf.id`). Obsidian saves it in the layout and
 * restores it after a restart; `workspace.getLeafById(id)` is public API.
 */
export function getLeafId(leaf: WorkspaceLeaf): string | null {
	const id = (leaf as any)?.id;
	if (typeof id === "string" && id) return id;
	warnOnce("WorkspaceLeaf.id");
	return null;
}

/** DOM element of any workspace item (`WorkspaceItem.containerEl`). */
export function getItemEl(item: WorkspaceItem | null | undefined): HTMLElement | null {
	const el = (item as any)?.containerEl;
	if (el && typeof el === "object" && "classList" in el) return el as HTMLElement;
	if (item) warnOnce("WorkspaceItem.containerEl");
	return null;
}

/**
 * Set the relative size (flex-grow) of a split child. Obsidian uses
 * `WorkspaceItem.setDimension(n)`, which is also saved in the layout.
 * Fallback: set flex-grow on the element (visual only, not saved).
 */
export function setItemSize(item: WorkspaceItem, flexGrow: number): boolean {
	try {
		const anyItem = item as any;
		if (typeof anyItem.setDimension === "function") {
			anyItem.setDimension(flexGrow);
			return true;
		}
		warnOnce("WorkspaceItem.setDimension");
		const el = getItemEl(item);
		if (el) el.style.flexGrow = String(flexGrow);
	} catch (err) {
		warnOnce("WorkspaceItem.setDimension", err);
	}
	return false;
}

/** Make `leaf` the visible tab of its tab group without focusing it. */
export function selectTab(leaf: WorkspaceLeaf): boolean {
	try {
		const tabs = leaf.parent as any;
		if (typeof tabs?.selectTab === "function") {
			tabs.selectTab(leaf);
			return true;
		}
		warnOnce("WorkspaceTabs.selectTab");
	} catch (err) {
		warnOnce("WorkspaceTabs.selectTab", err);
	}
	return false;
}

/** Index of the visible tab in a tab group (`WorkspaceTabs.currentTab`). */
export function getCurrentTabIndex(tabs: WorkspaceParent): number {
	const i = (tabs as any)?.currentTab;
	return typeof i === "number" ? i : 0;
}

/**
 * Add a new leaf as a tab in the same tab group as `sibling`.
 * Uses `Workspace.createLeafInTabGroup(tabs)`; falls back to the public
 * `getLeaf("tab")` after activating the sibling (which targets its group).
 */
export function createTabNextTo(workspace: Workspace, sibling: WorkspaceLeaf): WorkspaceLeaf {
	try {
		const ws = workspace as any;
		if (typeof ws.createLeafInTabGroup === "function") {
			return ws.createLeafInTabGroup(sibling.parent) as WorkspaceLeaf;
		}
		warnOnce("Workspace.createLeafInTabGroup");
	} catch (err) {
		warnOnce("Workspace.createLeafInTabGroup", err);
	}
	workspace.setActiveLeaf(sibling, { focus: false });
	return workspace.getLeaf("tab");
}

// ---- ribbon -----------------------------------------------------------------

export interface RibbonItem {
	id: string;
	icon: string;
	title: string;
	callback: (evt: MouseEvent) => unknown;
}

/** Visible items of the main window's left ribbon (`workspace.leftRibbon.items`). */
export function getRibbonItems(workspace: Workspace): RibbonItem[] | null {
	try {
		const items = (workspace as any).leftRibbon?.items;
		if (!Array.isArray(items)) {
			warnOnce("Workspace.leftRibbon.items");
			return null;
		}
		return items.filter(
			(i: any) => i && !i.hidden && i.buttonEl && typeof i.callback === "function" && typeof i.icon === "string",
		);
	} catch (err) {
		warnOnce("Workspace.leftRibbon.items", err);
		return null;
	}
}

/** Element holding the main ribbon's buttons, to watch for changes. */
export function getRibbonItemsEl(workspace: Workspace): HTMLElement | null {
	const el = (workspace as any).leftRibbon?.ribbonItemsEl;
	return el && "classList" in el ? (el as HTMLElement) : null;
}

// ---- status bar -------------------------------------------------------------------

/** The main window's status bar element (`app.statusBar.containerEl`). */
export function getStatusBarEl(app: App): HTMLElement | null {
	const el = (app as any).statusBar?.containerEl;
	if (el && "classList" in el) return el as HTMLElement;
	const found = document.body.querySelector<HTMLElement>(":scope > .status-bar");
	if (!found) warnOnce("App.statusBar");
	return found;
}

// ---- sidebars -------------------------------------------------------------------

/** Width in CSS px of one of the main window's sidebars, collapsed or not. */
export function getSidedockWidth(dock: WorkspaceItem | null | undefined): number | null {
	try {
		const size = (dock as any)?.size;
		if (typeof size === "number" && size > 0) return size;
		const width = getItemEl(dock)?.offsetWidth;
		if (width) return width;
		warnOnce("WorkspaceSidedock.size");
	} catch (err) {
		warnOnce("WorkspaceSidedock.size", err);
	}
	return null;
}

// ---- app actions used by the vault profile ---------------------------------------

function runCommand(app: App, id: string): void {
	try {
		(app as any).commands?.executeCommandById?.(id);
	} catch (err) {
		warnOnce(`command ${id}`, err);
	}
}

export function openSettings(app: App): void {
	const setting = (app as any).setting;
	if (typeof setting?.open === "function") setting.open();
	else runCommand(app, "app:open-settings");
}

export function openHelp(app: App): void {
	if (typeof (app as any).openHelp === "function") (app as any).openHelp();
	else runCommand(app, "app:open-help");
}

export function openVaultChooser(app: App): void {
	if (typeof (app as any).openVaultChooser === "function") (app as any).openVaultChooser();
	else runCommand(app, "app:open-vault");
}

/** Reveal the vault folder in the system file manager. */
export function showVaultInFolder(app: App): boolean {
	if (typeof (app as any).showInFolder !== "function") {
		warnOnce("App.showInFolder");
		return false;
	}
	(app as any).showInFolder("");
	return true;
}

function ipc(): { sendSync: (channel: string, ...args: unknown[]) => unknown } | null {
	const r = (window as any).electron?.ipcRenderer;
	return typeof r?.sendSync === "function" ? r : null;
}

/** Vaults known to Obsidian (the same list as the main window's vault switcher). */
export function getVaultList(): { current: string | null; paths: string[] } | null {
	try {
		const r = ipc();
		if (!r) {
			warnOnce("electron.ipcRenderer");
			return null;
		}
		const current = (r.sendSync("vault") as { path?: string } | null)?.path ?? null;
		const list = r.sendSync("vault-list") as Record<string, { path: string }> | null;
		const paths = Object.values(list ?? {})
			.map((v) => v?.path)
			.filter((p): p is string => typeof p === "string");
		return { current, paths };
	} catch (err) {
		warnOnce("vault-list", err);
		return null;
	}
}

/** Open a vault the way the vault switcher does. Returns an error message on failure. */
export function openVault(path: string): string | null {
	try {
		const r = ipc();
		if (!r) return "Obsidian's vault switcher is not available.";
		const result = r.sendSync("vault-open", path, false);
		return result === true ? null : String(result);
	} catch (err) {
		return String(err);
	}
}

/**
 * Tie a menu to the element that opened it (`Menu.setParentElement`), so the
 * element shows as pressed while the menu is open, like Obsidian's own menus.
 */
export function setMenuParent(menu: unknown, el: HTMLElement): void {
	const m = menu as any;
	if (typeof m?.setParentElement === "function") m.setParentElement(el);
	else warnOnce("Menu.setParentElement");
}

// ---- file explorer scoping ------------------------------------------------------

interface ScopePatch {
	folder: TFolder | null;
	undo: () => void;
}

const scopePatches = new WeakMap<object, ScopePatch>();

/** Is `file` the folder `scope` or inside it? */
function isInside(file: TAbstractFile | null | undefined, scope: TFolder): boolean {
	for (let f: TAbstractFile | null | undefined = file; f; f = f.parent) if (f === scope) return true;
	return false;
}

/**
 * Show only `folder` in a core file explorer view, as if it were the vault
 * root, or the whole vault again when `folder` is null. Returns false if the
 * explorer's internals are not what we expect (then nothing is changed).
 *
 * The core explorer fills its top level from `getSortedFolderItems(root)`;
 * we hand it the scoped folder instead, so Obsidian's own tree code keeps
 * doing everything else (expand, rename, drag, search, sort). Three more
 * places use the vault root directly and are pointed at the folder too:
 * - New note / New folder (header buttons and the empty-space menu) create
 *   inside the folder (`createAbstractFile`).
 * - Dropping files on the empty space under the tree moves them into the
 *   folder instead of the vault root.
 */
export function scopeFileExplorer(view: unknown, folder: TFolder | null): boolean {
	const v = view as any;
	try {
		if (
			typeof v?.getSortedFolderItems !== "function" ||
			typeof v.createAbstractFile !== "function" ||
			typeof v.sort !== "function" ||
			!v.navFileContainerEl ||
			!v.fileItems
		) {
			warnOnce("FileExplorerView.getSortedFolderItems / createAbstractFile / sort");
			return false;
		}
		let patch = scopePatches.get(v);
		if ((patch?.folder ?? null) === folder) return true; // unchanged: skip the re-sort
		if (!patch) patch = patchExplorer(v);
		patch.folder = folder;
		if (!folder) {
			patch.undo();
			scopePatches.delete(v);
		}
		(v.navFileContainerEl as HTMLElement).toggleClass("mw-scoped", !!folder);
		if (v.ready) v.sort();
		return true;
	} catch (err) {
		warnOnce("file explorer scope", err);
		return false;
	}
}

function patchExplorer(v: any): ScopePatch {
	const patch: ScopePatch = { folder: null, undo: () => undefined };
	const undos: (() => void)[] = [];

	const wrap = (name: string, make: (original: any) => any) => {
		const hadOwn = Object.prototype.hasOwnProperty.call(v, name);
		const original = v[name];
		const wrapped = make(original);
		v[name] = wrapped;
		undos.push(() => {
			if (v[name] !== wrapped) return; // someone wrapped us: leave theirs alone
			if (hadOwn) v[name] = original;
			else delete v[name];
		});
	};

	wrap("getSortedFolderItems", (original) =>
		function (this: unknown, folder: TFolder) {
			return original.call(this, patch.folder && folder?.isRoot?.() ? patch.folder : folder);
		},
	);
	wrap("createAbstractFile", (original) =>
		function (this: unknown, type: string, parent: TFolder | null, ...rest: unknown[]) {
			const scope = patch.folder;
			const target = scope && !isInside(parent, scope) ? scope : parent;
			return original.call(this, type, target, ...rest);
		},
	);

	// Drops on the empty space under the tree are handled by a listener on the
	// container that moves files to the vault root. Run first (capture), and
	// hand those drops to the scoped folder's own drop handler instead.
	const containerEl = v.navFileContainerEl as HTMLElement;
	const forward = (evt: DragEvent) => {
		const scope = patch.folder;
		if (!scope) return;
		const target = evt.target as HTMLElement | null;
		if (target && target !== containerEl && target.closest(".tree-item.nav-folder")) return; // a folder takes it
		const folderEl: HTMLElement | undefined = v.fileItems[scope.path]?.el;
		if (!folderEl) return;
		const Ctor = (containerEl.win as any).DragEvent as typeof DragEvent;
		const copy = new Ctor(evt.type, {
			dataTransfer: evt.dataTransfer,
			bubbles: false,
			cancelable: true,
			clientX: evt.clientX,
			clientY: evt.clientY,
			ctrlKey: evt.ctrlKey,
			shiftKey: evt.shiftKey,
			altKey: evt.altKey,
			metaKey: evt.metaKey,
		});
		folderEl.dispatchEvent(copy);
		if (copy.defaultPrevented) evt.preventDefault();
		evt.stopImmediatePropagation();
	};
	for (const type of ["dragenter", "dragover", "drop"] as const) {
		containerEl.addEventListener(type, forward, true);
		undos.push(() => containerEl.removeEventListener(type, forward, true));
	}

	patch.undo = () => undos.forEach((u) => u());
	scopePatches.set(v, patch);
	return patch;
}

// ---- sidebar views that follow the active note -------------------------------------

const followPatches = new WeakMap<object, { originalBound: (view: any) => boolean; undo: () => void }>();

/** The `isLeafBoundToFile` getter of a view's class, if it has one. */
function boundGetter(view: any): ((this: unknown) => boolean) | null {
	for (let proto = Object.getPrototypeOf(view); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
		const desc = Object.getOwnPropertyDescriptor(proto, "isLeafBoundToFile");
		if (desc) return typeof desc.get === "function" ? desc.get : null;
	}
	return null;
}

/**
 * Outline, backlinks, outgoing links, local graph and similar views load
 * whatever note is opened anywhere in the app, unless their leaf is pinned
 * or linked (`isLeafBoundToFile`). Make one such view also ignore notes
 * opened while `isForeign()` is true (another window is active), so it
 * follows only its own window. Returns false if `view` is not that kind of
 * view. Pinned and linked views keep working as before.
 */
export function followOwnWindow(view: unknown, isForeign: () => boolean): boolean {
	const v = view as any;
	if (!v || followPatches.has(v)) return !!v;
	try {
		const getter = boundGetter(v);
		if (!getter || typeof v.loadFile !== "function") return false;
		Object.defineProperty(v, "isLeafBoundToFile", {
			configurable: true,
			get(this: unknown) {
				return getter.call(this) || isForeign();
			},
		});
		followPatches.set(v, {
			originalBound: (x) => !!getter.call(x),
			undo: () => delete v.isLeafBoundToFile,
		});
		return true;
	} catch (err) {
		warnOnce("View.isLeafBoundToFile", err);
		return false;
	}
}

/** Undo `followOwnWindow` for a view. */
export function unfollowOwnWindow(view: unknown): void {
	const patch = followPatches.get(view as object);
	if (!patch) return;
	patch.undo();
	followPatches.delete(view as object);
}

/**
 * Show `file` (or nothing) in a view patched by `followOwnWindow`, the way it
 * would have loaded it on `file-open`. Skips pinned or linked views.
 */
export function showFileInView(view: unknown, file: TFile | null): void {
	const v = view as any;
	const patch = followPatches.get(v);
	if (!patch || patch.originalBound(v) || v.file === file) return;
	try {
		void v.loadFile(file);
	} catch (err) {
		warnOnce("View.loadFile", err);
	}
}

// ---- other plugins ------------------------------------------------------------

/**
 * Iconize (id "obsidian-icon-folder") decorates each file explorer once, the
 * first time it sees it on a layout change, and caches it in
 * `registeredFileExplorers` (a Set). A pop-out explorer can be seen before it has
 * settled, so its nested icons never appear. Drop our explorers from that
 * cache and ask Iconize to run its layout pass again. Returns false if
 * Iconize is not installed or its internals changed.
 */
export function reapplyIconize(app: App, explorerLeaves: WorkspaceLeaf[]): boolean {
	try {
		const iconize = (app as any).plugins?.getPlugin?.("obsidian-icon-folder");
		if (!iconize) return false;
		// Iconize 2.14.x uses a Set; accept any Set-like cache with delete().
		const registered = iconize.registeredFileExplorers;
		if (typeof registered?.delete !== "function" || typeof iconize.handleChangeLayout !== "function") {
			warnOnce("Iconize.registeredFileExplorers / handleChangeLayout");
			return false;
		}
		for (const leaf of explorerLeaves) registered.delete(leaf.view);
		// Iconize never forgets explorers of closed windows and re-checks every
		// file in each of them on every layout change. Drop the dead ones.
		for (const view of [...registered]) if (view?.containerEl && !view.containerEl.isConnected) registered.delete(view);
		iconize.handleChangeLayout();
		applyIconizeRules(iconize, explorerLeaves);
		return true;
	} catch (err) {
		warnOnce("Iconize refresh", err);
		return false;
	}
}

/**
 * Iconize's own custom-rule pass checks each file on disk one at a time, for
 * every rule and every explorer, so in a new window it can take minutes to
 * hours. Apply the rules to our explorers directly: same matching as Iconize
 * (first rule by order wins, name or full path, regex or plain text), drawn
 * with Iconize's public `api.setIconForNode`, in the same element Iconize uses.
 */
function applyIconizeRules(iconize: any, explorerLeaves: WorkspaceLeaf[]): void {
	const api = iconize.api;
	const rules = iconize.getSettings?.()?.rules;
	if (typeof api?.setIconForNode !== "function" || !Array.isArray(rules)) {
		warnOnce("Iconize api.setIconForNode / settings.rules");
		return;
	}
	const sorted = [...rules].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));
	const matches = (rule: any, path: string, isFolder: boolean): boolean => {
		const type = rule.for ?? "everything";
		if (type === "files" && isFolder) return false;
		if (type === "folders" && !isFolder) return false;
		const target = rule.useFilePath ? path : (path.split("/").pop() ?? path);
		try {
			return new RegExp(rule.rule).test(target);
		} catch {
			return target.includes(rule.rule);
		}
	};
	for (const leaf of explorerLeaves) {
		const items = (leaf.view as any)?.fileItems as Record<string, any> | undefined;
		if (!items) continue;
		for (const [path, item] of Object.entries(items)) {
			const titleEl: HTMLElement | undefined = item?.titleEl ?? item?.selfEl;
			if (!titleEl || titleEl.querySelector(".iconize-icon")) continue;
			if (iconize.getIconNameFromPath?.(path)) continue; // has its own icon: Iconize draws it
			const isFolder = Array.isArray(item.file?.children);
			const rule = sorted.find((r: any) => matches(r, path, isFolder));
			if (!rule?.icon) continue;
			const contentEl = titleEl.querySelector(".nav-folder-title-content, .nav-file-title-content");
			if (!contentEl) continue;
			const iconEl = titleEl.doc.createElement("div");
			iconEl.setAttribute("data-icon", rule.icon);
			iconEl.classList.add("iconize-icon");
			api.setIconForNode(rule.icon, iconEl, rule.color);
			titleEl.insertBefore(iconEl, contentEl);
		}
	}
}

// ---- method wrapping ----------------------------------------------------------

/**
 * Run `before(args)` every time `workspace.getLeaf(...)` is called. Returns an
 * uninstaller. `getLeaf` itself is public; replacing it on the instance is the
 * internal part. If another plugin wraps it later, we only unwrap our layer.
 */
export function beforeGetLeaf(workspace: Workspace, before: (args: unknown[]) => void): () => void {
	const ws = workspace as any;
	const original = ws.getLeaf;
	if (typeof original !== "function") {
		warnOnce("Workspace.getLeaf");
		return () => undefined;
	}
	const wrapped = function (this: unknown, ...args: unknown[]) {
		try {
			before(args);
		} catch (err) {
			warnOnce("getLeaf hook", err);
		}
		return original.apply(this, args);
	};
	ws.getLeaf = wrapped;
	return () => {
		if (ws.getLeaf === wrapped) ws.getLeaf = original;
	};
}
