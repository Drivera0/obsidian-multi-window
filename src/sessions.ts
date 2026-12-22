import { App, FuzzySuggestModal, Notice, Plugin, TFolder } from "obsidian";
import { clampRect } from "./arrange";
import type { FolderScope } from "./folderScope";
import { electronWindowOf, workAreaNear } from "./internals/electron";
import { choose, confirm, promptText } from "./modals";
import type { Persistence } from "./persistence";
import type { SavedBounds, SavedScope, SavedSession, SessionWindow } from "./savedData";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";

/** How long to wait for closed windows to be gone before opening a session in their place. */
const CLOSE_WAIT_MS = 3000;

/**
 * Sessions: every window at once, saved under a name and opened again in
 * one go. A saved window layout covers one window; a session covers all of
 * them: each window's tabs, sidebars, folder and lock, its place on screen,
 * the windows combined in it, and the zoom, reading window and linked
 * scrolling of their numbers. The main window's folder and place are saved
 * too; its tabs are left to Obsidian (and its Workspaces core plugin).
 */
export class Sessions {
	constructor(
		private app: App,
		private manager: WindowManager,
		private groups: WindowGroups,
		private scope: FolderScope,
		private persistence: Persistence,
	) {}

	/** Every window as it is now, as a session named `name`. */
	capture(name: string): SavedSession {
		const windows: SessionWindow[] = [];
		const wins = this.groups.windows().sort((a, b) => (this.groups.numberOf(a) ?? 0) - (this.groups.numberOf(b) ?? 0));
		for (const win of wins) {
			const group = this.groups.groupOf(win);
			if (group) windows.push({ ...group, bounds: boundsOf(win) });
		}
		const numbers = new Set([1, ...windows.flatMap((w) => w.members.map((m) => m.number))]);
		const prefs = this.persistence.prefs();
		const zoom: Record<string, number> = {};
		for (const [n, z] of Object.entries(prefs.windowZoom)) if (numbers.has(Number(n))) zoom[n] = z;
		const main = this.scope.get(window);
		return {
			name,
			main: { scope: main ? { path: main.folder.path, locked: main.locked } : null, bounds: boundsOf(window) },
			windows,
			zoom,
			readingWindow: prefs.readingWindow !== null && numbers.has(prefs.readingWindow) ? prefs.readingWindow : null,
			linkedScroll: prefs.linkedScroll.filter((n) => numbers.has(n)),
		};
	}

	/**
	 * Open `session`. With `replace`, the open pop-outs close first and the
	 * main window takes the session's folder and place; otherwise the
	 * session's windows open next to the open ones, with new numbers where
	 * theirs are taken. Resolves with how many windows could not be opened.
	 */
	async open(session: SavedSession, replace: boolean): Promise<number> {
		if (replace) {
			await this.closeAll();
			this.setScope(window, session.main.scope);
			if (session.main.bounds) placeWindow(window, session.main.bounds);
		}
		// Saved number → number it has now. The main window is always 1.
		const numbers = new Map<number, number>([[1, 1]]);
		let failed = 0;
		for (const w of session.windows) {
			const size = w.bounds ? { width: w.bounds.width, height: w.bounds.height } : null;
			let opened: Awaited<ReturnType<WindowGroups["openGroup"]>> = null;
			try {
				opened = await this.groups.openGroup(w.members, w.shown, size);
			} catch (err) {
				console.error("[multi-window] could not open a session window", err);
			}
			if (!opened) {
				failed++;
				continue;
			}
			for (const [from, to] of opened.numbers) numbers.set(from, to);
			if (w.bounds) placeWindow(opened.win, w.bounds);
		}
		await this.persistence.updatePrefs((prefs) => {
			for (const [from, to] of numbers) {
				if (to === 1 && !replace) continue;
				const zoom = session.zoom[from];
				if (zoom) prefs.windowZoom[to] = zoom;
				else delete prefs.windowZoom[to];
			}
			const reading = session.readingWindow === null ? undefined : numbers.get(session.readingWindow);
			if (reading !== undefined && (reading !== 1 || replace)) prefs.readingWindow = reading;
			else if (replace) prefs.readingWindow = null;
			const linked = session.linkedScroll.map((n) => numbers.get(n)).filter((n): n is number => n !== undefined && (n !== 1 || replace));
			prefs.linkedScroll = [...new Set([...(replace ? [] : prefs.linkedScroll), ...linked])];
		});
		this.app.workspace.trigger("resize");
		return failed;
	}

	/** Whether any pop-out of ours is open. */
	hasWindows(): boolean {
		return this.groups.windows().length > 0;
	}

