// What a feature is, and loading a list of them.
// Type-only imports, so it can be unit tested.

import type { App, Plugin, TFolder } from "obsidian";
import type { FolderScope } from "./folderScope";
import type { Saved } from "./saved";
import type { Sessions } from "./sessions";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";

/** What every feature is built on: made once by the plugin, before any feature loads. */
export interface Core {
	app: App;
	/** Features add their commands, events and child components to it, so they unload with the plugin. */
	plugin: Plugin;
	manager: WindowManager;
	scope: FolderScope;
	groups: WindowGroups;
	/** What the user saved or chose: layouts, sessions, templates, choices. */
	saved: Saved;
	sessions: Sessions;
	openNewWindow: () => Promise<void>;
	/** Open a new window that shows only `folder`, locked. */
	openFolderWindow: (folder: TFolder) => Promise<void>;
}

/**
 * One thing the plugin does (a window's color, linked scrolling, Search per
 * window...), set up from the core alone. The list in features.ts is every
 * feature there is, in the order they load.
 */
export interface Feature<C = Core> {
	/** Names the feature in the console when it fails to load. */
	id: string;
	load(core: C): void;
}

/**
 * Load `features` in order. One that throws is reported and skipped: the
 * others still load, so a feature broken by an Obsidian update costs that
 * feature and not the plugin. Returns the ids that failed.
 */
export function loadFeatures<C>(features: readonly Feature<C>[], core: C, onError: (id: string, err: unknown) => void): string[] {
	const failed: string[] = [];
	for (const feature of features) {
		try {
			feature.load(core);
		} catch (err) {
			failed.push(feature.id);
			onError(feature.id, err);
		}
	}
	return failed;
}
