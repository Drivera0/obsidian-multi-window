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

/**
 * Call an internal app action. If it is missing or throws (its signature
 * changed), warn once and fall back to the command that does the same.
 */
function callOrRun(app: App, key: string, call: (() => unknown) | null, command: string): void {
	if (!call) return runCommand(app, command);
	try {
		void Promise.resolve(call()).catch((err) => warnOnce(key, err));
	} catch (err) {
		warnOnce(key, err);
		runCommand(app, command);
	}
}

export function openSettings(app: App): void {
	const setting = internal<AppInternals>(app)?.setting;
	callOrRun(app, "App.setting.open", typeof setting?.open === "function" ? () => setting.open?.() : null, "app:open-settings");
}

export function openHelp(app: App): void {
	const a = internal<AppInternals>(app);
	callOrRun(app, "App.openHelp", typeof a?.openHelp === "function" ? () => a.openHelp?.() : null, "app:open-help");
}

export function openVaultChooser(app: App): void {
	const a = internal<AppInternals>(app);
	callOrRun(app, "App.openVaultChooser", typeof a?.openVaultChooser === "function" ? () => a.openVaultChooser?.() : null, "app:open-vault");
}

/** Reveal the vault folder in the system file manager. */
export function showVaultInFolder(app: App): boolean {
	const a = internal<AppInternals>(app);
	if (typeof a?.showInFolder !== "function") {
		warnOnce("App.showInFolder");
		return false;
	}
	try {
		void Promise.resolve(a.showInFolder("")).catch((err) => warnOnce("App.showInFolder", err));
		return true;
	} catch (err) {
		warnOnce("App.showInFolder", err);
		return false;
	}
}

/**
 * Tie a menu to the element that opened it (`Menu.setParentElement`), so the
 * element shows as pressed while the menu is open, like Obsidian's own menus.
 */
