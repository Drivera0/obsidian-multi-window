import { App, Component, setTooltip } from "obsidian";
import { SCOPE_CHANGE_EVENT } from "./folderScope";
import type { WindowChrome } from "./windowChrome";
import type { WindowManager } from "./windowManager";

const TITLE_PREFIX = /^Window \d+ · /;
const BODY_CLASS = "mw-secondary-window";

/**
 * Makes it obvious a window is NOT the main window: a numbered badge at the
 * bottom of its ribbon and "Window N ·" (plus the window's folder, if it is
 * scoped to one) at the start of its title (shown in the taskbar and Alt+Tab). The main window is
 * window 1; pop-outs are numbered 2, 3, ... in the order they were opened.
 */
export class WindowIndicator extends Component {
	private badges = new Map<Window, HTMLElement>();
	private numbers = new Map<Window, number>();
	private titleObservers = new Map<Window, MutationObserver>();
	/** Title prefix last added to each window. */
	private prefixes = new Map<Window, string>();

	constructor(
		private app: App,
		private manager: WindowManager,
		chrome: WindowChrome,
		private labelFor?: (win: Window) => string | null,
	) {
		super();
		chrome.onChromeCreated((m, footerEl) => {
			const badge = footerEl.doc.createElement("div");
			badge.className = "mw-window-badge";
			footerEl.prepend(badge);
			this.badges.set(m.win, badge);
			this.update();
		});
	}

	onload(): void {
		const { workspace } = this.app;
		workspace.onLayoutReady(() => this.update());
		this.registerEvent(workspace.on("layout-change", () => this.update()));
		this.registerEvent(workspace.on("window-close", (_w, win) => this.forget(win)));
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		this.registerEvent((workspace as any).on(SCOPE_CHANGE_EVENT, (win: Window) => this.applyTitle(win)));
	}

	onunload(): void {
		for (const win of new Set([...this.badges.keys(), ...this.numbers.keys(), window])) this.forget(win);
	}

	private update(): void {
		const managed = this.manager.getManagedWindows();
		const live = new Set(managed.map((m) => m.win));
		for (const win of [...this.numbers.keys()]) if (!live.has(win)) this.forget(win);

		managed.forEach((m, i) => {
			const n = i + 2;
			this.numbers.set(m.win, n);
			m.win.document.body.addClass(BODY_CLASS);

			const badge = this.badges.get(m.win);
			if (badge) {
				badge.setText(String(n));
				setTooltip(badge, `Window ${n}: a Multi Window pop-out, not the main window`, { placement: "right" });
			}

			this.applyTitle(m.win);
			this.observeTitle(m.win);
		});

		// The main window's title names its folder when it is scoped to one.
		this.applyTitle(window);
		this.observeTitle(window);
	}

	/** Obsidian rewrites the title when the active note changes; re-add our prefix. */
	private observeTitle(win: Window): void {
		if (this.titleObservers.has(win)) return;
		const Observer = (win as unknown as typeof globalThis).MutationObserver;
		const obs = new Observer(() => this.applyTitle(win));
		obs.observe(win.document.head, { childList: true, subtree: true, characterData: true });
		this.titleObservers.set(win, obs);
	}

	private applyTitle(win: Window): void {
		const n = this.numbers.get(win);
		if (!n && win !== window) return;
		const doc = win.document;
		const label = this.labelFor?.(win);
		const prefix = n ? (label ? `Window ${n} · ${label} · ` : `Window ${n} · `) : label ? `${label} · ` : "";
		const want = prefix + this.stripPrefix(win, doc.title);
		this.prefixes.set(win, prefix);
		if (doc.title !== want) doc.title = want;
	}

	/** The title without the prefix we added last time (it may name a folder). */
	private stripPrefix(win: Window, title: string): string {
		const prev = this.prefixes.get(win);
		if (prev && title.startsWith(prev)) return title.slice(prev.length);
		return title.replace(TITLE_PREFIX, "");
	}

	private forget(win: Window): void {
		this.titleObservers.get(win)?.disconnect();
		this.titleObservers.delete(win);
		this.badges.get(win)?.remove();
		this.badges.delete(win);
		this.numbers.delete(win);
		try {
			win.document.body?.removeClass(BODY_CLASS);
			win.document.title = this.stripPrefix(win, win.document.title);
		} catch {
			// Window already closed.
		}
		this.prefixes.delete(win);
	}
}
