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

/** A window's place on screen, in screen pixels. */
export interface SavedBounds {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** One window of a session's window (several if windows were combined): its number and layout. */
export type SessionMember = SavedHidden;

/** One window of a session (several members if windows were combined). */
export interface SessionWindow {
	members: SessionMember[];
	/** The number on screen. */
	shown: number;
	bounds: SavedBounds | null;
}

/** Every window at once, saved under a name (see sessions.ts). */
export interface SavedSession {
	name: string;
	/** The main window's folder and place; its tabs are left to Obsidian. */
	main: { scope: SavedScope; bounds: SavedBounds | null };
	windows: SessionWindow[];
	/** Zoom, reading window and linked scrolling of the session's window numbers. */
	zoom: Record<string, number>;
	readingWindow: number | null;
	linkedScroll: number[];
}

export interface SavedData {
	/** The main window's folder. */
	main: { scope: SavedScope };
	windows: SavedWindow[];
	layouts: SavedLayout[];
	sessions: SavedSession[];
	/** Template for new notes made in a window showing a folder: folder path → template note path. */
	folderTemplates: Record<string, string>;
	prefs: SavedPrefs;
}

export type WindowTheme = "light" | "dark";

/** Choices the user made with the plugin's commands. */
export interface SavedPrefs {
	/** Color each window by its number, unless its folder has a color. On by default. */
	autoColors: boolean;
	/** Color for the windows of a folder: folder path → color, or "none". */
	folderColors: Record<string, FolderColor>;
	/** Zoom of a window number (1: the main window) other than 100%: number → zoom factor. */
	windowZoom: Record<string, number>;
	/** Light or dark per window number, where it differs from Obsidian's choice. */
	windowTheme: Record<string, WindowTheme>;
	/** Window numbers in focus mode, with which sidebars were open before, to open again after. */
	focusMode: Record<string, Record<Side, boolean>>;
	/** The home note chosen for a folder: folder path → note path. */
	homeNotes: Record<string, string>;
	/** Open a folder's home note in a window that starts showing it. On by default. */
	homeNotesOn: boolean;
	/** The window number where links clicked in other windows open, or null. */
	readingWindow: number | null;
	/** Window numbers whose scrolling is linked. */
	linkedScroll: number[];
}

export function defaultPrefs(): SavedPrefs {
	return { autoColors: true, folderColors: {}, windowZoom: {}, windowTheme: {}, focusMode: {}, homeNotes: {}, homeNotesOn: true, readingWindow: null, linkedScroll: [] };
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
	for (const [n, theme] of Object.entries(asRecord(p?.windowTheme) ?? {})) {
		if (/^[1-9]\d*$/.test(n) && (theme === "light" || theme === "dark")) prefs.windowTheme[n] = theme;
	}
	for (const [folder, note] of Object.entries(asRecord(p?.homeNotes) ?? {})) {
		if (folder && typeof note === "string" && note) prefs.homeNotes[folder] = note;
	}
	if (p?.homeNotesOn === false) prefs.homeNotesOn = false;
	for (const [n, open] of Object.entries(asRecord(p?.focusMode) ?? {})) {
		const sides = asRecord(open);
		if (/^[1-9]\d*$/.test(n) && sides) prefs.focusMode[n] = { left: sides.left === true, right: sides.right === true };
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
	const sessions: SavedSession[] = [];
	for (const s of Array.isArray(d?.sessions) ? d.sessions.map(parseSession) : []) {
		if (s && !sessions.some((x) => x.name === s.name)) sessions.push(s);
	}
	const folderTemplates: Record<string, string> = {};
	for (const [folder, template] of Object.entries(asRecord(d?.folderTemplates) ?? {})) {
		if (folder && typeof template === "string" && template) folderTemplates[folder] = template;
	}
	return { main: { scope: parseScope(asRecord(d?.main)?.scope) }, windows, layouts, sessions, folderTemplates, prefs: parsePrefs(d?.prefs) };
}

function parseBounds(x: unknown): SavedBounds | null {
	const b = asRecord(x);
	if (!b) return null;
	const { x: left, y: top, width, height } = b;
	const coord = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 100000;
	const size = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 100 && n <= 20000;
	if (!coord(left) || !coord(top) || !size(width) || !size(height)) return null;
	return { x: Math.round(left), y: Math.round(top), width: Math.round(width), height: Math.round(height) };
}

const isNumberKey = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1;

function parseSession(x: unknown): SavedSession | null {
	const s = asRecord(x);
	if (!s || typeof s.name !== "string" || !s.name.trim()) return null;
	const windows: SessionWindow[] = [];
	for (const w of Array.isArray(s.windows) ? s.windows.map(asRecord) : []) {
		const members: SessionMember[] = [];
		for (const m of Array.isArray(w?.members) ? w.members.map(asRecord) : []) {
			// A member is a saved layout with a number instead of a name.
			const layout = m && isNumberKey(m.number) ? parseLayout({ ...m, name: "member" }) : null;
			if (m && layout && isNumberKey(m.number) && !members.some((x) => x.number === m.number)) {
				members.push({ number: m.number, layout: layout.layout, scope: layout.scope, collapsed: layout.collapsed });
			}
		}
		if (!w || !members.length) continue;
		const shown = members.some((m) => m.number === w.shown) ? (w.shown as number) : members[0].number;
		windows.push({ members, shown, bounds: parseBounds(w.bounds) });
	}
	const main = asRecord(s.main);
	const zoom: Record<string, number> = {};
	for (const [n, z] of Object.entries(asRecord(s.zoom) ?? {})) if (/^[1-9]\d*$/.test(n) && isZoom(z) && z !== 1) zoom[n] = z;
	const linked = Array.isArray(s.linkedScroll) ? s.linkedScroll.filter(isNumberKey) : [];
	return {
		name: s.name.trim(),
		main: { scope: parseScope(main?.scope), bounds: parseBounds(main?.bounds) },
		windows,
		zoom,
		readingWindow: isNumberKey(s.readingWindow) ? s.readingWindow : null,
		linkedScroll: [...new Set(linked)],
	};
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
