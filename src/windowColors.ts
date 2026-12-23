import { App, Component, FuzzySuggestModal, Notice, Plugin, TFolder } from "obsidian";
import { ColorName, COLORS, FolderColor, windowColor } from "./colors";
import { GROUP_CHANGE_EVENT, PREFS_CHANGE_EVENT, SCOPE_CHANGE_EVENT } from "./events";
import type { FolderScope } from "./folderScope";
import type { Saved } from "./saved";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";

/** On the body of a window that has a color. */
const COLORED_CLASS = "mw-colored-window";

/** CSS for a color: Obsidian's own `--color-<name>` variables, so it fits every theme. */
export function colorCss(color: ColorName, prop: string): Record<string, string> {
	return { [prop]: `var(--color-${color})`, [`${prop}-rgb`]: `var(--color-${color}-rgb)` };
}

/**
 * Window colors: each window gets a color, shown as a strip along the top of
 * the window and on its number badge, so you can tell windows apart at a
 * glance. Pop-outs are colored by their number; a folder can have a color of
 * its own (or none), which every window showing it uses.
 */
export class WindowColors extends Component {
	private colored = new Set<Window>();

	constructor(
		private app: App,
		private manager: WindowManager,
		private groups: WindowGroups,
		private scope: FolderScope,
		private saved: Saved,
	) {
		super();
	}

	onload(): void {
		const { workspace } = this.app;
		workspace.onLayoutReady(() => this.apply());
		for (const name of ["layout-change", GROUP_CHANGE_EVENT, SCOPE_CHANGE_EVENT, PREFS_CHANGE_EVENT] as const) {
			this.registerEvent(workspace.on(name as "layout-change", () => this.apply()));
		}
	}

	onunload(): void {
		for (const win of this.colored) this.paint(win, null);
		this.colored.clear();
	}

	/** The color of window `number` showing `folder`, or null. */
	colorOf(number: number | null, folder: string | null): ColorName | null {
		const prefs = this.saved.prefs.get();
		return windowColor(number, folder, prefs.folderColors, prefs.autoColors);
	}

	apply(): void {
		const wins = new Set<Window>([window, ...this.manager.windows.all().map((m) => m.win)]);
		for (const win of wins) {
			const number = win === window ? 1 : this.groups.numberOf(win);
			this.paint(win, this.colorOf(number, this.scope.get(win)?.folder.path ?? null));
		}
		for (const win of [...this.colored]) if (!wins.has(win) || win.closed) this.colored.delete(win);
	}

	private paint(win: Window, color: ColorName | null): void {
		// On <html>, not the body: Obsidian copies the main window's body classes and variables into pop-outs.
		const body = win.document.documentElement;
		if (color) {
			body.setCssProps(colorCss(color, "--mw-window-color"));
			body.addClass(COLORED_CLASS);
			this.colored.add(win);
		} else if (this.colored.has(win) || body.hasClass(COLORED_CLASS)) {
			body.setCssProps({ "--mw-window-color": "", "--mw-window-color-rgb": "" });
			body.removeClass(COLORED_CLASS);
			this.colored.delete(win);
		}
	}
}

export const AUTO = "auto";
type Choice = FolderColor | typeof AUTO;
export const COLOR_LABEL: Record<Choice, string> = {
	auto: "Automatic (by window number)",
	none: "No color",
	red: "Red",
	orange: "Orange",
	yellow: "Yellow",
	green: "Green",
	cyan: "Cyan",
	blue: "Blue",
	purple: "Purple",
	pink: "Pink",
};

/** Ask for the color of windows showing `folder`, and save it. */
export function chooseFolderColor(app: App, saved: Saved, folder: TFolder): void {
	new ColorSuggestModal(app, folder.name, (choice) => {
		void saved.prefs.update((p) => {
			if (choice === AUTO) delete p.folderColors[folder.path];
			else p.folderColors[folder.path] = choice;
		});
	}).open();
}

export function addColorCommands(plugin: Plugin, scope: FolderScope, saved: Saved): void {
	plugin.addCommand({
		id: "choose-window-color",
		name: "Choose the color of this window's folder",
		checkCallback: (checking) => {
			const folder = scope.get(activeWindow)?.folder;
			if (!folder) return false;
			if (!checking) chooseFolderColor(plugin.app, saved, folder);
			return true;
		},
	});
	plugin.addCommand({
		id: "toggle-window-colors",
		name: "Turn automatic window colors on or off",
		callback: () => {
			const on = !saved.prefs.get().autoColors;
			void saved.prefs.update((p) => {
				p.autoColors = on;
			});
			new Notice(
				on
					? "Multi Window: windows are colored by their number."
					: "Multi Window: windows are no longer colored by number. Folders with a color of their own keep it.",
			);
		},
	});
}

class ColorSuggestModal extends FuzzySuggestModal<Choice> {
	constructor(
		app: App,
		folder: string,
		private onChoose: (choice: Choice) => void,
	) {
		super(app);
		this.setPlaceholder(`Color for windows showing "${folder}"…`);
	}

	getItems(): Choice[] {
		return [AUTO, "none", ...COLORS];
	}

	getItemText(choice: Choice): string {
		return COLOR_LABEL[choice];
	}

	onChooseItem(choice: Choice): void {
		this.onChoose(choice);
	}
}
