// The shape of the plugin's data.json, and reading it back safely.
// No Obsidian imports, so it can be unit tested.

import { FolderColor, isFolderColor, isZoom } from "./colors";

export type Side = "left" | "right";

export type SavedScope = { path: string; locked: boolean } | null;

/** What the plugin remembers about one window (Obsidian remembers the rest). */
export interface SavedWindow {
	/** Ids of the window's leaves when it was last saved; used to find it again after a restart. */
	leafIds: string[];
	scope: SavedScope;
	collapsed: Record<Side, boolean>;
	/** Its window number. Missing in data from before 0.6.0: a new number is given. */
	number?: number;
	/** Windows combined into this one and not on screen (see windowGroups.ts). */
	hidden?: SavedHidden[];
	/** Where the window on screen sits among `hidden` (0 = before all of them). */
	shownIndex?: number;
}

/** A combined window that is not on screen: everything needed to show it again. */
export interface SavedHidden {
	number: number;
	/** Its columns, as Obsidian saves them in its layout. */
	layout: Record<string, unknown>[];
	scope: SavedScope;
	collapsed: Record<Side, boolean>;
}

/** A window layout the user saved by name, to open again in a new window (see layouts.ts). */
export interface SavedLayout {
	name: string;
	/** Its columns, as Obsidian saves them in its layout, without leaf ids. */
	layout: Record<string, unknown>[];
	scope: SavedScope;
	collapsed: Record<Side, boolean>;
	/** Window size in px, or null to let Obsidian choose. */
	size: { width: number; height: number } | null;
}

export interface SavedData {
	/** The main window's folder. */
	main: { scope: SavedScope };
	windows: SavedWindow[];
	layouts: SavedLayout[];
	/** Template for new notes made in a window showing a folder: folder path → template note path. */
	folderTemplates: Record<string, string>;
	prefs: SavedPrefs;
}

/** Choices the user made with the plugin's commands. */
export interface SavedPrefs {
	/** Color each window by its number, unless its folder has a color. On by default. */
	autoColors: boolean;
	/** Color for the windows of a folder: folder path → color, or "none". */
	folderColors: Record<string, FolderColor>;
	/** Zoom of a window number (1: the main window) other than 100%: number → zoom factor. */
	windowZoom: Record<string, number>;
	/** The window number where links clicked in other windows open, or null. */
	readingWindow: number | null;
	/** Window numbers whose scrolling is linked. */
	linkedScroll: number[];
}

export function defaultPrefs(): SavedPrefs {
	return { autoColors: true, folderColors: {}, windowZoom: {}, readingWindow: null, linkedScroll: [] };
}

function parsePrefs(x: unknown): SavedPrefs {
	const p = asRecord(x);
	const prefs = defaultPrefs();
	if (p?.autoColors === false) prefs.autoColors = false;
	for (const [folder, color] of Object.entries(asRecord(p?.folderColors) ?? {})) {
		if (folder && isFolderColor(color)) prefs.folderColors[folder] = color;
	}
	if (typeof p?.readingWindow === "number" && Number.isInteger(p.readingWindow) && p.readingWindow >= 1) prefs.readingWindow = p.readingWindow;
	for (const n of Array.isArray(p?.linkedScroll) ? p.linkedScroll : []) {
		if (typeof n === "number" && Number.isInteger(n) && n >= 1 && !prefs.linkedScroll.includes(n)) prefs.linkedScroll.push(n);
	}
	for (const [n, zoom] of Object.entries(asRecord(p?.windowZoom) ?? {})) {
		if (/^[1-9]\d*$/.test(n) && isZoom(zoom) && zoom !== 1) prefs.windowZoom[n] = zoom;
	}
	return prefs;
}

/**
 * Read data.json as loaded by `Plugin.loadData()`. It may be missing, from
 * an older version or edited by hand: anything that doesn't fit is dropped
 * or replaced with a default, never passed on.
 */
