// Where to put windows when arranging them (see windowArrange.ts). No Obsidian imports, so it can be unit tested.

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** "columns": side by side. "grid": as square as possible, filling rows left to right. */
export type Arrangement = "columns" | "grid";

/** The columns and rows `count` windows are arranged in. */
export function gridShape(count: number, arrangement: Arrangement): { columns: number; rows: number } {
	if (count <= 0) return { columns: 0, rows: 0 };
	if (arrangement === "columns") return { columns: count, rows: 1 };
	const columns = Math.ceil(Math.sqrt(count));
	return { columns, rows: Math.ceil(count / columns) };
}

/**
 * Split `area` (a screen's work area) into `count` rectangles, in order. In a
 * grid whose last row isn't full, the windows in it share the row's width.
 * Sizes are whole pixels and the rectangles cover the area exactly.
 */
export function arrange(area: Rect, count: number, arrangement: Arrangement): Rect[] {
	const { columns, rows } = gridShape(count, arrangement);
	const rects: Rect[] = [];
	const cut = (start: number, length: number, parts: number, i: number) => {
		const a = start + Math.round((length * i) / parts);
		const b = start + Math.round((length * (i + 1)) / parts);
		return [a, b - a];
	};
	for (let row = 0; row < rows; row++) {
		const inRow = Math.min(columns, count - row * columns);
		const [y, height] = cut(area.y, area.height, rows, row);
		for (let col = 0; col < inRow; col++) {
			const [x, width] = cut(area.x, area.width, inRow, col);
			rects.push({ x, y, width, height });
		}
	}
	return rects;
}

/**
 * `rect` moved (and shrunk if needed) to lie inside `area`, for a window saved
 * on a screen that is now gone or smaller.
 */
export function clampRect(rect: Rect, area: Rect): Rect {
	const width = Math.min(rect.width, area.width);
	const height = Math.min(rect.height, area.height);
	const x = Math.min(Math.max(rect.x, area.x), area.x + area.width - width);
	const y = Math.min(Math.max(rect.y, area.y), area.y + area.height - height);
	return { x, y, width, height };
}
