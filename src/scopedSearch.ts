import { App, View } from "obsidian";
import type { FolderScope } from "./folderScope";
import { filterSearchResults, rerunSearch } from "./internals/views";
import { isSameOrInside } from "./paths";
import { ScopedViews } from "./scopedViews";

/**
 * Search per window: a core Search panel in a window that shows only one
 * folder finds notes in that folder only. A bar under the search box says
 * so, with a button to search the whole vault from that panel instead.
 */
export class ScopedSearch extends ScopedViews {
	constructor(app: App, scope: FolderScope) {
		super(app, scope, "search", "mw-search-scope", {
			scoped: (name) => `In ${name}`,
			scopedTip: (path) => `This panel finds notes in "${path}" only`,
			wide: "Whole vault",
			wideTip: "This panel searches the whole vault",
			widen: "Search the whole vault",
			narrow: (name) => `Search only in "${name}"`,
		});
	}

	protected limit(view: View, folderOf: () => string | null): (() => void) | null {
		return filterSearchResults(view, (path) => {
			const folder = folderOf();
			return !folder || isSameOrInside(path, folder);
		});
	}

	protected refresh(view: View): void {
		rerunSearch(view);
	}

	protected placeBar(view: View, bar: HTMLElement): void {
		// Under the search box, above the results.
		const results = view.containerEl.querySelector(".search-result-container");
		if (results?.parentElement && bar.nextElementSibling !== results) results.parentElement.insertBefore(bar, results);
	}
}
