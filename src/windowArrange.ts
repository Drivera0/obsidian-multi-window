import { App, Notice, Plugin } from "obsidian";
import { arrange, Arrangement } from "./arrange";
import { electronWindowOf, NativeWindow, screenWorkArea } from "./internals/electron";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";

/**
 * Arrange windows: put the main window and every Multi Window window side by
 * side, or in a grid, on the screen the window you're in is on. The main
 * window comes first, then the others by number.
 */
export function arrangeWindows(app: App, manager: WindowManager, groups: WindowGroups, arrangement: Arrangement, from: Window): boolean {
	const wins = [
		window,
		...manager
			.getManagedWindows()
			.map((m) => m.win)
			.sort((a, b) => (groups.numberOf(a) ?? 99) - (groups.numberOf(b) ?? 99)),
	];
	const natives = wins.map(electronWindowOf).filter((w): w is NativeWindow => w !== null);
	if (natives.length !== wins.length) return false;
	const area = screenWorkArea(electronWindowOf(from) ?? natives[0]);
	if (!area) return false;
	const rects = arrange(area, wins.length, arrangement);
	natives.forEach((w, i) => {
		if (w.isMaximized()) w.unmaximize();
		if (w.isFullScreen()) w.setFullScreen(false);
		w.setBounds(rects[i]);
	});
	app.workspace.trigger("resize");
	return true;
}

export function addArrangeCommands(plugin: Plugin, manager: WindowManager, groups: WindowGroups): void {
	const command = (id: string, name: string, arrangement: Arrangement) =>
		plugin.addCommand({
			id,
			name,
			checkCallback: (checking) => {
				if (manager.getManagedWindows().length === 0) return false;
				if (!checking && !arrangeWindows(plugin.app, manager, groups, arrangement, activeWindow)) {
					new Notice("Multi Window: these windows can't be arranged here.");
				}
				return true;
			},
		});
	command("arrange-windows-side-by-side", "Arrange windows side by side", "columns");
	command("arrange-windows-grid", "Arrange windows in a grid", "grid");
}
