import { App, Component, Notice, Plugin } from "obsidian";
import { GROUP_CHANGE_EVENT, PREFS_CHANGE_EVENT } from "./events";
import type { Persistence } from "./persistence";
import type { Side } from "./savedData";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";

/** On the <html> of a window in focus mode (not its body: Obsidian copies the main window's body classes into pop-outs). */
const FOCUS_CLASS = "mw-focus";
const SIDES: Side[] = ["left", "right"];

/**
 * Focus mode per window: hides that window's sidebars, ribbon, tabs and
 * status bar, leaving just the note; turning it off brings back what was
 * there. Kept per window number (1 is the main window), after a restart too,
 * with which sidebars were open so they come back.
 */
export class WindowFocus extends Component {
	private focused = new Set<Window>();

	constructor(
		private app: App,
		private manager: WindowManager,
		private groups: WindowGroups,
		private persistence: Persistence,
	) {
		super();
	}

	onload(): void {
		const { workspace } = this.app;
		workspace.onLayoutReady(() => this.apply());
		for (const name of ["layout-change", GROUP_CHANGE_EVENT, PREFS_CHANGE_EVENT] as const) {
			this.registerEvent(workspace.on(name as "layout-change", () => this.apply()));
		}
	}

	onunload(): void {
		for (const win of this.focused) win.document.documentElement.removeClass(FOCUS_CLASS);
		this.focused.clear();
	}

	numberOf(win: Window): number | null {
		return win === window ? 1 : this.groups.numberOf(win);
	}

	isFocused(number: number): boolean {
		return !!this.persistence.prefs().focusMode[String(number)];
	}

	/** Turn focus mode on or off in `win`. */
	async toggle(win: Window): Promise<boolean | null> {
		const n = this.numberOf(win);
		if (n === null) return null;
		const on = !this.isFocused(n);
		if (on) {
			const open = { left: !this.isCollapsed(win, "left"), right: !this.isCollapsed(win, "right") };
			await this.persistence.updatePrefs((p) => {
				p.focusMode[String(n)] = open;
			});
			for (const side of SIDES) if (open[side]) this.setCollapsed(win, side, true);
		} else {
			const open = this.persistence.prefs().focusMode[String(n)];
			await this.persistence.updatePrefs((p) => {
				delete p.focusMode[String(n)];
			});
			for (const side of SIDES) if (open?.[side]) this.setCollapsed(win, side, false);
		}
		this.app.workspace.trigger("resize");
		return on;
	}

	apply(): void {
		const wins = new Set<Window>([window, ...this.manager.getManagedWindows().map((m) => m.win)]);
		for (const win of wins) {
			const n = this.numberOf(win);
			const on = n !== null && this.isFocused(n);
			win.document.documentElement.toggleClass(FOCUS_CLASS, on);
			if (on) this.focused.add(win);
			else this.focused.delete(win);
		}
		for (const win of [...this.focused]) if (!wins.has(win) || win.closed) this.focused.delete(win);
	}

	private isCollapsed(win: Window, side: Side): boolean {
		if (win === window) return this.split(side).collapsed;
		const m = this.manager.managedFor(win);
		return !m || this.manager.isCollapsed(m, side);
	}

	private setCollapsed(win: Window, side: Side, collapsed: boolean): void {
		if (win === window) {
			const split = this.split(side);
			if (collapsed) split.collapse();
			else split.expand();
			return;
		}
		const m = this.manager.managedFor(win);
		if (m) this.manager.setCollapsed(m, side, collapsed);
	}

	private split(side: Side) {
		return side === "left" ? this.app.workspace.leftSplit : this.app.workspace.rightSplit;
	}
}

export function addFocusCommand(plugin: Plugin, focus: WindowFocus): void {
	plugin.addCommand({
		id: "toggle-focus-mode",
		name: "Turn focus mode on or off in this window",
		checkCallback: (checking) => {
			const win = activeWindow;
			const n = focus.numberOf(win);
			if (n === null) return false;
			if (!checking) {
				void focus.toggle(win).then((on) => {
					if (on !== null) new Notice(on ? `Multi Window: focus mode in window ${n}. Run this command again to leave it.` : `Multi Window: window ${n} is back to normal.`);
				});
			}
			return true;
		},
	});
}
