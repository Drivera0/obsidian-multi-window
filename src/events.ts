import type { EventRef, TFolder, Workspace } from "obsidian";

/** A window's folder or lock changed. */
export const SCOPE_CHANGE_EVENT = "multi-window:scope-change";
/** A sidebar of one of our windows was shown or hidden. */
export const SIDEBAR_TOGGLE_EVENT = "multi-window:sidebar-toggle";
/** Windows were combined, switched, separated or renumbered. */
export const GROUP_CHANGE_EVENT = "multi-window:group-change";
/** The saved choices (window colors, zoom...) were read from data.json, or changed. */
export const PREFS_CHANGE_EVENT = "multi-window:prefs-change";

/**
 * What each event tells its listeners. The events are triggered on Obsidian's
 * workspace: the core says what happened, and features that care listen,
 * without the core knowing which features there are.
 */
export interface MultiWindowEvents {
	[SCOPE_CHANGE_EVENT]: {
		win: Window;
		/** The window's folder and lock now, or null when it shows the whole vault. */
		scope: { folder: TFolder; locked: boolean } | null;
		/**
		 * "folder": the window shows another folder, or the whole vault.
		 * "lock": only the lock changed.
		 * "redraw": nothing changed for this window; a folder was renamed, so names shown need redoing.
		 */
		reason: "folder" | "lock" | "redraw";
	};
	[SIDEBAR_TOGGLE_EVENT]: { win: Window; side: "left" | "right"; collapsed: boolean };
	/** `win`: a window that changed. */
	[GROUP_CHANGE_EVENT]: { win: Window };
	/**
	 * No detail on purpose: every listener redoes what it shows from all the
	 * choices, which is cheap, and cannot miss a choice it depends on.
	 */
	[PREFS_CHANGE_EVENT]: Record<string, never>;
}

export type MultiWindowEvent = keyof MultiWindowEvents;

/** Trigger `name` on the workspace with what it tells listeners. */
export function emit<K extends MultiWindowEvent>(workspace: Workspace, name: K, detail: MultiWindowEvents[K]): void {
	workspace.trigger(name, detail);
}

declare module "obsidian" {
	interface Workspace {
		on<K extends MultiWindowEvent>(name: K, callback: (detail: MultiWindowEvents[K]) => unknown, ctx?: unknown): EventRef;
	}
}
