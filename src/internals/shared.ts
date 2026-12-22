/*
 * ============================================================================
 *  UNDOCUMENTED OBSIDIAN INTERNALS
 * ============================================================================
 *  Everything in src/internals/ touches APIs that are NOT part of the public
 *  obsidian.d.ts. Every function:
 *    - checks at runtime that the internal it needs exists,
 *    - never throws (errors are caught and logged once),
 *    - returns a neutral value (null / false / []) when the internal is
 *      missing, so the caller can fall back to public-API behaviour.
 *  If an Obsidian update breaks something here, the feature degrades instead
 *  of the plugin crashing. Keep ALL internal access in this folder:
 *
 *    shared.ts     what the other files are built on (this file)
 *    workspace.ts  the layout tree, tabs, the ribbon, hooks on workspace methods
 *    app.ts        the app object: status bar, settings, core plugins, dragging
 *    explorer.ts   the core file explorer: one folder only, open folders per window
 *    views.ts      core sidebar views: outline and others, Search, backlinks, Bases, graph, tags, bookmarks
 *    plugins.ts    other plugins: Iconize, Folder Focus Mode, Smart Connections
 *    patch.ts      wrapping a method, and putting it back
 *    electron.ts   the native window and the screen
 *
 *  The shapes in each file describe what we expect to find. Every member is
 *  optional (see `internal()`) and checked before use.
 *
 *  Verified against Obsidian 1.15.1.
 * ============================================================================
 */

/** Constructors a pop-out window has of its own, so objects made with them belong to that window. */
export interface WindowConstructors {
	DragEvent: typeof DragEvent;
	MutationObserver: typeof MutationObserver;
}

const warned = new Set<string>();

export function warnOnce(key: string, err?: unknown): void {
	if (warned.has(key)) return;
	warned.add(key);
	console.warn(`[multi-window] internal API unavailable: ${key}`, err ?? "");
}

/** View `x` as an object that may have the members of `T`, or null if it is not an object. */
export function internal<T>(x: unknown): Partial<T> | null {
	return (typeof x === "object" || typeof x === "function") && x !== null ? x : null;
}

/** `x` if it is a DOM element. */
export function asElement(x: unknown): HTMLElement | null {
	return typeof x === "object" && x !== null && "classList" in x ? (x as HTMLElement) : null;
}
