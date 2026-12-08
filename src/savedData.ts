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
	return {
		leafIds: w.leafIds.filter((id): id is string => typeof id === "string" && id !== ""),
		scope: parseScope(w.scope),
		collapsed: { left: collapsed.left === true, right: collapsed.right === true },
	};
}

function parseScope(x: unknown): SavedScope {
	const s = asRecord(x);
	if (!s || typeof s.path !== "string" || !s.path) return null;
	return { path: s.path, locked: s.locked === true };
}

function asRecord(x: unknown): Record<string, unknown> | null {
	return typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
}
