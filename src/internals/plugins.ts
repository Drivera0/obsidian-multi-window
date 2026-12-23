// Other plugins: Iconize, Folder Focus Mode, Smart Connections and Smart Lookup. See shared.ts.

import type { App, Workspace, WorkspaceLeaf } from "obsidian";
import { getCommunityPlugin } from "./app";
import type { ExplorerInternals } from "./explorer";
import { replaceMethod } from "./patch";
import { asElement, internal, warnOnce } from "./shared";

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
		const iconize = internal<IconizeInternals>(getCommunityPlugin(app, "obsidian-icon-folder"));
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
			const off = replaceMethod(c, name, () => fn as (this: unknown, ...args: unknown[]) => unknown);
			if (off) undo.push(off);
		}
		return () => undo.forEach((u) => u());
	} catch (err) {
		warnOnce("Smart view class", err);
		return null;
	}
}
