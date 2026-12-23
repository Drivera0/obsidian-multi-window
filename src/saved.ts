// What the user saved or chose, each kind on its own, kept in data.json by the Store.
// No Obsidian imports, so it can be unit tested.

import type { SavedData, SavedPrefs } from "./savedData";
import type { Store } from "./store";

/** Things saved under a name (window layouts, sessions). Names are unique: saving one again replaces it. */
export class NamedList<K extends "layouts" | "sessions"> {
	constructor(
		private store: Store,
		private key: K,
		private changed: () => void,
	) {}

	async all(): Promise<readonly SavedData[K][number][]> {
		return (await this.store.load())[this.key];
	}

	/** The list as it is now, without waiting: empty until data.json is read. */
	current(): readonly SavedData[K][number][] {
		return this.store.data[this.key];
	}

	/** Save `item`, in place of any saved one with the same name. */
	async save(item: SavedData[K][number]): Promise<void> {
		const list: { name: string }[] = (await this.store.load())[this.key];
		const index = list.findIndex((x) => x.name === item.name);
		if (index >= 0) list[index] = item;
		else list.push(item);
		this.changed();
		await this.store.write();
	}

	async delete(name: string): Promise<void> {
		const list: { name: string }[] = (await this.store.load())[this.key];
		const index = list.findIndex((x) => x.name === name);
		if (index >= 0) list.splice(index, 1);
		this.changed();
		await this.store.write();
	}
}

/** The template for new notes made in a window showing a folder: folder path → template note path. */
export class FolderTemplates {
	constructor(
		private store: Store,
		private changed: () => void,
	) {}

	async all(): Promise<Readonly<Record<string, string>>> {
		return (await this.store.load()).folderTemplates;
	}

	/** The templates as they are now, without waiting: none until data.json is read. */
	current(): Readonly<Record<string, string>> {
		return this.store.data.folderTemplates;
	}

	/** Set (or with null, remove) the template for new notes in `folder`. */
	async set(folder: string, template: string | null): Promise<void> {
		const { folderTemplates } = await this.store.load();
		if (template) folderTemplates[folder] = template;
		else delete folderTemplates[folder];
		this.changed();
		await this.store.write();
	}
}

/** Choices made with the plugin's commands and settings (colors, zoom, the reading window...). */
export class Prefs {
	constructor(
		private store: Store,
		private changed: () => void,
	) {}

	/** The choices as they are now: the defaults until data.json is read (`changed` is called then). */
	get(): Readonly<SavedPrefs> {
		return this.store.data.prefs;
	}

	async update(change: (prefs: SavedPrefs) => void): Promise<void> {
		change((await this.store.load()).prefs);
		this.changed();
		await this.store.write();
	}
}

/** Everything the user saved or chose. Windows open at the last quit are Persistence's (persistence.ts). */
export class Saved {
	readonly layouts: NamedList<"layouts">;
	readonly sessions: NamedList<"sessions">;
	readonly templates: FolderTemplates;
	readonly prefs: Prefs;
	private loading: Promise<void> | null = null;
	private listeners = new Set<() => void>();

	/** `prefsChanged` is called when the choices are read from data.json, and each time they change. */
	constructor(
		private store: Store,
		private prefsChanged: () => void,
	) {
		const any = () => this.listeners.forEach((listener) => listener());
		this.layouts = new NamedList(store, "layouts", any);
		this.sessions = new NamedList(store, "sessions", any);
		this.templates = new FolderTemplates(store, any);
		this.prefs = new Prefs(store, () => this.choicesChanged());
	}

	/**
	 * Call `listener` after anything saved is read from data.json or changes
	 * (for what shows all of it, like the settings page). Returns a function
	 * that stops it. Features that depend on the choices listen for the
	 * prefs-change event instead.
	 */
	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => void this.listeners.delete(listener);
	}

	private choicesChanged(): void {
		this.prefsChanged();
		this.listeners.forEach((listener) => listener());
	}

	/** Read data.json, once; `prefsChanged` follows, once. */
	loaded(): Promise<void> {
		this.loading ??= this.store.load().then(() => this.choicesChanged());
		return this.loading;
	}

	/** Follow a renamed file or folder in folder templates, colors and home notes. */
	async renamePaths(move: (path: string) => string): Promise<void> {
		const data = await this.store.load();
		let changed = false;
		const remap = <T>(map: Record<string, T>, value: (v: T) => T): Record<string, T> => {
			const next: Record<string, T> = {};
			for (const [key, v] of Object.entries(map)) {
				const k = move(key);
				const nv = value(v);
				if (k !== key || nv !== v) changed = true;
				next[k] = nv;
			}
			return next;
		};
		const templates = remap(data.folderTemplates, (t) => move(t));
		const colors = remap(data.prefs.folderColors, (c) => c);
		const homes = remap(data.prefs.homeNotes, (h) => move(h));
		if (!changed) return;
		data.folderTemplates = templates;
		data.prefs.folderColors = colors;
		data.prefs.homeNotes = homes;
		this.choicesChanged();
		await this.store.write();
	}
}
