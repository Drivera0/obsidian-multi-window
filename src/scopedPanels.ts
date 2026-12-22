import { App, getAllTags, View } from "obsidian";
import type { FolderScope } from "./folderScope";
import { baseResultsEl, BookmarkItem, filterBacklinks, filterBase, filterBookmarks, filterTagPane, refilterBookmarks, refreshBacklinks, refreshBase, refreshTagPane } from "./internals/views";
import { isSameOrInside } from "./paths";
import { ScopedViews } from "./scopedViews";

/** Put a panel's folder bar right above its list, under its header buttons. */
function aboveContent(view: View, bar: HTMLElement): void {
	const content = (view as View & { contentEl?: HTMLElement }).contentEl;
	const parent = content?.parentElement;
	if (content && parent && bar.nextElementSibling !== content) parent.insertBefore(bar, content);
}

/**
 * Tags per window: the Tags panel in a window that shows one folder lists
 * the tags used in that folder's notes, with their counts there.
 */
export class ScopedTags extends ScopedViews {
	constructor(app: App, scope: FolderScope) {
		super(app, scope, "tag", "mw-tags-scope", {
			scoped: (name) => `In ${name}`,
			scopedTip: (path) => `This panel lists tags used in "${path}" only`,
			wide: "Whole vault",
			wideTip: "This panel lists tags in the whole vault",
			widen: "List tags in the whole vault",
			narrow: (name) => `List only tags in "${name}"`,
		});
	}

	onload(): void {
		super.onload();
		// The panel redraws itself on these too, but only if Obsidian's own counts changed.
		this.registerEvent(this.app.metadataCache.on("resolved", () => this.refreshScoped()));
	}

	private refreshScoped(): void {
		for (const leaf of this.app.workspace.getLeavesOfType("tag")) if (this.folderOf(leaf.view)) this.refresh(leaf.view);
	}

	protected limit(view: View, folderOf: () => string | null): (() => void) | null {
		return filterTagPane(this.app, view, () => {
			const folder = folderOf();
			return folder ? this.countTags(folder) : null;
		});
	}

	/** Tag → number of uses in the notes in `folder`, like `metadataCache.getTags()` for the whole vault. */
	private countTags(folder: string): Record<string, number> {
		const counts: Record<string, number> = {};
		const { metadataCache, vault } = this.app;
		for (const file of vault.getMarkdownFiles()) {
			if (!isSameOrInside(file.path, folder)) continue;
			const cache = metadataCache.getFileCache(file);
			for (const tag of (cache && getAllTags(cache)) ?? []) counts[tag] = (counts[tag] ?? 0) + 1;
		}
		return counts;
	}

	protected refresh(view: View): void {
		refreshTagPane(view);
	}

	protected placeBar(view: View, bar: HTMLElement): void {
		// Right above the tag list (in the panel's content from Obsidian 1.16, directly in the panel before).
		const list = view.containerEl.querySelector(".tag-container");
		if (list?.parentElement && bar.nextElementSibling !== list) list.parentElement.insertBefore(bar, list);
	}
}

/**
 * Bookmarks per window: the Bookmarks panel in a window that shows one
 * folder shows the bookmarked notes, folders and headings in that folder.
 * Bookmarked searches, graphs and web pages still show; a group shows while
 * anything in it does.
 */
export class ScopedBookmarks extends ScopedViews {
	constructor(app: App, scope: FolderScope) {
		super(app, scope, "bookmarks", "mw-bookmarks-scope", {
			scoped: (name) => `In ${name}`,
			scopedTip: (path) => `This panel shows bookmarks in "${path}" only`,
			wide: "Whole vault",
			wideTip: "This panel shows all bookmarks",
			widen: "Show all bookmarks",
			narrow: (name) => `Show only bookmarks in "${name}"`,
		});
	}

	protected limit(view: View, folderOf: () => string | null): (() => void) | null {
		return filterBookmarks(view, () => {
			const folder = folderOf();
			if (!folder) return null;
			return (item: BookmarkItem) => {
				if (item.type === "group") return false; // shown while a bookmark in it is
				if (item.type === "file" || item.type === "folder") return !!item.path && isSameOrInside(item.path, folder);
				return true;
			};
		});
	}

	protected refresh(view: View): void {
		refilterBookmarks(view);
	}

	protected placeBar(view: View, bar: HTMLElement): void {
		aboveContent(view, bar);
	}
}

/**
 * Backlinks per window: a Backlinks panel in a window that shows only one
 * folder lists mentions from notes in that folder only, linked and unlinked,
 * with the same bar and button as Search.
 */
export class ScopedBacklinks extends ScopedViews {
	constructor(app: App, scope: FolderScope) {
		super(app, scope, "backlink", "mw-backlinks-scope", {
			scoped: (name) => `From ${name}`,
			scopedTip: (path) => `This panel lists mentions from notes in "${path}" only`,
			wide: "Whole vault",
			wideTip: "This panel lists mentions from the whole vault",
			widen: "Show mentions from the whole vault",
			narrow: (name) => `Show only mentions from "${name}"`,
		});
	}

	protected limit(view: View, folderOf: () => string | null): (() => void) | null {
		return filterBacklinks(view, (path) => {
			const folder = folderOf();
			return !folder || isSameOrInside(path, folder);
		});
	}

	protected refresh(view: View): void {
		refreshBacklinks(view);
	}

	protected placeBar(view: View, bar: HTMLElement): void {
		aboveContent(view, bar);
	}
}

/**
 * Bases per window: a Base (`.base` file) open in a window that shows only
 * one folder lists notes from that folder only, with the same bar and button
 * as Search. Bases embedded in notes are not changed.
 */
export class ScopedBases extends ScopedViews {
	constructor(app: App, scope: FolderScope) {
		super(app, scope, "bases", "mw-bases-scope", {
			scoped: (name) => `Notes in ${name}`,
			scopedTip: (path) => `This base lists notes in "${path}" only`,
			wide: "Whole vault",
			wideTip: "This base lists notes from the whole vault",
			widen: "List notes from the whole vault",
			narrow: (name) => `List only notes in "${name}"`,
		});
	}

	protected limit(view: View, folderOf: () => string | null): (() => void) | null {
		return filterBase(view, (path) => {
			const folder = folderOf();
			return !folder || isSameOrInside(path, folder);
		});
	}

	protected refresh(view: View): void {
		refreshBase(view);
	}

	protected placeBar(view: View, bar: HTMLElement): void {
		const results = baseResultsEl(view);
		const parent = results?.parentElement;
		if (results && parent) {
			if (bar.nextElementSibling !== results) parent.insertBefore(bar, results);
		} else {
			aboveContent(view, bar);
		}
	}
}
