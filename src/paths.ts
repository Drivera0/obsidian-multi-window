// Vault path helpers. No Obsidian imports, so they can be unit tested.

/** Is `path` the file or folder at `folderPath`, or inside that folder? Vault paths, "/"-separated. */
export function isSameOrInside(path: string, folderPath: string): boolean {
	return path === folderPath || path.startsWith(folderPath + "/");
}
