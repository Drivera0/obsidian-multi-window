import { App, Component, Menu, setTooltip, TFile } from "obsidian";
import { GROUP_CHANGE_EVENT, PREFS_CHANGE_EVENT, SCOPE_CHANGE_EVENT } from "./events";
import { draggedPath, setMenuParent } from "./internals/app";
import { type WindowConstructors } from "./internals/shared";
import { openFileInWindow } from "./windowHotkeys";
import type { WindowChrome } from "./windowChrome";
import type { WindowGroups } from "./windowGroups";
import type { WindowManager } from "./windowManager";

const TITLE_PREFIX = /^Window \d+ · /;
const BODY_CLASS = "mw-secondary-window";
/** On every pop-out's body while a window number is being dragged. */
const DRAGGING_CLASS = "mw-dragging-window";
/** Drag data type for a window number; editors ignore it, so a stray drop inserts no text. */
const DRAG_TYPE = "application/x-multi-window-number";
/** Dropped this far (px) outside the ribbon it came from, a number gets its own window. */
const TEAR_OFF_PX = 24;

/** The number being dragged. Pop-outs share the main window's JavaScript, so one variable serves them all. */
interface Drag {
	win: Window;
	number: number;
	/** Set when it is dropped on a ribbon (its own or another window's). */
	dropped: boolean;
}

/**
 * Makes it obvious a window is NOT the main window: numbered badges at the
 * bottom of its ribbon and "Window N ·" (plus the window's folder, if it is
 * scoped to one) at the start of its title (shown in the taskbar and Alt+Tab).
 * The main window is window 1; pop-outs get the lowest free number from 2 up.
 *
 * A window that holds combined windows (see windowGroups.ts) shows a badge for
 * each; the one on screen is filled in. Click a badge to show that window,
 * drag it onto another window's ribbon to move it there, or drag it away from
 * the ribbon to give it its own window.
 */
export class WindowIndicator extends Component {
	private badgeBoxes = new Map<Window, HTMLElement>();
	private titleObservers = new Map<Window, MutationObserver>();
	/** Title prefix last added to each window. */
	private prefixes = new Map<Window, string>();
	private drag: Drag | null = null;

	constructor(
		private app: App,
		private manager: WindowManager,
		private groups: WindowGroups,
		chrome: WindowChrome,
		private labelFor?: (win: Window) => string | null,
		/** The color of a window number's badge, as CSS properties, or null for none. */
		private badgeColor?: (number: number, folder: string | null) => Record<string, string> | null,
	) {
		super();
		chrome.onChromeCreated((m, footerEl) => {
			this.badgeBoxes.get(m.win)?.remove();
			const box = footerEl.createDiv({ cls: "mw-window-badges", prepend: true });
			this.badgeBoxes.set(m.win, box);
			const ribbonEl = footerEl.parentElement;
			if (ribbonEl) this.makeDropTarget(m.win, ribbonEl);
			this.update();
		});
	}

	onload(): void {
		const { workspace } = this.app;
		workspace.onLayoutReady(() => this.update());
		this.registerEvent(workspace.on("layout-change", () => this.update()));
		this.registerEvent(workspace.on(GROUP_CHANGE_EVENT, () => this.update()));
		this.registerEvent(workspace.on("window-close", (_w, win) => this.forget(win)));
		this.registerEvent(
			workspace.on(SCOPE_CHANGE_EVENT, (win) => {
				this.applyTitle(win);
				this.update();
			}),
		);
		this.registerEvent(workspace.on(PREFS_CHANGE_EVENT, () => this.update()));
	}

	onunload(): void {
		for (const win of new Set([...this.badgeBoxes.keys(), ...this.prefixes.keys(), window])) this.forget(win);
	}