export function parseSavedData(data: unknown): SavedData {
	const d = asRecord(data);
	const windows = Array.isArray(d?.windows) ? d.windows.map(parseWindow).filter((w): w is SavedWindow => w !== null) : [];
	const layouts: SavedLayout[] = [];
	for (const l of Array.isArray(d?.layouts) ? d.layouts.map(parseLayout) : []) {
		// Names are unique: the first one wins.
		if (l && !layouts.some((x) => x.name === l.name)) layouts.push(l);
	}
	const folderTemplates: Record<string, string> = {};
	for (const [folder, template] of Object.entries(asRecord(d?.folderTemplates) ?? {})) {
		if (folder && typeof template === "string" && template) folderTemplates[folder] = template;
	}
	return { main: { scope: parseScope(asRecord(d?.main)?.scope) }, windows, layouts, folderTemplates, prefs: parsePrefs(d?.prefs) };
}

function parseLayout(x: unknown): SavedLayout | null {
	const l = asRecord(x);
	const collapsed = asRecord(l?.collapsed);
	if (!l || typeof l.name !== "string" || !l.name.trim() || !Array.isArray(l.layout) || !collapsed) return null;
	const layout = l.layout.map(asRecord).filter((c): c is Record<string, unknown> => c !== null);
	if (!layout.length) return null;
	const size = asRecord(l.size);
	const px = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 100 && n <= 20000;
	return {
		name: l.name.trim(),
		layout,
		scope: parseScope(l.scope),
		collapsed: parseCollapsed(collapsed),
		size: size && px(size.width) && px(size.height) ? { width: Math.round(size.width), height: Math.round(size.height) } : null,
	};
}

/**
 * A copy of layout JSON without leaf ids. Opened again while the window it
 * was saved from is still open, the new tabs must not share ids with it.
 */
export function withoutLeafIds<T>(node: T): T {
	if (Array.isArray(node)) return node.map((x) => withoutLeafIds(x as unknown)) as T;
	if (typeof node !== "object" || node === null) return node;
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
		if (key === "id" && typeof value === "string") continue;
		out[key] = key === "state" ? value : withoutLeafIds(value);
	}
	return out as T;
}

function parseWindow(x: unknown): SavedWindow | null {
	const w = asRecord(x);
	const collapsed = asRecord(w?.collapsed);
	if (!w || !Array.isArray(w.leafIds) || !collapsed) return null;
	const out: SavedWindow = {
		leafIds: w.leafIds.filter((id): id is string => typeof id === "string" && id !== ""),
		scope: parseScope(w.scope),
		collapsed: parseCollapsed(collapsed),
	};
	if (isWindowNumber(w.number)) out.number = w.number;
	const hidden = Array.isArray(w.hidden) ? w.hidden.map(parseHidden).filter((h): h is SavedHidden => h !== null) : [];
	if (hidden.length) {
		out.hidden = hidden;
		const at = w.shownIndex;
		out.shownIndex = typeof at === "number" && Number.isInteger(at) && at >= 0 && at <= hidden.length ? at : 0;
	}
	return out;
}

function parseHidden(x: unknown): SavedHidden | null {
	const h = asRecord(x);
	const collapsed = asRecord(h?.collapsed);
	if (!h || !isWindowNumber(h.number) || !Array.isArray(h.layout) || !collapsed) return null;
	const layout = h.layout.map(asRecord).filter((c): c is Record<string, unknown> => c !== null);
	if (!layout.length) return null;
	return { number: h.number, layout, scope: parseScope(h.scope), collapsed: parseCollapsed(collapsed) };
}

function parseCollapsed(c: Record<string, unknown>): Record<Side, boolean> {
	return { left: c.left === true, right: c.right === true };
}

/** Pop-outs are numbered from 2 (the main window is 1). */
function isWindowNumber(x: unknown): x is number {
	return typeof x === "number" && Number.isInteger(x) && x >= 2;
}

function parseScope(x: unknown): SavedScope {
	const s = asRecord(x);
	if (!s || typeof s.path !== "string" || !s.path) return null;
	return { path: s.path, locked: s.locked === true };
}

function asRecord(x: unknown): Record<string, unknown> | null {
	return typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
}
