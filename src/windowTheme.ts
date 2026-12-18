import { App, Component, Notice, Plugin } from "obsidian";
import { GROUP_CHANGE_EVENT, PREFS_CHANGE_EVENT } from "./events";
import type { Persistence } from "./persistence";
import type { WindowTheme as Theme } from "./savedData";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";

const LIGHT = "theme-light";
const DARK = "theme-dark";

/**
 * Light or dark per window: a window can use the light or the dark theme
 * whatever Obsidian uses, say a light window on a projector next to a dark
 * one to write in. Kept per window number (1 is the main window), after a
 * restart too. A combined window takes the choice of the number on screen.
 *
 * Obsidian marks light or dark with a class on each window's body, and
 * copies the main window's classes into every pop-out whenever its styles
 * change; themes, snippets and Style Settings follow that class. So the
 * chosen class is put back each time Obsidian changes it.
 */
export class WindowThemes extends Component {
	/** Windows we watch, with the observer that puts their class back. */
	private watched = new Map<Window, MutationObserver>();
	/** Windows we changed, to give back to Obsidian's theme. */
	private themed = new Set<Window>();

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
		for (const name of ["layout-change", "css-change", GROUP_CHANGE_EVENT, PREFS_CHANGE_EVENT] as const) {
			this.registerEvent(workspace.on(name as "layout-change", () => this.apply()));
		}
	}

	onunload(): void {
		for (const observer of this.watched.values()) observer.disconnect();
		this.watched.clear();
		const own = this.obsidianTheme();
		for (const win of this.themed) if (!win.closed) paint(win, own);
		this.themed.clear();
	}

	numberOf(win: Window): number | null {
		return win === window ? 1 : this.groups.numberOf(win);
	}

	themeOf(number: number): Theme | null {
		return this.persistence.prefs().windowTheme[String(number)] ?? null;
	}

	async setTheme(number: number, theme: Theme | null): Promise<void> {
		await this.persistence.updatePrefs((p) => {
			if (theme) p.windowTheme[String(number)] = theme;
			else delete p.windowTheme[String(number)];
		});
	}

	/** Light or dark as Obsidian's appearance setting has it. */
	private obsidianTheme(): Theme {
		const config = (this.app.vault as unknown as { getConfig?: (k: string) => unknown }).getConfig?.("theme");
		if (config === "moonstone") return "light";
		if (config === "obsidian") return "dark";
		return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
	}

	/** What `win` should be, or null to leave it to Obsidian. */
	private wanted(win: Window): Theme | null {
		const n = this.numberOf(win);
		const own = n === null ? null : this.themeOf(n);
		if (own) return own;
		// Pop-outs copy the main window's class: with the main window changed, give them Obsidian's back.
		if (win !== window && this.themeOf(1)) return this.obsidianTheme();
		return null;
	}

	apply(): void {
		const wins = new Set<Window>([window, ...this.manager.getManagedWindows().map((m) => m.win)]);
		for (const [win, observer] of [...this.watched]) {
			if (wins.has(win) && !win.closed) continue;
			observer.disconnect();
			this.watched.delete(win);
			this.themed.delete(win);
		}
		for (const win of wins) {
			const theme = this.wanted(win);
			if (theme) {
				paint(win, theme);
				this.themed.add(win);
				this.watch(win);
			} else if (this.themed.delete(win)) {
				paint(win, win === window ? this.obsidianTheme() : this.mainTheme());
			}
		}
		const any = this.themed.size > 0;
		if (!any) for (const observer of this.watched.values()) observer.disconnect();
		if (!any) this.watched.clear();
	}

	private mainTheme(): Theme {
		return window.document.body.hasClass(DARK) ? "dark" : "light";
	}

	/** Put the class back when Obsidian copies the main window's classes over it. */
	private watch(win: Window): void {
		if (this.watched.has(win)) return;
		const observer = new MutationObserver(() => {
			const theme = this.wanted(win);
			if (theme && !isPainted(win, theme)) paint(win, theme);
		});
		observer.observe(win.document.body, { attributes: true, attributeFilter: ["class"] });
		this.watched.set(win, observer);
	}
}

function isPainted(win: Window, theme: Theme): boolean {
	const body = win.document.body;
	return body.hasClass(theme === "dark" ? DARK : LIGHT) && !body.hasClass(theme === "dark" ? LIGHT : DARK);
}

function paint(win: Window, theme: Theme): void {
	const body = win.document.body;
	if (!body || isPainted(win, theme)) return;
	body.toggleClass(DARK, theme === "dark");
	body.toggleClass(LIGHT, theme === "light");
}

export function addThemeCommands(plugin: Plugin, themes: WindowThemes): void {
	const choices: { id: string; name: string; theme: Theme | null; done: (n: number) => string }[] = [
		{ id: "light-theme-in-window", name: "Use the light theme in this window", theme: "light", done: (n) => `window ${n} uses the light theme.` },
		{ id: "dark-theme-in-window", name: "Use the dark theme in this window", theme: "dark", done: (n) => `window ${n} uses the dark theme.` },
		{ id: "obsidian-theme-in-window", name: "Use Obsidian's theme in this window", theme: null, done: (n) => `window ${n} follows Obsidian's theme again.` },
	];
	for (const c of choices) {
		plugin.addCommand({
			id: c.id,
			name: c.name,
			checkCallback: (checking) => {
				const n = themes.numberOf(activeWindow);
				if (n === null || themes.themeOf(n) === c.theme) return false;
				if (!checking) void themes.setTheme(n, c.theme).then(() => new Notice(`Multi Window: ${c.done(n)}`));
				return true;
			},
		});
	}
}
