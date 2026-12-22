import { App, Component, Notice, OpenViewState, parseLinktext, Plugin, TFile } from "obsidian";
import { PREFS_CHANGE_EVENT } from "./events";
import { wrapMethod } from "./internals/patch";
import type { Persistence } from "./persistence";
import type { WindowGroups } from "./windowGroups";
import { editorLeafOf, showWindow } from "./windowHotkeys";
import type { WindowManager } from "./windowManager";

/** On the <html> of the reading window (not its body: Obsidian copies the main window's body classes into pop-outs). */
const READING_CLASS = "mw-reading-window";

/**
 * A reading window: one window (by number; 1 is the main window) where links
 * clicked in the other windows open, like a preview pane on a second screen,
 * so the note you're writing in stays put. Only plain clicks: Ctrl/Cmd-click
 * (new tab), links within the same note and links to notes that don't exist
 * yet open as usual.
 */
export class ReadingWindow extends Component {
	private marked: Window | null = null;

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
		// Workspace.openLinkText is public API; clicking a link in a note calls it.
		const undo = wrapMethod(workspace, "openLinkText", (call, _self, args) => {
			const [linktext, sourcePath, newLeaf, state] = args as [unknown, unknown, unknown, OpenViewState | undefined];
			if (typeof linktext !== "string" || typeof sourcePath !== "string" || newLeaf) return call();
			const file = this.routedFile(linktext, sourcePath);
			if (!file) return call();
			return this.openThere(file, linktext, state);
		});
		if (undo) this.register(undo);
		workspace.onLayoutReady(() => this.mark());
		for (const name of ["layout-change", PREFS_CHANGE_EVENT] as const) {
			this.registerEvent(workspace.on(name as "layout-change", () => this.mark()));
		}
	}

	onunload(): void {
		this.marked?.document.documentElement.removeClass(READING_CLASS);
		this.marked = null;
	}

	/** The reading window's number, or null if there is none. */
	number(): number | null {
		return this.persistence.prefs().readingWindow;
	}

	async setNumber(number: number | null): Promise<void> {
		await this.persistence.updatePrefs((p) => {
			p.readingWindow = number;
		});
	}

	/** The note a link clicked now should open in the reading window, or null to open it as usual. */
	private routedFile(linktext: string, sourcePath: string): TFile | null {
		const n = this.number();
		if (n === null) return null;
		const target = this.groups.windowWith(n);
		if (!target || target === activeWindow) return null;
		const { path } = parseLinktext(linktext);
		if (!path) return null; // a heading or block in the same note
		return this.app.metadataCache.getFirstLinkpathDest(path, sourcePath);
	}

	private async openThere(file: TFile, linktext: string, state: OpenViewState | undefined): Promise<void> {
		const n = this.number();
		const win = n === null ? null : await showWindow(this.groups, n);
		const leaf = win && editorLeafOf(this.manager, win);
		if (!leaf) return;
		const { subpath } = parseLinktext(linktext);
		await leaf.openFile(file, { ...state, active: false, eState: { ...state?.eState, subpath: subpath || undefined } });
	}

	/** Mark the reading window (a small book icon on its number badge, see styles.css). */
	private mark(): void {
		const n = this.number();
		const win = n === null ? null : this.groups.windowWith(n);
		if (win === this.marked) return;
		this.marked?.document.documentElement.removeClass(READING_CLASS);
		win?.document.documentElement.addClass(READING_CLASS);
		this.marked = win;
	}
}

export function addReadingCommands(plugin: Plugin, reading: ReadingWindow, groups: WindowGroups): void {
	const numberHere = () => (activeWindow === window ? 1 : groups.numberOf(activeWindow));
	plugin.addCommand({
		id: "set-reading-window",
		name: "Open links from other windows in this window",
		checkCallback: (checking) => {
			const n = numberHere();
			if (n === null || reading.number() === n) return false;
			if (!checking) {
				void reading.setNumber(n).then(() => new Notice(`Multi Window: links clicked in other windows open in window ${n}.`));
			}
			return true;
		},
	});
	plugin.addCommand({
		id: "clear-reading-window",
		name: "Open links in the window they're clicked in",
		checkCallback: (checking) => {
			if (reading.number() === null) return false;
			if (!checking) void reading.setNumber(null).then(() => new Notice("Multi Window: links open in the window they're clicked in."));
			return true;
		},
	});
}
