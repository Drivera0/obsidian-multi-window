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
 *  The shapes below describe what we expect to find. Every member is
 *  optional (see `internal()`) and checked before use.
 *
 *  Verified against Obsidian 1.15.1.
 * ============================================================================
 */

import type { App, TAbstractFile, TFile, TFolder, Workspace, WorkspaceItem, WorkspaceLeaf, WorkspaceParent } from "obsidian";

/** Constructors a pop-out window has of its own, so objects made with them belong to that window. */
export interface WindowConstructors {
	DragEvent: typeof DragEvent;
	MutationObserver: typeof MutationObserver;
}

const warned = new Set<string>();

function warnOnce(key: string, err?: unknown): void {
	if (warned.has(key)) return;
	warned.add(key);
	console.warn(`[multi-window] internal API unavailable: ${key}`, err ?? "");
}

/** View `x` as an object that may have the members of `T`, or null if it is not an object. */
function internal<T>(x: unknown): Partial<T> | null {
	return (typeof x === "object" || typeof x === "function") && x !== null ? x : null;
}

/** `x` if it is a DOM element. */
function asElement(x: unknown): HTMLElement | null {
	return typeof x === "object" && x !== null && "classList" in x ? (x as HTMLElement) : null;
}

// ---- layout tree ------------------------------------------------------------

interface ItemInternals {
	children: unknown;
	containerEl: unknown;
	setDimension: (flexGrow: number) => void;
	/** Sidedock width in px. */
	size: unknown;
	/** Tab groups: index of the visible tab. */
	currentTab: unknown;
	selectTab: (leaf: WorkspaceLeaf) => void;
}

/** Children of a split / tab group (`WorkspaceParent.children`). */
export function getChildren(parent: WorkspaceParent | WorkspaceItem | null | undefined): WorkspaceItem[] {
	const children = internal<ItemInternals>(parent)?.children;
	if (Array.isArray(children)) return children as WorkspaceItem[];
	if (parent) warnOnce("WorkspaceParent.children");
	return [];
}

/**
 * A leaf's id (`WorkspaceLeaf.id`). Obsidian saves it in the layout and
 * restores it after a restart; `workspace.getLeafById(id)` is public API.
 */
export function getLeafId(leaf: WorkspaceLeaf): string | null {
	const id = internal<{ id: unknown }>(leaf)?.id;
	if (typeof id === "string" && id) return id;
	warnOnce("WorkspaceLeaf.id");
	return null;
}

/** DOM element of any workspace item (`WorkspaceItem.containerEl`). */
export function getItemEl(item: WorkspaceItem | null | undefined): HTMLElement | null {
	const el = asElement(internal<ItemInternals>(item)?.containerEl);
	if (!el && item) warnOnce("WorkspaceItem.containerEl");
	return el;
}

/**
 * Set the relative size (flex-grow) of a split child. Obsidian uses
 * `WorkspaceItem.setDimension(n)`, which is also saved in the layout.
 * Fallback: set flex-grow on the element (visual only, not saved).
 */
