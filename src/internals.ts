/*
 * ============================================================================
 *  UNDOCUMENTED OBSIDIAN INTERNALS
 * ============================================================================
 *  Everything in this module touches APIs that are NOT part of the public
 *  obsidian.d.ts. Every function:
 *    - checks at runtime that the internal it needs exists,
 *    - never throws (errors are caught and logged once),
 *    - returns a value telling the caller whether it worked, so the caller
 *      can fall back to public-API behaviour.
 *  If an Obsidian update breaks something here, the feature degrades instead
 *  of the plugin crashing. Keep ALL internal access in this file.
 * ============================================================================
 */

import type { WorkspaceLeaf } from "obsidian";

const warned = new Set<string>();

function warnOnce(key: string, err?: unknown): void {
	if (warned.has(key)) return;
	warned.add(key);
	console.warn(`[multi-window] internal API unavailable: ${key}`, err ?? "");
}

/**
 * Set the relative size (flex-grow) of the tab group that contains `leaf`
 * within its parent split. Obsidian uses `WorkspaceItem.setDimension(n)`.
 * Fallback: set flex-grow on the tab group's container element directly
 * (works visually but is not saved in the layout).
 */
export function setTabGroupSize(leaf: WorkspaceLeaf, flexGrow: number): boolean {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const parent = leaf.parent as any;
	try {
		if (parent && typeof parent.setDimension === "function") {
			parent.setDimension(flexGrow);
			return true;
		}
		warnOnce("WorkspaceItem.setDimension");
		const el: HTMLElement | undefined = parent?.containerEl;
		if (el?.style) el.style.flexGrow = String(flexGrow);
	} catch (err) {
		warnOnce("WorkspaceItem.setDimension", err);
	}
	return false;
}
