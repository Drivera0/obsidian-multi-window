import { App, Component, setIcon, setTooltip } from "obsidian";
import { GROUP_CHANGE_EVENT, SIDEBAR_TOGGLE_EVENT } from "./events";
import { getItemEl, getRibbonItems, getRibbonItemsEl } from "./internals/workspace";
import { StatusBarMirror } from "./statusBarMirror";
import { createVaultProfile } from "./vaultProfile";
import type { ManagedWindow, Side, WindowManager } from "./windowManager";

interface Chrome {
	workspaceEl: HTMLElement;
	ribbonEl: HTMLElement;
	actionsEl: HTMLElement;
	footerEl: HTMLElement;
	toggles: Record<Side, HTMLElement>;
	vaultProfileEl: HTMLElement;
	statusBar: StatusBarMirror;
	/** The sidebar columns we decorated, to undo even when the window is no longer ours. */
	columns: Partial<Record<Side, HTMLElement>>;
}

/**
 * Classes Obsidian puts on the main window's sidebars. Adding them to a
 * pop-out's sidebar columns makes Obsidian (and themes, and other plugins)
 * style them exactly like the main window's sidebars.
 */
const SIDEDOCK_CLASSES: Record<Side, string[]> = {
	left: ["mod-sidedock", "mod-left-split", "mod-primary-split", "mw-sidedock"],
	right: ["mod-sidedock", "mod-right-split", "mod-secondary-split", "mw-sidedock"],
};

/** Classes the main window's `.workspace` element gets while a sidebar is open. */
const OPEN_CLASSES: Record<Side, string[]> = {
	left: ["is-left-sidedock-open", "is-primary-sidedock-open"],
	right: ["is-right-sidedock-open", "is-secondary-sidedock-open"],
};

const SIDES: Side[] = ["left", "right"];

/**
 * Window "chrome" for managed pop-outs, built from the same elements and
 * classes as the main window so the two look and behave the same:
 * - the ribbon, with the left sidebar toggle at its top;
 * - the right sidebar toggle at the end of the top-right tab bar;
 * - sidebar columns styled as sidebars (icon tabs, no close buttons);
 * - the vault bar at the bottom of the left sidebar;
 * - the status bar.
 */
export class WindowChrome extends Component {
	private chrome = new Map<Window, Chrome>();
	private ribbonObserver: MutationObserver | null = null;
	/** A pending ribbon redraw: one for a burst of changes. A timer, so it runs even while the main window is minimized. */
	private ribbonFrame: number | null = null;
	private createdCallbacks: ((m: ManagedWindow, footerEl: HTMLElement) => void)[] = [];

	/** Run cb whenever chrome is added to a window (gets the ribbon footer element). */
	onChromeCreated(cb: (m: ManagedWindow, footerEl: HTMLElement) => void): void {
		this.createdCallbacks.push(cb);
	}

	constructor(
		private app: App,
		private manager: WindowManager,
	) {
		super();
	}