	private update(): void {
		const managed = this.manager.getManagedWindows();
		const live = new Set(managed.map((m) => m.win));
		for (const win of [...this.badgeBoxes.keys()]) if (!live.has(win)) this.forget(win);

		for (const m of managed) {
			m.win.document.body.addClass(BODY_CLASS);
			const box = this.badgeBoxes.get(m.win);
			if (box) this.renderBadges(m.win, box);
			this.applyTitle(m.win);
			this.observeTitle(m.win);
		}

		// The main window's title names its folder when it is scoped to one.
		this.applyTitle(window);
		this.observeTitle(window);
	}

	// ---- badges -------------------------------------------------------------------------

	private renderBadges(win: Window, box: HTMLElement): void {
		const members = this.groups.membersOf(win).map((x) => ({ ...x, color: this.badgeColor?.(x.number, x.folder) ?? null }));
		const key = members.map((x) => `${x.number}${x.shown ? "*" : ""}${JSON.stringify(x.color)}`).join(",");
		if (box.dataset.key === key) return;
		box.dataset.key = key;
		box.empty();
		const combined = members.length > 1;
		for (const { number, shown, color } of members) {
			const badge = box.createDiv({ cls: "mw-window-badge", text: String(number) });
			badge.toggleClass("is-active", shown);
			if (color) {
				badge.addClass("mw-badge-colored");
				badge.setCssProps(color);
			}
			badge.draggable = true;
			const tip = combined
				? shown
					? `Window ${number}, on screen. Drag away to give it its own window.`
					: `Window ${number}. Click to show it here; drag away to give it its own window.`
				: `Window ${number}: a Multi Window pop-out. Drag onto another window's ribbon to combine them.`;
			setTooltip(badge, tip, { placement: "right" });
			badge.addEventListener("click", () => {
				if (!shown) void this.groups.switchTo(win, number);
			});
			badge.addEventListener("contextmenu", (evt) => this.showMenu(win, number, shown, badge, evt));
			badge.addEventListener("dragstart", (evt) => this.onDragStart(win, number, evt));
			badge.addEventListener("dragend", (evt) => this.onDragEnd(box, evt));
		}
	}

	private showMenu(win: Window, number: number, shown: boolean, badge: HTMLElement, evt: MouseEvent): void {
		evt.preventDefault();
		const menu = new Menu();
		if (!shown) {
			menu.addItem((item) =>
				item
					.setTitle(`Show window ${number}`)
					.setIcon("eye")
					.onClick(() => void this.groups.switchTo(win, number)),
			);
		}
		if (this.groups.membersOf(win).length > 1) {
			menu.addItem((item) =>
				item
					.setTitle("Move to its own window")
					.setIcon("picture-in-picture-2")
					.onClick(() => void this.groups.separate(win, number)),
			);
		}
		for (const other of this.groups.windows()) {
			const target = this.groups.numberOf(other);
			if (other === win || target === null) continue;
			menu.addItem((item) =>
				item
					.setTitle(`Combine with window ${target}`)
					.setIcon("combine")
					.onClick(() => void this.groups.combine(win, number, other)),
			);
		}
		setMenuParent(menu, badge);
		menu.showAtMouseEvent(evt);
	}

	// ---- dragging ---------------------------------------------------------------------------

	private onDragStart(win: Window, number: number, evt: DragEvent): void {
		if (this.groups.isBusy(win)) {
			evt.preventDefault();
			return;
		}
		this.drag = { win, number, dropped: false };
		evt.dataTransfer?.setData(DRAG_TYPE, String(number));
		if (evt.dataTransfer) evt.dataTransfer.effectAllowed = "move";
		for (const w of this.badgeBoxes.keys()) w.document.body.addClass(DRAGGING_CLASS);
	}

	/** Forget the drag and its highlights in every window. */
	private endDrag(): void {
		this.drag = null;
		for (const w of this.badgeBoxes.keys()) {
			w.document.body.removeClass(DRAGGING_CLASS);
			w.document.querySelectorAll(".mw-ribbon.is-drop-target").forEach((el) => el.removeClass("is-drop-target"));
		}
	}

