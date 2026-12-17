import { App, Component, setIcon, setTooltip, View } from "obsidian";
import { SCOPE_CHANGE_EVENT } from "./events";
import type { FolderScope } from "./folderScope";
import { filterSearchResults, rerunSearch } from "./internals";
import { isSameOrInside } from "./paths";

/** View type of the core Search panel. */
const SEARCH = "search";

interface Scoped {
	undo: () => void;
	bar: HTMLElement;
	/** The folder results were last filtered to, or null for the whole vault. */
	folder: string | null;
	/** The user widened this panel to the whole vault, until its window's folder changes. */
	wide: boolean;
}

/**
 * Search per window: a core Search panel in a window that shows only one
 * folder (see folderScope.ts) finds notes in that folder only. A bar at the
 * top says so, with a button to search the whole vault from that panel
 * instead. The query itself is not changed.
 */
export class ScopedSearch extends Component {
	private views = new Map<View, Scoped>();

	constructor(
		private app: App,
		private scope: FolderScope,
	) {
		super();
	}

	onload(): void {
		const { workspace, vault } = this.app;
		workspace.onLayoutReady(() => this.update());
		// A Search panel opened, closed or moved to another window (Obsidian 1.16 can do that).
		this.registerEvent(workspace.on("layout-change", () => this.update()));
		this.registerEvent(
			workspace.on(SCOPE_CHANGE_EVENT, (win) => {
				for (const [view, s] of this.views) if (view.containerEl.win === win) s.wide = false;
				this.update();
			}),
		);
		this.registerEvent(vault.on("rename", () => this.update()));
	}

	onunload(): void {
		for (const [view, s] of this.views) {
			s.undo();
			s.bar.remove();
			if (s.folder) rerunSearch(view);
		}
		this.views.clear();
	}

	/** The folder `view`'s results are limited to now, or null for the whole vault. */
	private folderOf(view: View): string | null {
		if (this.views.get(view)?.wide) return null;
		return this.scope.get(view.containerEl.win)?.folder.path ?? null;
	}

	update(): void {
		const seen = new Set<View>();
		for (const leaf of this.app.workspace.getLeavesOfType(SEARCH)) {
			const view = leaf.view;
			if (view?.getViewType() !== SEARCH) continue; // not loaded yet
			seen.add(view);
			let s = this.views.get(view);
			if (!s) {
				const undo = filterSearchResults(view, (path) => {
					const folder = this.folderOf(view);
					return !folder || isSameOrInside(path, folder);
				});
				if (!undo) continue;
				s = { undo, bar: createDiv({ cls: "mw-scope-bar mw-search-scope" }), folder: null, wide: false };
				this.views.set(view, s);
			}
			this.drawBar(view, s);
			const folder = this.folderOf(view);
			if (folder !== s.folder) {
				s.folder = folder;
				rerunSearch(view);
			}
		}
		for (const [view, s] of [...this.views]) {
			if (seen.has(view)) continue;
			s.undo();
			s.bar.remove();
			this.views.delete(view);
		}
	}

	private drawBar(view: View, s: Scoped): void {
		const scope = this.scope.get(view.containerEl.win);
		const { bar } = s;
		if (!scope) {
			bar.remove();
			return;
		}
		// Under the search box, above the results.
		const results = view.containerEl.querySelector(".search-result-container");
		if (results?.parentElement && bar.nextElementSibling !== results) results.parentElement.insertBefore(bar, results);

		const key = `${scope.folder.path}\n${s.wide}`;
		if (bar.dataset.key === key) return;
		bar.dataset.key = key;
		bar.empty();
		setIcon(bar.createDiv({ cls: "mw-scope-bar-icon" }), s.wide ? "vault" : "folder-search");
		const nameEl = bar.createDiv({ cls: "mw-scope-bar-name", text: s.wide ? "Whole vault" : `In ${scope.folder.name}` });
		setTooltip(nameEl, s.wide ? "This panel searches the whole vault" : `This panel finds notes in "${scope.folder.path}" only`, {
			placement: "bottom",
		});
		const button = bar.createDiv({ cls: "mw-scope-bar-actions" }).createDiv({ cls: "clickable-icon" });
		setIcon(button, s.wide ? "folder-open" : "x");
		setTooltip(button, s.wide ? `Search only in "${scope.folder.name}"` : "Search the whole vault", { placement: "bottom" });
		button.addEventListener("click", (evt) => {
			evt.stopPropagation();
			s.wide = !s.wide;
			this.update();
		});
	}
}
