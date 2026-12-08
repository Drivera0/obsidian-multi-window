import type { EventRef } from "obsidian";

/** Triggered on the workspace when a window's folder or lock changes. Argument: that window. */
export const SCOPE_CHANGE_EVENT = "multi-window:scope-change";
/** Triggered on the workspace when a sidebar of a pop-out is shown or hidden. Argument: that window. */
export const SIDEBAR_TOGGLE_EVENT = "multi-window:sidebar-toggle";

/** Triggered on the workspace when windows are combined, switched or separated, or renumbered. Argument: a window that changed. */
export const GROUP_CHANGE_EVENT = "multi-window:group-change";

export type MultiWindowEvent = typeof SCOPE_CHANGE_EVENT | typeof SIDEBAR_TOGGLE_EVENT | typeof GROUP_CHANGE_EVENT;

declare module "obsidian" {
	interface Workspace {
		on(name: MultiWindowEvent, callback: (win: Window) => unknown, ctx?: unknown): EventRef;
	}
}
