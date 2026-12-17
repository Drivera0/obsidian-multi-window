// Vault path helpers. No Obsidian imports, so they can be unit tested.

/** Is `path` the file or folder at `folderPath`, or inside that folder? Vault paths, "/"-separated. */
export function isSameOrInside(path: string, folderPath: string): boolean {
	return path === folderPath || path.startsWith(folderPath + "/");
}

/** The template of the innermost folder with one that contains `path`. */
export function templateFor(templates: Readonly<Record<string, string>>, path: string): string | null {
	let best: string | null = null;
	for (const folder of Object.keys(templates)) {
		if (isSameOrInside(path, folder) && (best === null || folder.length > best.length)) best = folder;
	}
	return best === null ? null : templates[best];
}

/** Point every `file` path in saved layout JSON through `move`. True if any changed. */
export function renameInLayout(node: unknown, move: (path: string) => string): boolean {
	if (Array.isArray(node)) return node.map((x) => renameInLayout(x, move)).some(Boolean);
	if (typeof node !== "object" || node === null) return false;
	const obj = node as Record<string, unknown>;
	let changed = false;
	for (const [key, value] of Object.entries(obj)) {
		if (key === "file" && typeof value === "string") {
			const next = move(value);
			if (next !== value) {
				obj[key] = next;
				changed = true;
			}
		} else if (renameInLayout(value, move)) changed = true;
	}
	return changed;
}

/** Why `name` can't be a file or folder name (on any system Obsidian runs on), or null. */
export function nameProblem(name: string): string | null {
	if (/[\\/:*?"<>|]/.test(name)) return `A name can't contain any of these: \\ / : * ? " < > |`;
	if (name.startsWith(".")) return "A name can't start with a dot.";
	return null;
}

/** A search query matching the notes in `folder` and its subfolders, and nothing else. */
export function folderQuery(folder: string): string {
	const escaped = folder.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
	return `path:/^${escaped}\\//`;
}
