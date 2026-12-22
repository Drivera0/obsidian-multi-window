// The core file explorer: showing one folder only, and open folders per window. See shared.ts.

import type { App, TAbstractFile, TFolder } from "obsidian";
import { asElement, internal, warnOnce, type WindowConstructors } from "./shared";

// ---- file explorer scoping ------------------------------------------------------

interface ExplorerItem {
	el?: HTMLElement;
	titleEl?: HTMLElement;
	selfEl?: HTMLElement;
	file?: TAbstractFile;
}

/** The core file explorer view, as far as this plugin (and Iconize's rules, see plugins.ts) uses it. */
export interface ExplorerInternals {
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