export function setItemSize(item: WorkspaceItem, flexGrow: number): boolean {
	try {
		const it = internal<ItemInternals>(item);
		if (typeof it?.setDimension === "function") {
			it.setDimension(flexGrow);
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
		const tabs = internal<ItemInternals>(leaf.parent);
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
	const i = internal<ItemInternals>(tabs)?.currentTab;
	return typeof i === "number" ? i : 0;
}

interface WorkspaceInternals {
	createLeafInTabGroup: (tabs: WorkspaceParent) => WorkspaceLeaf;
	leftRibbon: { items?: unknown; ribbonItemsEl?: unknown };
}

/**
 * Add a new leaf as a tab in the same tab group as `sibling`.
 * Uses `Workspace.createLeafInTabGroup(tabs)`; falls back to the public
 * `getLeaf("tab")` after activating the sibling (which targets its group).
 */
export function createTabNextTo(workspace: Workspace, sibling: WorkspaceLeaf): WorkspaceLeaf {
	try {
		const ws = internal<WorkspaceInternals>(workspace);
		if (typeof ws?.createLeafInTabGroup === "function") return ws.createLeafInTabGroup(sibling.parent);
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

function isVisibleRibbonItem(x: unknown): x is RibbonItem {
	const i = internal<RibbonItem & { hidden: boolean; buttonEl: unknown }>(x);
	return !!i && !i.hidden && !!i.buttonEl && typeof i.callback === "function" && typeof i.icon === "string";
}

/** Visible items of the main window's left ribbon (`workspace.leftRibbon.items`). */
export function getRibbonItems(workspace: Workspace): RibbonItem[] | null {
	try {
		const items = internal<WorkspaceInternals>(workspace)?.leftRibbon?.items;
		if (!Array.isArray(items)) {
			warnOnce("Workspace.leftRibbon.items");
			return null;
		}
		return (items as unknown[]).filter(isVisibleRibbonItem);
	} catch (err) {
		warnOnce("Workspace.leftRibbon.items", err);
		return null;
	}
}

/** Element holding the main ribbon's buttons, to watch for changes. */
export function getRibbonItemsEl(workspace: Workspace): HTMLElement | null {
	return asElement(internal<WorkspaceInternals>(workspace)?.leftRibbon?.ribbonItemsEl);
}

// ---- app ----------------------------------------------------------------------

interface AppInternals {
	statusBar: { containerEl?: unknown };
	commands: { executeCommandById?: (id: string) => unknown };
	setting: { open?: () => void };
	openHelp: () => void;
	openVaultChooser: () => void;
	showInFolder: (path: string) => void;
	plugins: { getPlugin?: (id: string) => unknown };
}

// ---- status bar -------------------------------------------------------------------

/** The main window's status bar element (`app.statusBar.containerEl`). */
export function getStatusBarEl(app: App): HTMLElement | null {
	const el = asElement(internal<AppInternals>(app)?.statusBar?.containerEl);
	if (el) return el;
	const found = document.body.querySelector<HTMLElement>(":scope > .status-bar");
	if (!found) warnOnce("App.statusBar");
	return found;
}

// ---- sidebars -------------------------------------------------------------------

/** Width in CSS px of one of the main window's sidebars, collapsed or not. */
export function getSidedockWidth(dock: WorkspaceItem | null | undefined): number | null {
	try {
		const size = internal<ItemInternals>(dock)?.size;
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
		internal<AppInternals>(app)?.commands?.executeCommandById?.(id);
	} catch (err) {
		warnOnce(`command ${id}`, err);
	}
}

export function openSettings(app: App): void {
	const setting = internal<AppInternals>(app)?.setting;
	if (typeof setting?.open === "function") setting.open();
	else runCommand(app, "app:open-settings");
}

export function openHelp(app: App): void {
	const a = internal<AppInternals>(app);
	if (typeof a?.openHelp === "function") a.openHelp();
	else runCommand(app, "app:open-help");
}

export function openVaultChooser(app: App): void {
	const a = internal<AppInternals>(app);
	if (typeof a?.openVaultChooser === "function") a.openVaultChooser();
	else runCommand(app, "app:open-vault");
}

/** Reveal the vault folder in the system file manager. */
export function showVaultInFolder(app: App): boolean {
	const a = internal<AppInternals>(app);
	if (typeof a?.showInFolder !== "function") {
		warnOnce("App.showInFolder");
		return false;
	}
	a.showInFolder("");
	return true;
}

interface IpcRenderer {
	sendSync: (channel: string, ...args: unknown[]) => unknown;
}

function ipc(): IpcRenderer | null {
	const r = internal<IpcRenderer>(internal<{ electron: { ipcRenderer?: unknown } }>(window)?.electron?.ipcRenderer);
	return typeof r?.sendSync === "function" ? (r as IpcRenderer) : null;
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
		const list = r.sendSync("vault-list") as Record<string, { path?: unknown } | null> | null;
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
	const m = internal<{ setParentElement: (el: HTMLElement) => unknown }>(menu);
	if (typeof m?.setParentElement === "function") m.setParentElement(el);
	else warnOnce("Menu.setParentElement");
}

// ---- file explorer scoping ------------------------------------------------------

interface ExplorerItem {
	el?: HTMLElement;
	titleEl?: HTMLElement;
	selfEl?: HTMLElement;
	file?: TAbstractFile;
}

interface ExplorerInternals {
	getSortedFolderItems: (folder: TFolder) => unknown;
	createAbstractFile: (type: string, parent: TFolder | null, ...rest: unknown[]) => unknown;
	sort: () => void;
	navFileContainerEl: HTMLElement;
	fileItems: Record<string, ExplorerItem | undefined>;
	ready: boolean;
}

/** The core file explorer view's internals, or null if they are not what we expect. */
function asExplorer(view: unknown): ExplorerInternals | null {
	const v = internal<ExplorerInternals>(view);
	if (
		typeof v?.getSortedFolderItems !== "function" ||
		typeof v.createAbstractFile !== "function" ||
		typeof v.sort !== "function" ||
		!asElement(v.navFileContainerEl) ||
		typeof v.fileItems !== "object"
	) {
		return null;
	}
	return v as ExplorerInternals;
}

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
	try {
		const v = asExplorer(view);
		if (!v) {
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
		v.navFileContainerEl.toggleClass("mw-scoped", !!folder);
		if (v.ready) v.sort();
		return true;
	} catch (err) {
		warnOnce("file explorer scope", err);
		return false;
	}
}

function patchExplorer(v: ExplorerInternals): ScopePatch {
	const patch: ScopePatch = { folder: null, undo: () => undefined };
	const undos: (() => void)[] = [];

	const wrap = <K extends "getSortedFolderItems" | "createAbstractFile">(
		name: K,
		make: (original: ExplorerInternals[K]) => ExplorerInternals[K],
	) => {
		const hadOwn = Object.prototype.hasOwnProperty.call(v, name);
		const original = v[name];
		const wrapped = make(original);
		v[name] = wrapped;
		undos.push(() => {
			if (v[name] !== wrapped) return; // someone wrapped us: leave theirs alone
			if (hadOwn) v[name] = original;
			else Reflect.deleteProperty(v, name);
		});
	};

	wrap(
		"getSortedFolderItems",
		(original) =>
			function (this: unknown, folder: TFolder) {
				return original.call(this, patch.folder && folder?.isRoot() ? patch.folder : folder);
			},
	);
	wrap(
		"createAbstractFile",
		(original) =>
			function (this: unknown, type: string, parent: TFolder | null, ...rest: unknown[]) {
				const scope = patch.folder;
				const target = scope && !isInside(parent, scope) ? scope : parent;
				return original.call(this, type, target, ...rest);
			},
	);

	// Drops on the empty space under the tree are handled by a listener on the
	// container that moves files to the vault root. Run first (capture), and
	// hand those drops to the scoped folder's own drop handler instead.
	const containerEl = v.navFileContainerEl;
	const forward = (evt: DragEvent) => {
		const scope = patch.folder;
		if (!scope) return;
		const target = evt.target as HTMLElement | null;
		if (target && target !== containerEl && target.closest(".tree-item.nav-folder")) return; // a folder takes it
		const folderEl = v.fileItems[scope.path]?.el;
		if (!folderEl) return;
		// Create the copy with the explorer's own window's DragEvent.
		const Ctor = (containerEl.win as unknown as WindowConstructors).DragEvent;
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

interface FollowingView {
	file: TFile | null;
	loadFile: (file: TFile | null) => unknown;
}

type BoundGetter = (this: unknown) => boolean;

const followPatches = new WeakMap<object, { originalBound: (view: object) => boolean; undo: () => void }>();

/** The `isLeafBoundToFile` getter of a view's class, if it has one. */
function boundGetter(view: object): BoundGetter | null {
	for (let proto: unknown = Object.getPrototypeOf(view); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
		const desc = Object.getOwnPropertyDescriptor(proto, "isLeafBoundToFile");
		if (!desc) continue;
		const get = Reflect.get(desc, "get") as unknown;
		return typeof get === "function" ? (get as BoundGetter) : null;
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
	const v = internal<FollowingView>(view);
	if (!v) return false;
	if (followPatches.has(v)) return true;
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
			undo: () => Reflect.deleteProperty(v, "isLeafBoundToFile"),
		});
		return true;
	} catch (err) {
		warnOnce("View.isLeafBoundToFile", err);
		return false;
	}
}

/** Undo `followOwnWindow` for a view. */
export function unfollowOwnWindow(view: object): void {
	const patch = followPatches.get(view);
	if (!patch) return;
	patch.undo();
	followPatches.delete(view);
}

/**
 * Show `file` (or nothing) in a view patched by `followOwnWindow`, the way it
 * would have loaded it on `file-open`. Skips pinned or linked views.
 */
export function showFileInView(view: object, file: TFile | null): void {
	const v = internal<FollowingView>(view);
	const patch = followPatches.get(view);
	if (!v || !patch || patch.originalBound(view) || v.file === file || typeof v.loadFile !== "function") return;
	try {
		Promise.resolve(v.loadFile(file)).catch((err: unknown) => warnOnce("View.loadFile", err));
	} catch (err) {
		warnOnce("View.loadFile", err);
	}
}

// ---- other plugins ------------------------------------------------------------

interface IconizeRule {
	rule: string;
	icon?: string;
	color?: string;
	order?: number;
	for?: "everything" | "files" | "folders";
	useFilePath?: boolean;
}

interface IconizeInternals {
	/** Iconize 2.14.x: a Set of explorer views it has decorated. */
	registeredFileExplorers: Set<unknown>;
	handleChangeLayout: () => void;
	api: { setIconForNode?: (icon: string, node: HTMLElement, color?: string) => void };
	getSettings: () => { rules?: unknown } | undefined;
	getIconNameFromPath: (path: string) => unknown;
}

function isIconizeRule(x: unknown): x is IconizeRule {
	return typeof internal<IconizeRule>(x)?.rule === "string";
}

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
		const iconize = internal<IconizeInternals>(internal<AppInternals>(app)?.plugins?.getPlugin?.("obsidian-icon-folder"));
		if (!iconize) return false;
		const registered = iconize.registeredFileExplorers;
		if (!(registered instanceof Set) || typeof iconize.handleChangeLayout !== "function") {
			warnOnce("Iconize.registeredFileExplorers / handleChangeLayout");
			return false;
		}
		for (const leaf of explorerLeaves) registered.delete(leaf.view);
		// Iconize never forgets explorers of closed windows and re-checks every
		// file in each of them on every layout change. Drop the dead ones.
		for (const view of [...registered]) {
			const el = asElement(internal<{ containerEl: unknown }>(view)?.containerEl);
			if (el && !el.isConnected) registered.delete(view);
		}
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
function applyIconizeRules(iconize: Partial<IconizeInternals>, explorerLeaves: WorkspaceLeaf[]): void {
	const api = iconize.api;
	const rules = typeof iconize.getSettings === "function" ? iconize.getSettings()?.rules : undefined;
	if (typeof api?.setIconForNode !== "function" || !Array.isArray(rules)) {
		warnOnce("Iconize api.setIconForNode / settings.rules");
		return;
	}
	const sorted = (rules as unknown[]).filter(isIconizeRule).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
	const matches = (rule: IconizeRule, path: string, isFolder: boolean): boolean => {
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
		const items = internal<ExplorerInternals>(leaf.view)?.fileItems;
		if (!items || typeof items !== "object") continue;
		for (const [path, item] of Object.entries(items)) {
			const titleEl = item?.titleEl ?? item?.selfEl;
			if (!titleEl || titleEl.querySelector(".iconize-icon")) continue;
			// Has its own icon: Iconize draws it.
			if (typeof iconize.getIconNameFromPath === "function" && iconize.getIconNameFromPath(path)) continue;
			const isFolder = Array.isArray(internal<{ children: unknown }>(item?.file)?.children);
			const rule = sorted.find((r) => matches(r, path, isFolder));
			if (!rule?.icon) continue;
			const contentEl = titleEl.querySelector(".nav-folder-title-content, .nav-file-title-content");
			if (!contentEl) continue;
			const iconEl = titleEl.createDiv({ cls: "iconize-icon", attr: { "data-icon": rule.icon } });
			api.setIconForNode(rule.icon, iconEl, rule.color);
			titleEl.insertBefore(iconEl, contentEl);
		}
	}
}

// ---- method wrapping ----------------------------------------------------------

type GetLeaf = (this: unknown, ...args: unknown[]) => WorkspaceLeaf;

/**
 * Run `before(args)` every time `workspace.getLeaf(...)` is called. Returns an
 * uninstaller. `getLeaf` itself is public; replacing it on the instance is the
 * internal part. If another plugin wraps it later, we only unwrap our layer.
 */
export function beforeGetLeaf(workspace: Workspace, before: (args: unknown[]) => void): () => void {
	const ws = workspace as unknown as { getLeaf: GetLeaf };
	const original = ws.getLeaf;
	if (typeof original !== "function") {
		warnOnce("Workspace.getLeaf");
		return () => undefined;
	}
	const wrapped: GetLeaf = function (this: unknown, ...args: unknown[]) {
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
