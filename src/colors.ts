// Window colors (see windowColors.ts). No Obsidian imports, so it can be unit tested.
import { templateFor } from "./paths";

/** Obsidian's own accent colors, as `--color-<name>` and `--color-<name>-rgb` in every theme. */
export const COLORS = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"] as const;
export type ColorName = (typeof COLORS)[number];
/** What a folder's windows are colored: a color, or "none" for no color at all. */
export type FolderColor = ColorName | "none";

export function isFolderColor(x: unknown): x is FolderColor {
	return x === "none" || COLORS.includes(x as ColorName);
}

/** The automatic color of window `n`, from its number. The main window (1) has none. */
export function autoColor(n: number): ColorName | null {
	return Number.isInteger(n) && n >= 2 ? COLORS[(n - 2) % COLORS.length] : null;
}

/**
 * The color of window `number` showing `folder` (null: the whole vault): the
 * color chosen for that folder or the nearest folder above it with one, else
 * the automatic color if those are on.
 */
export function windowColor(
	number: number | null,
	folder: string | null,
	folderColors: Readonly<Record<string, FolderColor>>,
	auto: boolean,
): ColorName | null {
	const chosen = folder ? (templateFor(folderColors, folder) as FolderColor | null) : null;
	if (chosen === "none") return null;
	if (chosen) return chosen;
	return auto && number !== null ? autoColor(number) : null;
}
