// The plugin's data.json: read once, migrated to the current schema, and
// written through a queue so saves never overlap.
// No Obsidian imports, so it can be unit tested.

import { parseSavedData, SavedData } from "./savedData";

/**
 * Version of the data.json shape, saved as `version`. Add one when a saved
 * field changes meaning or moves, with a step in MIGRATIONS that brings the
 * version before it up to date. A new optional field needs neither: the
 * parser gives it a default.
 */
export const SCHEMA_VERSION = 1;

type Raw = Record<string, unknown>;

/**
 * One step per version: MIGRATIONS[n] turns data of version n into version
 * n + 1. Version 0 is data saved up to 0.23.0, which had no `version`; its
 * shape is the same as version 1.
 */
const MIGRATIONS: ((data: Raw) => Raw)[] = [(data) => data];

/** What reads and writes data.json: `Plugin.loadData` and `saveData` in the plugin. */
export interface StoreIO {
	load(): Promise<unknown>;
	save(data: unknown): Promise<void>;
}

/** The version data.json was saved with: 0 when it has none or it is not a version. */
export function versionOf(raw: unknown): number {
	const version = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Raw).version : undefined;
	return typeof version === "number" && Number.isInteger(version) && version >= 0 ? version : 0;
}

/**
 * Bring loaded data up to SCHEMA_VERSION, one step at a time, and read it
 * safely. Data from a newer version of the plugin is read as it is: what
 * this version knows is kept, the rest is dropped at the next save.
 */
export function migrate(raw: unknown): SavedData {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return parseSavedData(undefined);
	let data = raw as Raw;
	for (let version = versionOf(raw); version < SCHEMA_VERSION; version++) data = MIGRATIONS[version](data);
	return parseSavedData(data);
}

export class Store {
	private current: SavedData = parseSavedData(undefined);
	private loading: Promise<SavedData> | null = null;
	/** The write in progress, with any writes asked for meanwhile. */
	private writing: Promise<void> | null = null;
	/** Did the data change after the write in progress read it? */
	private stale = false;

	constructor(private io: StoreIO) {}

	/** The data as it is now: the defaults until `load()` is done. Change it, then call `write()`. */
	get data(): SavedData {
		return this.current;
	}

	/** Read data.json. Only the first call reads it; the others wait for that one. */
	load(): Promise<SavedData> {
		this.loading ??= this.io.load().then((raw) => (this.current = migrate(raw)));
		return this.loading;
	}

	/**
	 * Write the data as it is now. One write runs at a time: asked again
	 * while one is running, a single write of the latest data follows it,
	 * so an older write can never land after a newer one.
	 */
	write(): Promise<void> {
		if (this.writing) {
			this.stale = true;
			return this.writing;
		}
		this.writing = this.drain().finally(() => (this.writing = null));
		return this.writing;
	}

	private async drain(): Promise<void> {
		do {
			this.stale = false;
			await this.io.save({ version: SCHEMA_VERSION, ...this.current });
		} while (this.stale);
	}
}
