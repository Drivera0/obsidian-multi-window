// The app object: status bar, settings and help, core plugins, dragging. See shared.ts.

import type { App } from "obsidian";
import { asElement, internal, warnOnce } from "./shared";

// ---- app ----------------------------------------------------------------------

interface AppInternals {
	statusBar: { containerEl?: unknown };
	commands: { executeCommandById?: (id: string) => unknown };
	setting: { open?: () => void };
	openHelp: () => void;
	openVaultChooser: () => void;
	showInFolder: (path: string) => void;
	plugins: { getPlugin?: (id: string) => unknown };
}

// ---- status bar -------------------------------------------------------------------

/** The main window's status bar element (`app.statusBar.containerEl`). */
export function getStatusBarEl(app: App): HTMLElement | null {
	const el = asElement(internal<AppInternals>(app)?.statusBar?.containerEl);
	if (el) return el;
	const found = document.body.querySelector<HTMLElement>(":scope > .status-bar");
	if (!found) warnOnce("App.statusBar");
	return found;
}

// ---- app actions used by the vault profile ---------------------------------------

function runCommand(app: App, id: string): void {
	try {
		internal<AppInternals>(app)?.commands?.executeCommandById?.(id);
	} catch (err) {
		warnOnce(`command ${id}`, err);
	}
}

/**
 * Call an internal app action. If it is missing or throws (its signature
 * changed), warn once and fall back to the command that does the same.
 */
function callOrRun(app: App, key: string, call: (() => unknown) | null, command: string): void {
	if (!call) return runCommand(app, command);
	try {
		void Promise.resolve(call()).catch((err) => warnOnce(key, err));
	} catch (err) {
		warnOnce(key, err);
		runCommand(app, command);
	}
}

export function openSettings(app: App): void {
	const setting = internal<AppInternals>(app)?.setting;
	callOrRun(app, "App.setting.open", typeof setting?.open === "function" ? () => setting.open?.() : null, "app:open-settings");
}

export function openHelp(app: App): void {
	const a = internal<AppInternals>(app);
	callOrRun(app, "App.openHelp", typeof a?.openHelp === "function" ? () => a.openHelp?.() : null, "app:open-help");
}

export function openVaultChooser(app: App): void {
	const a = internal<AppInternals>(app);
	callOrRun(app, "App.openVaultChooser", typeof a?.openVaultChooser === "function" ? () => a.openVaultChooser?.() : null, "app:open-vault");
}

/** Reveal the vault folder in the system file manager. */
export function showVaultInFolder(app: App): boolean {
	const a = internal<AppInternals>(app);
	if (typeof a?.showInFolder !== "function") {
		warnOnce("App.showInFolder");
		return false;
	}
	try {
		void Promise.resolve(a.showInFolder("")).catch((err) => warnOnce("App.showInFolder", err));
		return true;
	} catch (err) {
		warnOnce("App.showInFolder", err);
		return false;
	}
}

/**
 * Tie a menu to the element that opened it (`Menu.setParentElement`), so the
 * element shows as pressed while the menu is open, like Obsidian's own menus.
 */
export function setMenuParent(menu: unknown, el: HTMLElement): void {
	const m = internal<{ setParentElement: (el: HTMLElement) => unknown }>(menu);
	if (typeof m?.setParentElement !== "function") return warnOnce("Menu.setParentElement");
	try {
		m.setParentElement(el);
	} catch (err) {
		warnOnce("Menu.setParentElement", err);
	}
}

/** The loaded instance of community plugin `id`, or null if it is not enabled. */
export function getCommunityPlugin(app: App, id: string): object | null {
	try {
		return internal<object>(internal<AppInternals>(app)?.plugins?.getPlugin?.(id));
	} catch (err) {
		warnOnce("app.plugins.getPlugin", err);
		return null;
	}
}

// ---- Templates core plugin -------------------------------------------------------

/** The date and time formats set in the Templates core plugin, or null for each one not set. */
export function getTemplateFormats(app: App): { date: string | null; time: string | null } {
	try {
		const plugins = internal<{ internalPlugins: { getPluginById: (id: string) => unknown } }>(app)?.internalPlugins;
		const instance = internal<{ instance: unknown }>(plugins?.getPluginById?.("templates"))?.instance;
		const options = internal<{ dateFormat: unknown; timeFormat: unknown }>(internal<{ options: unknown }>(instance)?.options);
		const str = (x: unknown) => (typeof x === "string" && x.trim() ? x : null);
		return { date: str(options?.dateFormat), time: str(options?.timeFormat) };
	} catch (err) {
		warnOnce("Templates plugin options", err);
		return { date: null, time: null };
	}
}

// ---- Quick switcher -------------------------------------------------------------------

/**
 * The prototype of the core quick switcher's modal (`switcher` internal
 * plugin, `instance.QuickSwitcherModal`), to wrap its methods for every
 * quick switcher opened from then on. Null if it isn't there.
 */
export function quickSwitcherPrototype(app: App): object | null {
	try {
		const plugins = internal<{ plugins: Record<string, unknown> }>(internal<{ internalPlugins: unknown }>(app)?.internalPlugins);
		const instance = internal<{ instance: unknown }>(plugins?.plugins?.switcher)?.instance;
		const modal = internal<{ QuickSwitcherModal: unknown }>(instance)?.QuickSwitcherModal;
		const proto = typeof modal === "function" ? (modal as { prototype: unknown }).prototype : null;
		if (!proto || typeof internal<{ getSuggestions: unknown }>(proto)?.getSuggestions !== "function") {
			warnOnce("QuickSwitcherModal");
			return null;
		}
		return proto;
	} catch (err) {
		warnOnce("QuickSwitcherModal", err);
		return null;
	}
}

/** The path of the note being dragged with Obsidian's drag manager (from the file explorer, Search, a link...), or null. */
export function draggedPath(app: App): string | null {
	try {
		const d = internal<{ type?: unknown; file?: unknown; linktext?: unknown; sourcePath?: unknown }>(internal<{ dragManager: { draggable: unknown } }>(app)?.dragManager?.draggable);
		if (!d) return null;
		if (d.type === "file") {
			const path = internal<{ path: unknown }>(d.file)?.path;
			return typeof path === "string" ? path : null;
		}
		if (d.type === "link" && typeof d.linktext === "string") {
			const file = app.metadataCache.getFirstLinkpathDest(d.linktext.split("#")[0], typeof d.sourcePath === "string" ? d.sourcePath : "");
			return file?.path ?? null;
		}
		return null;
	} catch (err) {
		warnOnce("app.dragManager", err);
		return null;
	}
}