	private onDragEnd(box: HTMLElement, evt: DragEvent): void {
		const drag = this.drag;
		this.endDrag();
		if (!drag || drag.dropped) return;
		// Not dropped on a ribbon: dragged away from the ribbon (and not just
		// let go next to it, or cancelled with Escape) means "own window".
		const ribbon = box.closest<HTMLElement>(".mw-ribbon")?.getBoundingClientRect();
		if (!ribbon) return;
		const away =
			evt.clientX < ribbon.left - TEAR_OFF_PX ||
			evt.clientX > ribbon.right + TEAR_OFF_PX ||
			evt.clientY < ribbon.top - TEAR_OFF_PX ||
			evt.clientY > ribbon.bottom + TEAR_OFF_PX;
		if (!away || this.groups.membersOf(drag.win).length < 2) return;
		const at = evt.screenX || evt.screenY ? { x: Math.max(evt.screenX - 60, 0), y: Math.max(evt.screenY - 20, 0) } : undefined;
		void this.groups.separate(drag.win, drag.number, at);
	}

	/** The note being dragged with Obsidian's drag manager, if it is one. */
	private draggedNote(): TFile | null {
		const path = draggedPath(this.app);
		const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
		return file instanceof TFile ? file : null;
	}

	/**
	 * A window's ribbon accepts window numbers dragged from other windows, and
	 * notes dragged from anywhere (file explorer, Search, links...), which
	 * open in that window, or in the window whose number they are dropped on.
	 */
	private makeDropTarget(win: Window, ribbonEl: HTMLElement): void {
		ribbonEl.addEventListener("dragover", (evt) => {
			if (!this.drag) {
				if (!this.draggedNote()) return;
				evt.preventDefault();
				if (evt.dataTransfer) evt.dataTransfer.dropEffect = "copy";
				ribbonEl.addClass("is-drop-target");
				return;
			}
			evt.preventDefault();
			const other = this.drag.win !== win;
			if (evt.dataTransfer) evt.dataTransfer.dropEffect = other ? "move" : "none";
			ribbonEl.toggleClass("is-drop-target", other);
		});
		ribbonEl.addEventListener("dragleave", (evt) => {
			const to = evt.relatedTarget as Node | null;
			if (!to || !ribbonEl.contains(to)) ribbonEl.removeClass("is-drop-target");
		});
		ribbonEl.addEventListener("drop", (evt) => {
			const drag = this.drag;
			if (!drag) {
				const file = this.draggedNote();
				if (!file) return;
				evt.preventDefault();
				evt.stopPropagation();
				ribbonEl.removeClass("is-drop-target");
				const badge = (evt.target as HTMLElement | null)?.closest?.(".mw-window-badge");
				const n = Number(badge?.textContent) || this.groups.numberOf(win);
				if (n) void openFileInWindow(this.app, this.manager, this.groups, file, n);
				return;
			}
			evt.preventDefault();
			drag.dropped = true;
			// Combining a window on its own closes it, and its dragend may then
			// never come: end the drag here.
			this.endDrag();
			if (drag.win !== win) void this.groups.combine(drag.win, drag.number, win);
		});
	}

	// ---- titles -------------------------------------------------------------------------

	/** Obsidian rewrites the title when the active note changes; re-add our prefix. */
	private observeTitle(win: Window): void {
		if (this.titleObservers.has(win)) return;
		const Observer = (win as unknown as WindowConstructors).MutationObserver;
		const obs = new Observer(() => this.applyTitle(win));
		obs.observe(win.document.head, { childList: true, subtree: true, characterData: true });
		this.titleObservers.set(win, obs);
	}

	private applyTitle(win: Window): void {
		const n = win === window ? null : this.groups.numberOf(win);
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
		this.badgeBoxes.get(win)?.remove();
		this.badgeBoxes.delete(win);
		try {
			win.document.body?.removeClasses([BODY_CLASS, DRAGGING_CLASS]);
			win.document.title = this.stripPrefix(win, win.document.title);
		} catch {
			// Window already closed.
		}
		this.prefixes.delete(win);
	}
}
