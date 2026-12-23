// Core sidebar views: the ones that follow the active note, Search, backlinks, Bases, graph, tags and bookmarks. See shared.ts.

import type { App, TFile } from "obsidian";
import { replaceProperty, wrapMethod } from "./patch";
import { internal, warnOnce } from "./shared";

// ---- sidebar views that follow the active note -------------------------------------

interface FollowingView {
	file: TFile | null;
	loadFile: (file: TFile | null) => unknown;
	/** Obsidian 1.12 and earlier: called when a note is opened anywhere in the app. */
	onFileOpen?: unknown;
}

type BoundGetter = (this: unknown) => boolean;

/** Whether a view's leaf is pinned or linked, as Obsidian 1.12 and earlier check it. */
function leafIsBound(view: object): boolean {
	const leaf = internal<{ group?: unknown; pinned?: unknown }>((view as { leaf?: unknown }).leaf);
	return !!(leaf?.group || leaf?.pinned);
}

const followPatches = new WeakMap<
	object,
	{
		originalBound: (view: object) => boolean;
		undo: () => void;
		/** How we load a note into the view, where that differs from calling its `loadFile`. */
		load?: (file: TFile | null) => unknown;
	}
>();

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
		if (typeof v.loadFile !== "function") return false;
		const getter = boundGetter(v);
		if (getter) {
			const undo = replaceProperty(v, "isLeafBoundToFile", (before) => ({
				get: (self) => !!before.get(self) || isForeign(),
				set: before.set,
			}));
			if (!undo) return false;
			followPatches.set(v, { originalBound: (x) => !!getter.call(x), undo: () => undo() });
			return true;
		}
		// Obsidian 1.12 and earlier have no such getter: the view's `onFileOpen`
		// checks its leaf itself (`leaf.group || leaf.pinned`), then calls
		// `loadFile`. Obsidian holds on to `onFileOpen` itself, so wrapping it
		// on the view changes nothing; `loadFile` it looks up at each call.
		// Skip the loads that come while another window is active, except ours.
		if (typeof v.onFileOpen !== "function") return false;
		let ours = false;
		const undo = wrapMethod(v, "loadFile", (call) => (isForeign() && !ours ? Promise.resolve(false) : call()));
		if (!undo) return false;
		followPatches.set(v, {
			originalBound: leafIsBound,
			undo,
			load: (file) => {
				ours = true;
				try {
					return v.loadFile?.(file);
				} finally {
					ours = false;
				}
			},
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
		Promise.resolve(patch.load ? patch.load(file) : v.loadFile(file)).catch((err: unknown) => warnOnce("View.loadFile", err));
	} catch (err) {
		warnOnce("View.loadFile", err);
	}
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
