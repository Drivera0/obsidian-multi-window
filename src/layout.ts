// Column width math for our windows. No Obsidian imports, so it can be unit tested.

/** One top-level column of a window, as applyWidths sees it. */
export interface ColumnInfo {
	sidebar: boolean;
	/** False while the column is collapsed. */
	shown: boolean;
	/** For a sidebar, the pixel width it should keep; for other columns, their width now. */
	width: number;
}

/**
 * Pixel widths for each column of a window `total` px wide. Sidebars keep
 * their width; the other columns share what is left (at least `minRoom` px)
 * in proportion to their width now, or equally when none has a width.
 */
export function columnWidths(columns: ColumnInfo[], total: number, minRoom: number): number[] {
	const fixed = columns.filter((c) => c.sidebar && c.shown).reduce((sum, c) => sum + c.width, 0);
	const others = columns.filter((c) => !c.sidebar);
	const now = others.map((c) => (c.shown ? c.width : 0));
	const nowSum = now.reduce((a, b) => a + b, 0);
	const room = Math.max(total - fixed, minRoom);
	return columns.map((c) => {
		if (c.sidebar) return c.width;
		const i = others.indexOf(c);
		return nowSum > 0 ? (now[i] / nowSum) * room : room / others.length;
	});
}

/**
 * Obsidian stores each column's size as a percentage (0-100, exclusive) and
 * drops anything else, so turn pixel widths into percentages between 0.5
 * and 99.5. A column with no width gets null (leave its size alone).
 */
export function toPercents(widths: number[]): (number | null)[] {
	const sum = widths.reduce((a, b) => a + Math.max(b, 0), 0);
	return widths.map((w) => (sum > 0 && w > 0 ? Math.min(Math.max((100 * w) / sum, 0.5), 99.5) : null));
}
