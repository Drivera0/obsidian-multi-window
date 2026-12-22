import { App, View } from "obsidian";
import type { FolderScope } from "./folderScope";
import { filterGraph, refilterGraph } from "./internals/views";
import { folderQuery } from "./paths";
import { ScopedViews } from "./scopedViews";

/**
 * Graph per window: the core graph view in a window that shows only one
 * folder shows that folder's notes only. A bar in its top-left corner says
 * so, with a button to show the whole vault's graph there instead. The
 * graph's own filters and color groups keep working on top.
 */
export class ScopedGraph extends ScopedViews {
	constructor(app: App, scope: FolderScope) {
		super(app, scope, "graph", "mw-graph-scope", {
			scoped: (name) => `In ${name}`,
			scopedTip: (path) => `This graph shows notes in "${path}" only`,
			wide: "Whole vault",
			wideTip: "This graph shows the whole vault",
			widen: "Show the whole vault",
			narrow: (name) => `Show only "${name}"`,
		});
	}

	protected limit(view: View, folderOf: () => string | null): (() => void) | null {
		return filterGraph(view, () => {
			const folder = folderOf();
			return folder ? folderQuery(folder) : null;
		});
	}

	protected refresh(view: View): void {
		refilterGraph(view);
	}

	protected placeBar(view: View, bar: HTMLElement): void {
		const content = (view as View & { contentEl?: HTMLElement }).contentEl ?? view.containerEl;
		if (bar.parentElement !== content) content.prepend(bar);
	}
}
