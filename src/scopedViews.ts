import { App, Component, setIcon, setTooltip, View } from "obsidian";
import { SCOPE_CHANGE_EVENT } from "./events";
import type { FolderScope } from "./folderScope";

interface Scoped {
	undo: () => void;
	bar: HTMLElement;
	/** The folder the view was last limited to, or null for the whole vault. */
	folder: string | null;
	/** The user widened this view to the whole vault, until its window's folder changes. */
	wide: boolean;
}

/** What a scoped view's bar says. */
export interface BarText {
	/** Shown while the view is limited to the folder, e.g. "In Physics". */
	scoped: (folderName: string) => string;
	scopedTip: (folderPath: string) => string;
	wide: string;
	wideTip: string;
	/** Tooltips of the button that switches between the two. */
	widen: string;
	narrow: (folderName: string) => string;
}

/**
 * Core panels (Search, Graph, Tags...) in a window that shows only one folder
 * (see folderScope.ts) cover that folder only. A bar in the panel says so,
 * with a button to cover the whole vault from that panel instead. What the
 * user typed into the panel is not changed.
 *
 * A subclass says which views, how to limit one to a folder, how to make it
 * update, and where its bar goes.
 */
export abstract class ScopedViews extends Component {
	private views = new Map<View, Scoped>();

	constructor(
		protected app: App,
		protected scope: FolderScope,
		private viewType: string,
		private barClass: string,
		private text: BarText,
	) {
		super();
	}

	/** Limit `view` to the folder `folderOf()` returns each time (null: whole vault). Returns an undo, or null if it can't. */
	protected abstract limit(view: View, folderOf: () => string | null): (() => void) | null;
	/** Make `view` show its results again, after its folder changed. */
	protected abstract refresh(view: View): void;
	/** Put the bar where it belongs in `view` (called on every update, so keep it cheap). */
	protected abstract placeBar(view: View, bar: HTMLElement): void;

	onload(): void {
		const { workspace, vault } = this.app;
		workspace.onLayoutReady(() => this.update());
		// A panel opened, closed or moved to another window (Obsidian 1.16 can do that).
		this.registerEvent(workspace.on("layout-change", () => this.update()));
		this.registerEvent(
			workspace.on(SCOPE_CHANGE_EVENT, ({ win }) => {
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
			if (s.folder) this.refresh(view);
		}
		this.views.clear();
	}

	/** The folder `view` is limited to now, or null for the whole vault. */
	folderOf(view: View): string | null {
		if (this.views.get(view)?.wide) return null;
		return this.scope.get(view.containerEl.win)?.folder.path ?? null;
	}

	/** Cover the whole vault (true) or the window's folder (false) in `view`. */
	setWide(view: View, wide: boolean): void {
		const s = this.views.get(view);
		if (!s || s.wide === wide) return;
		s.wide = wide;
		this.update();
	}

	update(): void {
		const seen = new Set<View>();
		for (const leaf of this.app.workspace.getLeavesOfType(this.viewType)) {
			const view = leaf.view;
			if (view?.getViewType() !== this.viewType) continue; // not loaded yet
			seen.add(view);
			let s = this.views.get(view);
			if (!s) {
				const undo = this.limit(view, () => this.folderOf(view));
				if (!undo) continue;
				s = { undo, bar: createDiv({ cls: `mw-scope-bar ${this.barClass}` }), folder: null, wide: false };
				this.views.set(view, s);
			}
			this.drawBar(view, s);
			const folder = this.folderOf(view);
			if (folder !== s.folder) {
				s.folder = folder;
				this.refresh(view);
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
		this.placeBar(view, bar);
		const key = `${scope.folder.path}\n${s.wide}`;
		if (bar.dataset.key === key) return;
		bar.dataset.key = key;
		bar.empty();
		const { text } = this;
		setIcon(bar.createDiv({ cls: "mw-scope-bar-icon" }), s.wide ? "vault" : "folder-search");
		const nameEl = bar.createDiv({ cls: "mw-scope-bar-name", text: s.wide ? text.wide : text.scoped(scope.folder.name) });
		setTooltip(nameEl, s.wide ? text.wideTip : text.scopedTip(scope.folder.path), { placement: "bottom" });
		const button = bar.createDiv({ cls: "mw-scope-bar-actions" }).createDiv({ cls: "clickable-icon" });
		setIcon(button, s.wide ? "folder-open" : "x");
		setTooltip(button, s.wide ? text.narrow(scope.folder.name) : text.widen, { placement: "bottom" });
		button.addEventListener("click", (evt) => {
			evt.stopPropagation();
			this.setWide(view, !s.wide);
		});
	}
}