	private setScope(win: Window, saved: SavedScope): void {
		const folder = saved ? this.app.vault.getAbstractFileByPath(saved.path) : null;
		if (saved && folder instanceof TFolder) this.scope.set(win, folder, saved.locked);
		else this.scope.set(win, null);
	}

	/** Close every pop-out of ours and wait until they are gone, so their numbers are free. */
	private async closeAll(): Promise<void> {
		for (const m of this.manager.getManagedWindows()) m.win.close();
		for (const end = Date.now() + CLOSE_WAIT_MS; Date.now() < end && this.groups.windows().length; ) {
			await new Promise((r) => window.setTimeout(r, 100));
		}
	}
}

/** A plain copy of `win`'s place on screen: Electron's object belongs to the window and is gone when it closes. */
function boundsOf(win: Window): SavedBounds | null {
	const b = electronWindowOf(win)?.getBounds();
	return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
}

/** Put `win` at `bounds`, moved onto a screen that is there now if needed. */
function placeWindow(win: Window, bounds: SavedBounds): void {
	const native = electronWindowOf(win);
	if (!native) return;
	const area = workAreaNear(bounds);
	if (native.isMaximized()) native.unmaximize();
	if (native.isFullScreen()) native.setFullScreen(false);
	native.setBounds(area ? clampRect(bounds, area) : bounds);
}

export function addSessionCommands(plugin: Plugin, sessions: Sessions, persistence: Persistence): void {
	const { app } = plugin;
	plugin.addCommand({
		id: "save-session",
		name: "Save all windows as a session",
		callback: () => void saveSession(app, sessions, persistence),
	});
	plugin.addCommand({
		id: "open-session",
		name: "Open a session",
		callback: () => void chooseSession(app, persistence, "Open a session…", (s) => void openSession(app, sessions, s)),
	});
	plugin.addCommand({
		id: "delete-session",
		name: "Delete a session",
		callback: () =>
			void chooseSession(app, persistence, "Delete a session…", (s) => {
				void (async () => {
					if (!(await confirm(app, "Delete session", `Delete the session "${s.name}"? Open windows are not affected.`))) return;
					await persistence.deleteSession(s.name);
					new Notice(`Multi Window: deleted the session "${s.name}".`);
				})();
			}),
	});
}

async function saveSession(app: App, sessions: Sessions, persistence: Persistence): Promise<void> {
	const name = (await promptText(app, "Save all windows as a session", ""))?.trim();
	if (!name) return;
	const existing = (await persistence.sessions()).some((s) => s.name === name);
	if (existing && !(await confirm(app, "Replace session", `A session named "${name}" exists. Replace it?`, "Replace"))) return;
	const session = sessions.capture(name);
	await persistence.saveSession(session);
	const count = session.windows.length + 1;
	new Notice(`Multi Window: saved ${count} window${count === 1 ? "" : "s"} as "${name}". Open them with "Open a session".`);
}

async function openSession(app: App, sessions: Sessions, session: SavedSession): Promise<void> {
	let replace = false;
	if (sessions.hasWindows()) {
		const choice = await choose(app, `Open "${session.name}"`, "Close the windows open now, or keep them and open the session's windows next to them?", [
			"Replace open windows",
			"Keep open windows",
		]);
		if (choice === null) return;
		replace = choice === 0;
	}
	try {
		const failed = await sessions.open(session, replace);
		if (failed) new Notice(`Multi Window: ${failed} window${failed === 1 ? "" : "s"} of "${session.name}" could not be opened. See the developer console for details.`);
	} catch (err) {
		console.error("[multi-window] could not open session", err);
		new Notice(`Multi Window: could not open the session "${session.name}". See the developer console for details.`);
	}
}

async function chooseSession(app: App, persistence: Persistence, placeholder: string, onChoose: (s: SavedSession) => void): Promise<void> {
	const list = await persistence.sessions();
	if (!list.length) {
		new Notice('Multi Window: no sessions yet. Use "Save all windows as a session" first.');
		return;
	}
	new SessionSuggestModal(app, [...list], placeholder, onChoose).open();
}

class SessionSuggestModal extends FuzzySuggestModal<SavedSession> {
	constructor(
		app: App,
		private list: SavedSession[],
		placeholder: string,
		private onChoose: (s: SavedSession) => void,
	) {
		super(app);
		this.setPlaceholder(placeholder);
	}

	getItems(): SavedSession[] {
		return this.list;
	}

	getItemText(s: SavedSession): string {
		const count = s.windows.length + 1;
		return `${s.name}  (${count} window${count === 1 ? "" : "s"})`;
	}

	onChooseItem(s: SavedSession): void {
		this.onChoose(s);
	}
}