export function setMenuParent(menu: unknown, el: HTMLElement): void {
	const m = internal<{ setParentElement: (el: HTMLElement) => unknown }>(menu);
	if (typeof m?.setParentElement !== "function") return warnOnce("Menu.setParentElement");
	try {
		m.setParentElement(el);
	} catch (err) {
		warnOnce("Menu.setParentElement", err);
	}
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

// ---- Folder Focus Mode ------------------------------------------------------------

/** Id of the Folder Focus Mode plugin (by Grochowski). */
export const FOLDER_FOCUS_ID = "obsidian-folder-focus-mode";

/**
 * What Folder Focus Mode 0.9.x keeps on its plugin instance. It has one focus
 * for the whole app and applies it to every file explorer in every window.
 */
const FOLDER_FOCUS_METHODS = [
	"hideTreeElements",
	"showAllTreeElements",
	"resetClasses",
	"getFileExplorers",
	"initialiseFocusButton",
	"initialiseUpButton",
	"addFocusFolderButton",
] as const;

export type FolderFocusMethod = (typeof FOLDER_FOCUS_METHODS)[number];

/** The loaded instance of community plugin `id`, or null if it is not enabled. */
export function getCommunityPlugin(app: App, id: string): object | null {
	try {
		return internal<object>(internal<AppInternals>(app)?.plugins?.getPlugin?.(id));
	} catch (err) {
		warnOnce("app.plugins.getPlugin", err);
		return null;
	}
}

/** The loaded Folder Focus Mode plugin instance, or null if it is not enabled. */
export function getFolderFocusPlugin(app: App): object | null {
	return getCommunityPlugin(app, FOLDER_FOCUS_ID);
}

/** How Folder Focus Mode's state and methods are redirected per window. */
export interface FolderFocusHooks {
	/** Its focus state ("focusModeEnabled" / "focusModePath") now reads and writes these. */
	getEnabled: () => boolean;
	setEnabled: (v: boolean) => void;
	getPath: () => string | null;
	setPath: (v: string | null) => void;
	/** Wraps each of its methods: `call` runs the original. */
	around: (name: FolderFocusMethod, call: (...args: unknown[]) => unknown, args: unknown[]) => unknown;
}

export interface FocusState {
	enabled: boolean;
	path: string | null;
}

/**
 * Point Folder Focus Mode's focus state at `hooks` and wrap its methods, so
 * each window can have its own focus. Returns an uninstaller, or null if the
 * plugin is not the shape we expect (then it is left untouched). The
 * uninstaller gives the plugin back plain fields holding `final`.
 */
export function patchFolderFocus(plugin: object, hooks: FolderFocusHooks): ((final: FocusState) => void) | null {
	try {
		const p = plugin as Record<string, unknown>;
		if (typeof p.app !== "object" || p.app === null) return warnFocus();
		for (const name of FOLDER_FOCUS_METHODS) if (typeof p[name] !== "function") return warnFocus();
		for (const key of ["focusModeEnabled", "focusModePath", "app"]) {
			const d = Object.getOwnPropertyDescriptor(p, key);
			if (d && (!d.configurable || !("value" in d))) return warnFocus();
		}

		Object.defineProperty(p, "focusModeEnabled", {
			configurable: true,
			enumerable: true,
			get: hooks.getEnabled,
			set: (v: unknown) => hooks.setEnabled(!!v),
		});
		Object.defineProperty(p, "focusModePath", {
			configurable: true,
			enumerable: true,
			get: hooks.getPath,
			set: (v: unknown) => hooks.setPath(typeof v === "string" ? v : null),
		});
		const wrapped = new Map<FolderFocusMethod, unknown>();
		for (const name of FOLDER_FOCUS_METHODS) {
			const original = p[name] as (...args: unknown[]) => unknown;
			const fn = (...args: unknown[]) => hooks.around(name, (...a: unknown[]) => original.apply(p, a), args);
			wrapped.set(name, fn);
			p[name] = fn;
		}
		return (final) => {
			// Our wrappers are own properties over its prototype's methods: deleting them restores those.
			for (const [name, fn] of wrapped) if (p[name] === fn) delete p[name];
			Object.defineProperty(p, "focusModeEnabled", { configurable: true, enumerable: true, writable: true, value: final.enabled });
			Object.defineProperty(p, "focusModePath", { configurable: true, enumerable: true, writable: true, value: final.path });
		};
	} catch (err) {
		warnOnce("Folder Focus Mode", err);
		return null;
	}
}

function warnFocus(): null {
	warnOnce("Folder Focus Mode (unexpected version)");
	return null;
}

/**
 * Run `fn` while the plugin's `app.workspace.getLeavesOfType("file-explorer")`
 * returns only the explorers `keep` accepts. Folder Focus Mode looks up
 * explorers that way in its show and hide passes; the swap lasts only for
 * this synchronous call.
 */
export function withExplorersOf<T>(plugin: object, keep: (leaf: WorkspaceLeaf) => boolean, fn: () => T): T {
	const p = plugin as { app?: App };
	const real = p.app;
	if (!real?.workspace) return fn();
	const workspace = Object.create(real.workspace) as Workspace;
	workspace.getLeavesOfType = (type: string) => {
		const leaves = real.workspace.getLeavesOfType(type);
		return type === "file-explorer" ? leaves.filter(keep) : leaves;
	};
	const app = Object.create(real) as App;
	app.workspace = workspace;
	p.app = app;
	try {
		return fn();
	} finally {
		p.app = real;
	}
}

// ---- Smart Connections / Smart Lookup ---------------------------------------------

/** Plugins by Brian Petro built on the same "Smart" view classes. */
export const SMART_PLUGIN_IDS = ["smart-connections", "smart-lookup"] as const;

/**
 * A view class of the Smart plugins (their SmartItemView). Its static
 * `get_leaf` returns the first leaf of its type in ANY window, and its static
 * `open` reuses that leaf or makes one with `workspace.getRightLeaf`, which is
 * always the main window's sidebar.
 */
export interface SmartViewClass {
	view_type: string;
	get_leaf: (workspace: Workspace) => WorkspaceLeaf | undefined;
	open: (workspace: Workspace, ...args: unknown[]) => unknown;
	prototype: object;
}

export interface SmartViewHooks {
	/** Which of this view type's leaves to use, or undefined to open a new one. */
	pick: (leaves: WorkspaceLeaf[]) => WorkspaceLeaf | undefined;
	/** Is the focused window one with its own sidebars (so new views go there)? */
	ownSidebars: () => boolean;
	/** A new leaf in the focused window's sidebar on `side` (null: use the main window's). */
	newLeaf: (side: "left" | "right") => WorkspaceLeaf | null;
	/** Called with a leaf `open` is about to show again. */
	reuse: (leaf: WorkspaceLeaf) => void;
}

function isSmartViewClass(x: unknown): x is SmartViewClass {
	const c = internal<SmartViewClass>(x);
	return typeof x === "function" && typeof c?.view_type === "string" && typeof c.get_leaf === "function" && typeof c.open === "function";
}

/** The view classes a Smart plugin registers (its `item_views` getter). */
export function smartViewClasses(plugin: object): SmartViewClass[] {
	try {
		const views = internal<{ item_views: unknown }>(plugin)?.item_views;
		if (!views || typeof views !== "object") {
			warnOnce("Smart plugin item_views");
			return [];
		}
		return Object.values(views).filter(isSmartViewClass);
	} catch (err) {
		warnOnce("Smart plugin item_views", err);
		return [];
	}
}

/**
 * Make a Smart view class find and open its view in the focused window.
 * Returns an uninstaller, or null if the class is not the shape we expect.
 */
export function patchSmartView(cls: SmartViewClass, hooks: SmartViewHooks): (() => void) | null {
	try {
		const c = cls as unknown as Record<string, unknown>;
		const openOriginal = cls.open;
		const undo: Array<() => void> = [];
		const getLeaf = function (this: SmartViewClass, workspace: Workspace) {
			return hooks.pick(workspace.getLeavesOfType(this.view_type));
		};
		const open = function (this: SmartViewClass, workspace: Workspace, ...args: unknown[]) {
			if (!hooks.ownSidebars()) return openOriginal.call(this, workspace, ...args);
			const existing = this.get_leaf(workspace);
			if (existing) hooks.reuse(existing);
			// The same workspace, except that new sidebar leaves go to this
			// window's sidebars and the main window's sidebars stay as they are.
			const ws = workspace as unknown as Record<string, unknown>;
			const view = Object.create(workspace) as Record<string, unknown>;
			for (const name of ["getLeaf", "revealLeaf", "getLeavesOfType", "setActiveLeaf", "getActiveViewOfType"]) {
				const fn = ws[name];
				if (typeof fn === "function") view[name] = (...a: unknown[]) => (fn as (...x: unknown[]) => unknown).apply(workspace, a);
			}
			view.getRightLeaf = (split: boolean) => hooks.newLeaf("right") ?? workspace.getRightLeaf(split);
			view.getLeftLeaf = (split: boolean) => hooks.newLeaf("left") ?? workspace.getLeftLeaf(split);
			view.rightSplit = { collapsed: false, toggle: () => undefined };
			view.leftSplit = { collapsed: false, toggle: () => undefined };
			return openOriginal.call(this, view as unknown as Workspace, ...args);
		};
		for (const [name, fn] of [
			["get_leaf", getLeaf],
			["open", open],
		] as const) {
			undo.push(setOwn(c, name, fn));
		}
		return () => undo.forEach((u) => u());
	} catch (err) {
		warnOnce("Smart view class", err);
		return null;
	}
}

/** Set `target[name] = value` as an own property; the uninstaller puts back what was there. */
function setOwn(target: Record<string, unknown>, name: string, value: unknown): () => void {
	const had = Object.prototype.hasOwnProperty.call(target, name);
	const before = target[name];
	target[name] = value;
	return () => {
		if (target[name] !== value) return;
		if (had) target[name] = before;
		else delete target[name];
	};
}

/**
 * Wrap `target[name]` (a method on an instance or a class prototype):
 * `wrap(call, self, args)` runs instead, and `call()` runs the original with
 * the same arguments. Returns an uninstaller, or null if it is not a method.
 */
export function wrapMethod(
	target: object,
	name: string,
	wrap: (call: (...args: unknown[]) => unknown, self: unknown, args: unknown[]) => unknown,
): (() => void) | null {
	const t = target as Record<string, unknown>;
	const original = t[name];
	if (typeof original !== "function") {
		warnOnce(`method ${name}`);
		return null;
	}
	const fn = original as (...args: unknown[]) => unknown;
	const wrapped = function (this: unknown, ...args: unknown[]) {
		return wrap((...a: unknown[]) => fn.apply(this, a.length ? a : args), this, args);
	};
	return setOwn(t, name, wrapped);
}

// ---- method wrapping ----------------------------------------------------------

type WorkspaceMethod = (this: unknown, ...args: unknown[]) => unknown;

/**
 * Run `before(args)` every time `workspace[name](...)` is called. Returns an
 * uninstaller. The methods are public; replacing them on the instance is the
 * internal part. If another plugin wraps one later, we only unwrap our layer.
 */
export function beforeWorkspaceCall(workspace: Workspace, name: "getLeaf" | "splitActiveLeaf", before: (args: unknown[]) => void): () => void {
	const ws = workspace as unknown as Record<string, WorkspaceMethod>;
	const original = ws[name];
	if (typeof original !== "function") {
		warnOnce(`Workspace.${name}`);
		return () => undefined;
	}
	const wrapped: WorkspaceMethod = function (this: unknown, ...args: unknown[]) {
		try {
			before(args);
		} catch (err) {
			warnOnce(`${name} hook`, err);
		}
		return original.apply(this, args);
	};
	ws[name] = wrapped;
	return () => {
		if (ws[name] === wrapped) ws[name] = original;
	};
}

/** `beforeWorkspaceCall` for `workspace.getLeaf`. */
export function beforeGetLeaf(workspace: Workspace, before: (args: unknown[]) => void): () => void {
	return beforeWorkspaceCall(workspace, "getLeaf", before);
}

/**
 * Let `instead(args)` answer calls to `workspace[name](...)`: when it returns
 * a leaf, that is the result; when it returns null, Obsidian's method runs.
 * Returns an uninstaller.
 */
export function insteadOfWorkspaceCall(
	workspace: Workspace,
	name: "getMostRecentLeaf" | "splitActiveLeaf",
	instead: (args: unknown[]) => WorkspaceLeaf | null,
): () => void {
	const ws = workspace as unknown as Record<string, WorkspaceMethod>;
	const original = ws[name];
	if (typeof original !== "function") {
		warnOnce(`Workspace.${name}`);
		return () => undefined;
	}
	const wrapped: WorkspaceMethod = function (this: unknown, ...args: unknown[]) {
		try {
			const leaf = instead(args);
			if (leaf) return leaf;
		} catch (err) {
			warnOnce(`${name} hook`, err);
		}
		return original.apply(this, args);
	};
	ws[name] = wrapped;
	return () => {
		if (ws[name] === wrapped) ws[name] = original;
	};
}

// ---- saving and rebuilding part of a layout (window groups) -----------------

/**
 * A workspace item as Obsidian saves it in the layout (`WorkspaceItem.serialize()`):
 * plain JSON with the item's id, type, children, view states and `dimension`.
 */
export function serializeItem(item: WorkspaceItem): Record<string, unknown> | null {
	try {
		const fn = internal<{ serialize: () => unknown }>(item)?.serialize;
		if (typeof fn !== "function") {
			warnOnce("WorkspaceItem.serialize");
			return null;
		}
		const json: unknown = fn.call(item);
		return typeof json === "object" && json !== null ? (json as Record<string, unknown>) : null;
	} catch (err) {
		warnOnce("WorkspaceItem.serialize", err);
		return null;
	}
}

/**
 * Build a workspace item from saved JSON, the way Obsidian restores its
 * layout at startup (`Workspace.deserializeLayout(json, null)`). The item is
 * not attached anywhere yet; see insertChild. Tabs other than the visible one
 * stay unloaded (deferred) until they are shown, as after a restart.
 */
export async function deserializeItem(workspace: Workspace, json: unknown): Promise<WorkspaceItem | null> {
	try {
		const fn = internal<{ deserializeLayout: (json: unknown, parent: null) => Promise<unknown> }>(workspace)?.deserializeLayout;
		if (typeof fn !== "function") {
			warnOnce("Workspace.deserializeLayout");
			return null;
		}
		// Obsidian edits the JSON it is given (drops children it cannot restore): pass a copy.
		const item = await fn.call(workspace, structuredClone(json), null);
		return internal<ItemInternals>(item)?.containerEl ? (item as WorkspaceItem) : null;
	} catch (err) {
		warnOnce("Workspace.deserializeLayout", err);
		return null;
	}
}

/** Insert `child` into a split or window at `index` (`WorkspaceParent.insertChild`). */
export function insertChild(parent: WorkspaceParent | WorkspaceItem, index: number, child: WorkspaceItem): boolean {
	try {
		const fn = internal<{ insertChild: (index: number, child: WorkspaceItem) => void }>(parent)?.insertChild;
		if (typeof fn !== "function") {
			warnOnce("WorkspaceParent.insertChild");
			return false;
		}
		fn.call(parent, index, child);
		return true;
	} catch (err) {
		warnOnce("WorkspaceParent.insertChild", err);
		return false;
	}
}

/** Let a split re-share its space after children were added or removed. */
export function recomputeDimensions(parent: WorkspaceParent | WorkspaceItem): void {
	try {
		const fn = internal<{ recomputeChildrenDimensions: () => void }>(parent)?.recomputeChildrenDimensions;
		if (typeof fn === "function") fn.call(parent);
	} catch (err) {
		warnOnce("WorkspaceParent.recomputeChildrenDimensions", err);
	}
}

/**
 * Take `child` out of a split or window without closing it
 * (`WorkspaceSplit.removeChild`): its views stay loaded, off screen, and it
 * can be put back with insertChild. Leaves in it are no longer found by
 * `iterateAllLeaves`. Used to keep combined windows ready to show.
 */
export function removeChild(parent: WorkspaceParent | WorkspaceItem, child: WorkspaceItem): boolean {
	try {
		const fn = internal<{ removeChild: (child: WorkspaceItem) => void }>(parent)?.removeChild;
		if (typeof fn !== "function") {
			warnOnce("WorkspaceParent.removeChild");
			return false;
		}
		fn.call(parent, child);
		return true;
	} catch (err) {
		warnOnce("WorkspaceParent.removeChild", err);
		return false;
	}
}

/** Every leaf inside `item`, also when it is not in the workspace (see removeChild). */
export function leavesUnder(item: WorkspaceItem, isLeaf: (x: WorkspaceItem) => x is WorkspaceLeaf): WorkspaceLeaf[] {
	if (isLeaf(item)) return [item];
	const children = internal<ItemInternals>(item)?.children;
	if (!Array.isArray(children)) return [];
	return (children as WorkspaceItem[]).flatMap((c) => leavesUnder(c, isLeaf));
}

// ---- open folders per window ----------------------------------------------------

interface FoldTree {
	getFoldKey: () => string;
	saveFolds: () => void;
	prefersCollapsed: unknown;
}

interface FolderItem {
	collapsed?: unknown;
	setCollapsed?: (collapsed: boolean, animate: boolean) => unknown;
}

/** Explorers whose fold key we changed, with Obsidian's own getFoldKey. */
const foldPatched = new WeakMap<object, () => string>();
/** The key each patched explorer's open folders were last loaded from. */
const foldLoaded = new WeakMap<object, string>();

/**
 * Make a file explorer remember its open folders under its own key.
 *
 * Every core file explorer saves which folders are open under one shared key
 * (`file-explorer-unfold` in local storage) and reads it when it loads, so
 * opening a folder in one window changed what another window (the main one
 * too) showed after it reloaded. `suffix()` names the window ("mw-3"); while
 * it returns null the explorer uses the shared key as before.
 *
 * The first time a window has its own key, the explorer's current folders are
 * saved under it; after that, its saved folders are applied. Call again when
 * the window's number may have changed (a restart gives windows a number
 * before their saved one is known): the folders of the new key are loaded.
 */
export function useOwnFoldKey(app: App, view: unknown, suffix: () => string | null): void {
	const tree = internal<FoldTree>(internal<{ tree: unknown }>(view)?.tree);
	const explorer = asExplorer(view);
	if (!tree || !explorer || typeof tree.getFoldKey !== "function" || typeof tree.saveFolds !== "function") {
		warnOnce("FileExplorerView.tree.getFoldKey");
		return;
	}
	if (!explorer.ready) return; // not ready: tried again on the next layout change
	try {
		if (!foldPatched.has(tree)) {
			const shared: () => string = tree.getFoldKey.bind(tree);
			foldPatched.set(tree, shared);
			sharedFoldKey = shared();
			tree.getFoldKey = () => {
				const s = suffix();
				return s ? `${shared()}-${s}` : shared();
			};
		}
		const key = tree.getFoldKey();
		if (foldLoaded.get(tree) === key) return;
		foldLoaded.set(tree, key);
		// App.loadLocalStorage: public since 1.8.7, there (internal) before.
		const load = internal<{ loadLocalStorage: (key: string) => unknown }>(app)?.loadLocalStorage;
		if (typeof load !== "function") {
			warnOnce("App.loadLocalStorage");
			return;
		}
		const saved = load.call(app, key);
		if (!Array.isArray(saved)) {
			tree.saveFolds.call(tree);
			return;
		}
		// The saved list holds the folders that differ from the default
		// (open folders, for the explorer, which prefers them closed).
		const differ = new Set(saved);
		const prefersCollapsed = tree.prefersCollapsed !== false;
		for (const [path, item] of Object.entries(explorer.fileItems)) {
			const folder = internal<FolderItem>(item);
			if (typeof folder?.setCollapsed !== "function" || typeof folder.collapsed !== "boolean") continue;
			const collapsed = differ.has(path) ? !prefersCollapsed : prefersCollapsed;
			if (folder.collapsed !== collapsed) folder.setCollapsed(collapsed, false);
		}
	} catch (err) {
		warnOnce("FileExplorerView.tree.getFoldKey", err);
	}
}

/** The shared fold key, as the explorer named it (it has been "file-explorer-unfold"). */
let sharedFoldKey = "file-explorer-unfold";

/** Forget the open folders saved under `suffix` (a window that was closed). */
export function forgetFoldKey(app: App, suffix: string): void {
	try {
		// App.saveLocalStorage: public since 1.8.7, there (internal) before. null removes the key.
		const save = internal<{ saveLocalStorage: (key: string, data: unknown) => void }>(app)?.saveLocalStorage;
		if (typeof save === "function") save.call(app, `${sharedFoldKey}-${suffix}`, null);
		else warnOnce("App.saveLocalStorage");
	} catch (err) {
		warnOnce("App.saveLocalStorage", err);
	}
}

/** Give an explorer back the shared fold key (on unload). */
export function restoreFoldKey(view: unknown): void {
	const tree = internal<FoldTree>(internal<{ tree: unknown }>(view)?.tree);
	const shared = tree ? foldPatched.get(tree) : undefined;
	if (!tree || !shared) return;
	tree.getFoldKey = shared;
	foldPatched.delete(tree);
	foldLoaded.delete(tree);
}

// ---- core Search view ----------------------------------------------------------

interface SearchViewInternals {
	/** The result list. `addResult(file, ...)` shows a file's matches; `removeResult(file)` takes them away. */
	dom: { addResult: unknown; removeResult: unknown };
	startSearch: unknown;
}

/**
 * Show only results for which `keep(path)` is true in a core Search view (or
 * any view with the same result list). Wraps the view's own result list, so
 * the query the user typed, and the one saved in the layout, are unchanged.
 * Returns an uninstaller, or null if the view does not have the expected shape.
 */
export function filterSearchResults(view: unknown, keep: (path: string) => boolean): (() => void) | null {
	try {
		return filterResultDom(internal<SearchViewInternals>(view)?.dom, keep, "SearchView.dom");
	} catch (err) {
		warnOnce("SearchView.dom", err);
		return null;
	}
}

/** Keep only results whose file passes `keep` in a list of search results (Search, Backlinks). Returns an undo, or null. */
function filterResultDom(dom: unknown, keep: (path: string) => boolean, name: string): (() => void) | null {
	const results = internal<{ removeResult: unknown; addResult: unknown }>(dom);
	const remove = results?.removeResult;
	if (!dom || typeof remove !== "function" || typeof results?.addResult !== "function") {
		warnOnce(name);
		return null;
	}
	return wrapMethod(dom, "addResult", (call, _self, args) => {
		const file = internal<{ path: unknown }>(args[0]);
		if (file && typeof file.path === "string" && !keep(file.path)) {
			(remove as (file: unknown) => unknown).call(dom, args[0]);
			return undefined;
		}
		return call();
	});
}

interface BacklinkInternals {
	backlinkDom: unknown;
	unlinkedDom: unknown;
	file: unknown;
	recomputeBacklink(file: unknown): void;
	recomputeUnlinked(file: unknown): void;
}

function backlinkOf(view: unknown): BacklinkInternals | null {
	const b = internal<Partial<BacklinkInternals>>(internal<{ backlink: unknown }>(view)?.backlink);
	if (b && typeof b.recomputeBacklink === "function" && typeof b.recomputeUnlinked === "function") return b as BacklinkInternals;
	warnOnce("BacklinkView.backlink");
	return null;
}

/** Keep only backlinks (linked and unlinked mentions) from files that pass `keep` in a Backlinks panel. Returns an undo, or null. */
export function filterBacklinks(view: unknown, keep: (path: string) => boolean): (() => void) | null {
	try {
		const b = backlinkOf(view);
		if (!b) return null;
		const linked = filterResultDom(b.backlinkDom, keep, "BacklinkView.backlinkDom");
		if (!linked) return null;
		const unlinked = filterResultDom(b.unlinkedDom, keep, "BacklinkView.unlinkedDom");
		return () => {
			linked();
			unlinked?.();
		};
	} catch (err) {
		warnOnce("BacklinkView.backlink", err);
		return null;
	}
}

/** Find a Backlinks panel's mentions again (after its filter changed). */
export function refreshBacklinks(view: unknown): void {
	try {
		const b = backlinkOf(view);
		if (!b) return;
		b.recomputeBacklink(b.file);
		b.recomputeUnlinked(b.file);
	} catch (err) {
		warnOnce("BacklinkView.backlink", err);
	}
}

interface BaseController {
	ctx: unknown;
	runQuery(ctx: unknown): void;
	viewContainerEl?: unknown;
}

/** The query controller of a Base (`.base` file) view: it collects the notes the Base lists. */
function baseControllerOf(view: unknown): BaseController | null {
	const c = internal<Partial<BaseController>>(internal<{ controller: unknown }>(view)?.controller);
	if (c && typeof c.runQuery === "function") return c as BaseController;
	warnOnce("BasesView.controller");
	return null;
}

/** Keep only notes that pass `keep` in a Base view. Returns an undo, or null. */
export function filterBase(view: unknown, keep: (path: string) => boolean): (() => void) | null {
	try {
		const c = baseControllerOf(view);
		return c ? filterResultDom(c, keep, "BasesView.controller.addResult") : null;
	} catch (err) {
		warnOnce("BasesView.controller", err);
		return null;
	}
}

/** Run a Base view's query again (after its filter changed). */
export function refreshBase(view: unknown): void {
	try {
		const c = baseControllerOf(view);
		if (c?.ctx) c.runQuery(c.ctx);
	} catch (err) {
		warnOnce("BasesView.controller", err);
	}
}

/** Where a Base view shows its results, under its toolbar; null if unknown. */
export function baseResultsEl(view: unknown): HTMLElement | null {
	const el = internal<{ controller: { viewContainerEl: unknown } }>(view)?.controller?.viewContainerEl;
	return el instanceof HTMLElement ? el : null;
}

/** Run a core Search view's query again (after its filter changed). */
export function rerunSearch(view: unknown): void {
	try {
		const v = internal<{ startSearch: () => void }>(view);
		if (typeof v?.startSearch === "function") v.startSearch();
		else warnOnce("SearchView.startSearch");
	} catch (err) {
		warnOnce("SearchView.startSearch", err);
	}
}

// ---- Templates core plugin -------------------------------------------------------

/** The date and time formats set in the Templates core plugin, or null for each one not set. */
export function getTemplateFormats(app: App): { date: string | null; time: string | null } {
	try {
		const plugins = internal<{ internalPlugins: { getPluginById: (id: string) => unknown } }>(app)?.internalPlugins;
		const instance = internal<{ instance: unknown }>(plugins?.getPluginById?.("templates"))?.instance;
		const options = internal<{ dateFormat: unknown; timeFormat: unknown }>(internal<{ options: unknown }>(instance)?.options);
		const str = (x: unknown) => (typeof x === "string" && x.trim() ? x : null);
		return { date: str(options?.dateFormat), time: str(options?.timeFormat) };
	} catch (err) {
		warnOnce("Templates plugin options", err);
		return { date: null, time: null };
	}
}

// ---- Graph view ---------------------------------------------------------------------

interface GraphQuery {
	query: string;
	color: unknown;
}

/**
 * Add a filter query to a graph view, on top of its own search and color
 * groups: `extra()` is called each time the graph filters, and its query (if
 * any) must match too. Wraps the graph's `dataEngine.setQuery`, which takes
 * the list of {query, color} the graph filters with (a query without a color
 * must match). Returns an undo, or null if the graph doesn't look as expected.
 */
export function filterGraph(view: unknown, extra: () => string | null): (() => void) | null {
	try {
		const engine = internal<{ setQuery: unknown; updateSearch: unknown }>(internal<{ dataEngine: unknown }>(view)?.dataEngine);
		if (typeof engine?.setQuery !== "function" || typeof engine.updateSearch !== "function") {
			warnOnce("GraphView.dataEngine");
			return null;
		}
		return wrapMethod(engine, "setQuery", (call, self, args) => {
			const query = extra();
			if (!query) return call();
			const list = Array.isArray(args[0]) ? (args[0] as GraphQuery[]) : [];
			// The plain (no color) filters first, as the graph does, so color groups still color what's left.
			const plain = list.filter((q) => !q.color);
			const colored = list.filter((q) => q.color);
			return call([...plain, { query, color: null }, ...colored]);
		});
	} catch (err) {
		warnOnce("GraphView.dataEngine", err);
		return null;
	}
}

/** Make a graph view filter again (after its extra filter changed). */
export function refilterGraph(view: unknown): void {
	try {
		const engine = internal<{ updateSearch: () => void }>(internal<{ dataEngine: unknown }>(view)?.dataEngine);
		if (typeof engine?.updateSearch === "function") engine.updateSearch();
		else warnOnce("GraphView.dataEngine.updateSearch");
	} catch (err) {
		warnOnce("GraphView.dataEngine.updateSearch", err);
	}
}

// ---- Tags and Bookmarks panels -----------------------------------------------------------

/**
 * Make a Tags panel count only the tags `counts()` returns (null: all of
 * them, as usual). Wraps the view's `updateTags`, which reads
 * `metadataCache.getTags()`: while it runs, that returns `counts()` instead.
 */
export function filterTagPane(app: App, view: unknown, counts: () => Record<string, number> | null): (() => void) | null {
	try {
		const cache = app.metadataCache as unknown as Record<string, unknown>;
		if (typeof internal<{ updateTags: unknown }>(view)?.updateTags !== "function" || typeof cache.getTags !== "function") {
			warnOnce("TagView.updateTags");
			return null;
		}
		return wrapMethod(view as object, "updateTags", (call) => {
			const limited = counts();
			if (!limited) return call();
			const had = Object.prototype.hasOwnProperty.call(cache, "getTags");
			const before = cache.getTags;
			cache.getTags = () => limited;
			try {
				return call();
			} finally {
				if (had) cache.getTags = before;
				else delete cache.getTags;
			}
		});
	} catch (err) {
		warnOnce("TagView.updateTags", err);
		return null;
	}
}

/** Redraw a Tags panel. */
export function refreshTagPane(view: unknown): void {
	try {
		const v = internal<{ updateTags: () => void }>(view);
		if (typeof v?.updateTags === "function") v.updateTags();
	} catch (err) {
		warnOnce("TagView.updateTags", err);
	}
}

/** A bookmark as the Bookmarks core plugin stores it. */
export interface BookmarkItem {
	type: string;
	path?: string;
}

/**
 * Hide bookmarks in a Bookmarks panel that `keep` rejects, on top of the
 * panel's own search filter. A group shows while anything in it shows.
 * Wraps the panel tree's `applySearchFilter`, which hides each row its
 * `filter` rejects.
 */
export function filterBookmarks(view: unknown, keep: () => ((item: BookmarkItem) => boolean) | null): (() => void) | null {
	try {
		const tree = internal<{ filter: unknown; applySearchFilter: unknown }>(internal<{ tree: unknown }>(view)?.tree);
		if (!tree || typeof tree.applySearchFilter !== "function") {
			warnOnce("BookmarksView.tree");
			return null;
		}
		const t = tree as unknown as { filter: ((row: unknown) => boolean) | null };
		return wrapMethod(tree, "applySearchFilter", (call) => {
			const ours = keep();
			if (!ours) return call();
			const theirs = t.filter;
			t.filter = (row: unknown) => {
				const item = internal<{ item: BookmarkItem }>(row)?.item;
				if (item && !ours(item)) return false;
				return theirs ? theirs(row) : true;
			};
			try {
				return call();
			} finally {
				t.filter = theirs;
			}
		});
	} catch (err) {
		warnOnce("BookmarksView.tree", err);
		return null;
	}
}

/** Apply a Bookmarks panel's filters again. */
export function refilterBookmarks(view: unknown): void {
	try {
		const tree = internal<{ applySearchFilter: () => void }>(internal<{ tree: unknown }>(view)?.tree);
		if (typeof tree?.applySearchFilter === "function") tree.applySearchFilter();
	} catch (err) {
		warnOnce("BookmarksView.tree", err);
	}
}

// ---- Quick switcher -------------------------------------------------------------------

/**
 * The prototype of the core quick switcher's modal (`switcher` internal
 * plugin, `instance.QuickSwitcherModal`), to wrap its methods for every
 * quick switcher opened from then on. Null if it isn't there.
 */
export function quickSwitcherPrototype(app: App): object | null {
	try {
		const plugins = internal<{ plugins: Record<string, unknown> }>(internal<{ internalPlugins: unknown }>(app)?.internalPlugins);
		const instance = internal<{ instance: unknown }>(plugins?.plugins?.switcher)?.instance;
		const modal = internal<{ QuickSwitcherModal: unknown }>(instance)?.QuickSwitcherModal;
		const proto = typeof modal === "function" ? (modal as { prototype: unknown }).prototype : null;
		if (!proto || typeof internal<{ getSuggestions: unknown }>(proto)?.getSuggestions !== "function") {
			warnOnce("QuickSwitcherModal");
			return null;
		}
		return proto;
	} catch (err) {
		warnOnce("QuickSwitcherModal", err);
		return null;
	}
}

// ---- Native windows (arranging windows) -------------------------------------------------

/** The parts of Electron's BrowserWindow that arranging windows uses. */
export interface NativeWindow {
	getBounds(): { x: number; y: number; width: number; height: number };
	setBounds(bounds: { x: number; y: number; width: number; height: number }): void;
	isMaximized(): boolean;
	unmaximize(): void;
	isFullScreen(): boolean;
	setFullScreen(on: boolean): void;
}

/** The path of the note being dragged with Obsidian's drag manager (from the file explorer, Search, a link...), or null. */
export function draggedPath(app: App): string | null {
	try {
		const d = internal<{ type?: unknown; file?: unknown; linktext?: unknown; sourcePath?: unknown }>(internal<{ dragManager: { draggable: unknown } }>(app)?.dragManager?.draggable);
		if (!d) return null;
		if (d.type === "file") {
			const path = internal<{ path: unknown }>(d.file)?.path;
			return typeof path === "string" ? path : null;
		}
		if (d.type === "link" && typeof d.linktext === "string") {
			const file = app.metadataCache.getFirstLinkpathDest(d.linktext.split("#")[0], typeof d.sourcePath === "string" ? d.sourcePath : "");
			return file?.path ?? null;
		}
		return null;
	} catch (err) {
		warnOnce("app.dragManager", err);
		return null;
	}
}

/** The Electron window of a browser window: Obsidian sets `electronWindow` on each window it opens. */
export function electronWindowOf(win: Window): NativeWindow | null {
	try {
		const native = internal<Partial<NativeWindow>>(internal<{ electronWindow: unknown }>(win)?.electronWindow);
		if (native && typeof native.setBounds === "function" && typeof native.getBounds === "function") return native as NativeWindow;
		warnOnce("window.electronWindow");
		return null;
	} catch (err) {
		warnOnce("window.electronWindow", err);
		return null;
	}
}

/** The work area (the screen minus the taskbar or dock) of the screen `native` is on, through Electron's screen module. */
export function screenWorkArea(native: NativeWindow): { x: number; y: number; width: number; height: number } | null {
	return workAreaNear(native.getBounds());
}

/** The work area of the screen `rect` is most on, or the nearest screen if it is on none (a screen since unplugged). */
export function workAreaNear(rect: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } | null {
	try {
		type Screen = { getDisplayMatching: (r: object) => { workArea: { x: number; y: number; width: number; height: number } } };
		const remote = internal<{ remote: { screen?: Screen } }>(internal<{ electron: unknown }>(window)?.electron)?.remote;
		const area = remote?.screen?.getDisplayMatching(rect)?.workArea;
		if (area && [area.x, area.y, area.width, area.height].every(Number.isFinite)) return area;
		warnOnce("electron.remote.screen");
		return null;
	} catch (err) {
		warnOnce("electron.remote.screen", err);
		return null;
	}
}
