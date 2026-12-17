import { App, Component, Notice, Plugin } from "obsidian";
import { nextZoom } from "./colors";
import { GROUP_CHANGE_EVENT, PREFS_CHANGE_EVENT } from "./events";
import type { Persistence } from "./persistence";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";

/**
 * Zoom per window: each window can be zoomed in or out on its own (Obsidian's
 * own zoom applies to every window at once). Kept per window number, so a
 * window keeps its zoom after a restart; 1 is the main window. A combined
 * window takes the zoom of the number on screen. Done with CSS `zoom` on the
 * window's body, on top of Obsidian's zoom.
 */
export class WindowZoom extends Component {
	private zoomed = new Set<Window>();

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
		for (const win of this.zoomed) this.paint(win, 1);
		this.zoomed.clear();
	}

	/** The number of `win` (1 for the main window), or null if it isn't one of ours. */
	numberOf(win: Window): number | null {
		return win === window ? 1 : this.groups.numberOf(win);
	}

	zoomOf(number: number): number {
		return this.persistence.prefs().windowZoom[String(number)] ?? 1;
	}

	/** Change the zoom of window `number` to `to(its zoom)`, worked out when saved (so quick presses add up). Returns the new zoom. */
	async changeZoom(number: number, to: (zoom: number) => number): Promise<number> {
		let next = 1;
		await this.persistence.updatePrefs((p) => {
			const key = String(number);
			next = to(p.windowZoom[key] ?? 1);
			if (Math.abs(next - 1) < 0.001) delete p.windowZoom[key];
			else p.windowZoom[key] = next;
		});
		return next;
	}

	apply(): void {
		const wins = new Set<Window>([window, ...this.manager.getManagedWindows().map((m) => m.win)]);
		for (const win of wins) {
			const n = this.numberOf(win);
			this.paint(win, n === null ? 1 : this.zoomOf(n));
		}
		for (const win of [...this.zoomed]) if (!wins.has(win) || win.closed) this.zoomed.delete(win);
	}

	private paint(win: Window, zoom: number): void {
		const body = win.document.body;
		if (!body) return;
		if (Math.abs(zoom - 1) < 0.001) {
			if (!this.zoomed.has(win)) return;
			body.setCssProps({ zoom: "" });
			this.zoomed.delete(win);
		} else {
			body.setCssProps({ zoom: String(zoom) });
			this.zoomed.add(win);
		}
		// Let views that measure themselves (editors, canvas, graph) measure again.
		this.app.workspace.trigger("resize");
	}
}

export function addZoomCommands(plugin: Plugin, zoom: WindowZoom): void {
	const change = (to: (current: number) => number) => (checking: boolean) => {
		const n = zoom.numberOf(activeWindow);
		if (n === null) return false;
		if (!checking) void zoom.changeZoom(n, to).then((next) => new Notice(`Multi Window: window ${n} at ${Math.round(next * 100)}%.`, 1500));
		return true;
	};
	plugin.addCommand({ id: "zoom-in-window", name: "Zoom in this window", checkCallback: change((z) => nextZoom(z, 1)) });
	plugin.addCommand({ id: "zoom-out-window", name: "Zoom out this window", checkCallback: change((z) => nextZoom(z, -1)) });
	plugin.addCommand({ id: "reset-window-zoom", name: "Reset this window's zoom", checkCallback: change(() => 1) });
}
