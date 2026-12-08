import { App, Component, setIcon, setTooltip } from "obsidian";
import { getItemEl, getRibbonItems, getRibbonItemsEl } from "./internals";
import type { ManagedWindow, Side, WindowManager } from "./windowManager";

interface Chrome {
	ribbonEl: HTMLElement;
	actionsEl: HTMLElement;
	footerEl: HTMLElement;
	toggles: Record<Side, HTMLElement>;
}

/**
 * Window "chrome" for managed pop-outs, so they look like the main window:
 * a left ribbon that mirrors the main ribbon's buttons, and sidebar
 * collapse/expand buttons in the top-left / top-right tab headers.
 */
export class WindowChrome extends Component {
	private chrome = new Map<Window, Chrome>();
	private ribbonObserver: MutationObserver | null = null;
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
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		this.registerEvent((workspace as any).on("multi-window:sidebar-toggle", refresh));

		// Re-render ribbons when plugins add, remove, reorder or hide main ribbon buttons.
		workspace.onLayoutReady(() => {
			const itemsEl = getRibbonItemsEl(workspace);
			if (!itemsEl) return;
			this.ribbonObserver = new MutationObserver(() => this.renderAllRibbons());
			this.ribbonObserver.observe(itemsEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
		});
	}

	onunload(): void {
		this.ribbonObserver?.disconnect();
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
			// Wait a frame so positions are measured after Obsidian's own layout pass.
			m.win.requestAnimationFrame(() => this.placeToggles(m, chrome));
		});
	}

	private ensure(m: ManagedWindow): Chrome | null {
		let chrome = this.chrome.get(m.win);
		const rootEl = getItemEl(m.container);
		if (!rootEl?.parentElement) return null;
		if (chrome && chrome.ribbonEl.isConnected) return chrome;

		const doc = rootEl.doc;
		const ribbonEl = doc.createElement("div");
		ribbonEl.className = "workspace-ribbon side-dock-ribbon mod-left mw-ribbon";
		rootEl.parentElement.insertBefore(ribbonEl, rootEl);
		const actionsEl = ribbonEl.createDiv({ cls: "side-dock-actions" });
		const footerEl = ribbonEl.createDiv({ cls: "side-dock-settings" });

		const settingsEl = footerEl.createDiv({ cls: "clickable-icon side-dock-ribbon-action" });
		setIcon(settingsEl, "settings");
		setTooltip(settingsEl, "Settings", { placement: "right" });
		settingsEl.addEventListener("click", () => {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			(this.app as any).commands?.executeCommandById?.("app:open-settings");
		});

		chrome = {
			ribbonEl,
			actionsEl,
			footerEl,
			toggles: { left: this.makeToggle(m.win, "left"), right: this.makeToggle(m.win, "right") },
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
		this.chrome.delete(win);
	}

	/** Element where extra window UI (like the window badge) can be added. */
	getFooter(win: Window): HTMLElement | null {
		return this.chrome.get(win)?.footerEl ?? null;
	}

	// ---- ribbon ---------------------------------------------------------------------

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

	private makeToggle(win: Window, side: Side): HTMLElement {
		const el = win.document.createElement("div");
		el.className = `clickable-icon mw-sidebar-toggle mod-${side}`;
		setIcon(el, side === "left" ? "sidebar-left" : "sidebar-right");
		el.addEventListener("click", () => {
			const m = this.manager.managedFor(win);
			if (m) void this.manager.toggle(m, side);
		});
		return el;
	}

	/**
	 * Put the left toggle in the top-left tab header and the right toggle in
	 * the top-right one, like the main window. Positions are measured, so
	 * this works for any arrangement of splits.
	 */
	private placeToggles(m: ManagedWindow, chrome: Chrome): void {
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

		const header = (g: { el: HTMLElement }) => g.el.querySelector<HTMLElement>(":scope > .workspace-tab-header-container");
		const leftHeader = header(leftmost);
		const rightHeader = header(rightmost);
		if (leftHeader && leftHeader.firstElementChild !== chrome.toggles.left) leftHeader.prepend(chrome.toggles.left);
		if (rightHeader && rightHeader.lastElementChild !== chrome.toggles.right) rightHeader.append(chrome.toggles.right);

		for (const side of ["left", "right"] as Side[]) {
			const collapsed = this.manager.isCollapsed(m, side);
			const label = `${collapsed ? "Expand" : "Collapse"} ${side} sidebar`;
			chrome.toggles[side].toggleClass("is-collapsed", collapsed);
			setTooltip(chrome.toggles[side], label);
		}
	}
}
