// The shape of the plugin's data.json, and reading it back safely.
// No Obsidian imports, so it can be unit tested.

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

export interface SavedData {
	/** The main window's folder. */
	main: { scope: SavedScope };
	windows: SavedWindow[];
}

/**
 * Read data.json as loaded by `Plugin.loadData()`. It may be missing, from
 * an older version or edited by hand: anything that doesn't fit is dropped
 * or replaced with a default, never passed on.
 */
export function parseSavedData(data: unknown): SavedData {
	const d = asRecord(data);
	const windows = Array.isArray(d?.windows) ? d.windows.map(parseWindow).filter((w): w is SavedWindow => w !== null) : [];
	return { main: { scope: parseScope(asRecord(d?.main)?.scope) }, windows };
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