	onload(): void {
		const { workspace } = this.app;
		const refresh = () => this.refreshAll();
		workspace.onLayoutReady(refresh);
		this.registerEvent(workspace.on("layout-change", refresh));
		this.registerEvent(workspace.on("window-open", refresh));
		this.registerEvent(workspace.on("window-close", (_w, win) => this.remove(win)));
		this.registerEvent(workspace.on("resize", refresh));
		this.registerEvent(workspace.on(SIDEBAR_TOGGLE_EVENT, refresh));
		// Right after a switch, in the same frame, so the vault bar and toggles never pop in late.
		this.registerEvent(workspace.on(GROUP_CHANGE_EVENT, refresh));

		// Re-render ribbons when plugins add, remove, reorder or hide main ribbon buttons.
		workspace.onLayoutReady(() => {
			const itemsEl = getRibbonItemsEl(workspace);
			if (!itemsEl) return;
			this.ribbonObserver = new MutationObserver(() => this.scheduleRibbons());
			this.ribbonObserver.observe(itemsEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
		});
	}

	onunload(): void {
		this.ribbonObserver?.disconnect();
		if (this.ribbonFrame !== null) window.clearTimeout(this.ribbonFrame);
		this.ribbonFrame = null;
		for (const win of [...this.chrome.keys()]) this.remove(win);
	}

	// ---- per window ------------------------------------------------------------

	private refreshAll(): void {
		const managed = this.manager.getManagedWindows();
		const live = new Set(managed.map((m) => m.win));
		for (const win of [...this.chrome.keys()]) if (!live.has(win)) this.remove(win);
		managed.forEach((m) => {
			const chrome = this.ensure(m);
			if (!chrome) return;
			this.decorate(m, chrome);
			// Wait a frame so positions are measured after Obsidian's own layout pass.
			m.win.requestAnimationFrame(() => {
				// The chrome may have been removed or rebuilt in the meantime.
				if (this.chrome.get(m.win) === chrome) this.placeRightToggle(m, chrome);
			});
		});
	}

	private ensure(m: ManagedWindow): Chrome | null {
		let chrome = this.chrome.get(m.win);
		const rootEl = getItemEl(m.container);
		const workspaceEl = rootEl?.parentElement;
		if (!rootEl || !workspaceEl) return null;
		if (chrome && chrome.ribbonEl.isConnected) return chrome;
		if (chrome) this.remove(m.win);

		// Same element and classes as the main window's ribbon (`mod-primary`).
		const ribbonEl = workspaceEl.createDiv({ cls: "workspace-ribbon side-dock-ribbon mod-primary mw-ribbon" });
		workspaceEl.insertBefore(ribbonEl, rootEl);
		const left = this.makeToggle(m.win, "left");
		ribbonEl.appendChild(left);
		const actionsEl = ribbonEl.createDiv({ cls: "side-dock-actions" });
		const footerEl = ribbonEl.createDiv({ cls: "side-dock-settings" });

		chrome = {
			workspaceEl,
			ribbonEl,
			actionsEl,
			footerEl,
			toggles: { left, right: this.makeToggle(m.win, "right") },
			vaultProfileEl: createVaultProfile(this.app),
			statusBar: new StatusBarMirror(this.app, m.win),
			columns: {},
		};
		this.chrome.set(m.win, chrome);
		this.renderRibbon(m, chrome);
		for (const cb of this.createdCallbacks) cb(m, chrome.footerEl);
		return chrome;
	}

	private remove(win: Window): void {
		const chrome = this.chrome.get(win);
		if (!chrome) return;
		chrome.ribbonEl.remove();
		chrome.toggles.left.remove();
		chrome.toggles.right.remove();
		chrome.vaultProfileEl.remove();
		chrome.statusBar.destroy();
		chrome.workspaceEl.removeClasses([...OPEN_CLASSES.left, ...OPEN_CLASSES.right]);
		// Not managedFor(win): when the window stops being ours (its explorer
		// was closed), that is null, and a collapsed column would stay hidden
		// with no toggle left to show it.
		for (const side of SIDES) {
			const el = chrome.columns[side];
			if (!el) continue;
			el.removeClasses(SIDEDOCK_CLASSES[side]);
			this.manager.uncollapseColumn(el);
		}
		this.chrome.delete(win);
	}

	/** Element where extra window UI (like the window badge) can be added. */
	getFooter(win: Window): HTMLElement | null {
		return this.chrome.get(win)?.footerEl ?? null;
	}

	// ---- sidebars --------------------------------------------------------------------

	private decorate(m: ManagedWindow, chrome: Chrome): void {
		for (const side of SIDES) {
			const el = getItemEl(side === "left" ? m.left : m.right);
			// A column that is no longer this side's sidebar (it became an editor column) loses the look.
			if (chrome.columns[side] && chrome.columns[side] !== el) chrome.columns[side].removeClasses(SIDEDOCK_CLASSES[side]);
			chrome.columns[side] = el ?? undefined;
			el?.addClasses(SIDEDOCK_CLASSES[side]);
			const open = !this.manager.isCollapsed(m, side);
			for (const cls of OPEN_CLASSES[side]) chrome.workspaceEl.toggleClass(cls, open);
			setTooltip(chrome.toggles[side], open ? "Collapse" : "Expand");
		}
		chrome.ribbonEl.toggleClass("is-collapsed", this.manager.isCollapsed(m, "left"));

		// Vault bar at the bottom of the left sidebar, as in the main window.
		const leftEl = getItemEl(m.left);
		if (leftEl && chrome.vaultProfileEl.parentElement !== leftEl) leftEl.appendChild(chrome.vaultProfileEl);
	}

	// ---- ribbon ---------------------------------------------------------------------

	private scheduleRibbons(): void {
		if (this.ribbonFrame !== null) return;
		this.ribbonFrame = window.setTimeout(() => {
			this.ribbonFrame = null;
			this.renderAllRibbons();
		}, 50);
	}

	private renderAllRibbons(): void {
		for (const m of this.manager.getManagedWindows()) {
			const chrome = this.chrome.get(m.win);
			if (chrome) this.renderRibbon(m, chrome);
		}
	}

	private renderRibbon(m: ManagedWindow, chrome: Chrome): void {
		chrome.actionsEl.empty();
		const items = getRibbonItems(this.app.workspace);
		chrome.ribbonEl.toggleClass("mw-ribbon-unavailable", items === null);
		for (const item of items ?? []) {
			const btn = chrome.actionsEl.createDiv({ cls: "clickable-icon side-dock-ribbon-action" });
			setIcon(btn, item.icon);
			setTooltip(btn, item.title, { placement: "right" });
			btn.addEventListener("click", (evt) => {
				// Focus this window's editor first so the action targets THIS window.
				const current = this.manager.managedFor(m.win);
				if (current) this.app.workspace.setActiveLeaf(this.manager.getEditorLeaf(current), { focus: true });
				item.callback(evt);
			});
		}
	}

	// ---- sidebar toggles ---------------------------------------------------------------

	/** Same markup as the main window's toggles: `.sidebar-toggle-button.mod-left|right`. */
	private makeToggle(win: Window, side: Side): HTMLElement {
		const el = createDiv({
			cls: `sidebar-toggle-button ${side === "left" ? "mod-primary mod-left" : "mod-secondary mod-right"} mw-sidebar-toggle`,
		});
		setIcon(el.createDiv({ cls: "clickable-icon" }), "sidebar-toggle-button-icon");
		el.addEventListener("click", () => {
			const m = this.manager.managedFor(win);
			if (m) void this.manager.toggle(m, side);
		});
		return el;
	}

	/**
	 * Like the main window on Windows and Linux: the right toggle sits at the
	 * end of the top-right editor tab bar (also while the right sidebar is
	 * open), and the top-right tab bar keeps clear of the window's minimize/
	 * maximize/close buttons. Obsidian reserves that space on the window's
	 * last column even when it is our collapsed right sidebar, so give it to
	 * the column that is actually showing there.
	 */
	private placeRightToggle(m: ManagedWindow, chrome: Chrome): void {
		const rootEl = getItemEl(m.container);
		if (!rootEl) return;
		const groups = Array.from(rootEl.querySelectorAll<HTMLElement>(".workspace-tabs"))
			.filter((el) => !el.closest(".mw-collapsed") && el.offsetParent !== null)
			.map((el) => ({ el, rect: el.getBoundingClientRect() }));
		if (!groups.length) return;
		const top = Math.min(...groups.map((g) => g.rect.top));
		const topRow = groups.filter((g) => g.rect.top - top < 4);
		const leftmost = topRow.reduce((a, b) => (b.rect.left < a.rect.left ? b : a));
		const rightmost = topRow.reduce((a, b) => (b.rect.right > a.rect.right ? b : a));
		for (const g of topRow) {
			g.el.toggleClass("mod-top-left-space", g === leftmost);
			g.el.toggleClass("mod-top-right-space", g === rightmost);
		}
		const editors = topRow.filter((g) => !g.el.closest(".mw-sidedock"));
		const target = editors.length ? editors.reduce((a, b) => (b.rect.right > a.rect.right ? b : a)) : rightmost;
		const header = target.el.querySelector<HTMLElement>(":scope > .workspace-tab-header-container");
		if (header && header.lastElementChild !== chrome.toggles.right) header.append(chrome.toggles.right);
	}
}
