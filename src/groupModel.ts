// Window groups: several windows combined into one, shown one at a time.
// The bookkeeping lives here, with no Obsidian imports, so it can be unit tested.

/**
 * One window of a group. `snapshot` holds its saved layout while another
 * window of the group is shown, and is null for the one on screen.
 */
export interface Member<S> {
	/** The number on its badge ("Window 3"). Kept while it exists, even when combined. */
	number: number;
	snapshot: S | null;
}

/** The smallest number from `start` up that is not in `used`. The main window is 1. */
export function lowestFree(used: Iterable<number>, start = 2): number {
	const taken = new Set(used);
	let n = start;
	while (taken.has(n)) n++;
	return n;
}

/** Index of the member on screen, or -1. */
export function shownIndex<S>(members: Member<S>[]): number {
	return members.findIndex((m) => m.snapshot === null);
}

/**
 * Which member to show when the one at `index` leaves the group: the next
 * one, or the previous one if it was last (like closing a tab). -1 if none is left.
 */
export function neighborIndex(length: number, index: number): number {
	if (length <= 1) return -1;
	return index < length - 1 ? index + 1 : index - 1;
}

/**
 * Give every member a distinct number. Members keep theirs where they can;
 * `keep` (the window just restored from disk) wins a clash, and the other
 * member gets the lowest free number. Returns the members whose number changed.
 */
export function resolveNumbers<S>(groups: Member<S>[][], keep: Member<S>[] = []): Member<S>[] {
	const all = groups.flat();
	const order = [...keep, ...all.filter((m) => !keep.includes(m))];
	const used = new Set<number>();
	const clashing: Member<S>[] = [];
	for (const m of order) {
		if (Number.isInteger(m.number) && m.number >= 2 && !used.has(m.number)) used.add(m.number);
		else clashing.push(m);
	}
	for (const m of clashing) {
		m.number = lowestFree(used);
		used.add(m.number);
	}
	return clashing;
}
