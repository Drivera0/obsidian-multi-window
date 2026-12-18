import { App, Component, Notice, Plugin } from "obsidian";
import { PREFS_CHANGE_EVENT } from "./events";
import type { Persistence } from "./persistence";
import type { WindowGroups } from "./windowGroups";
import { editorLeafOf } from "./windowHotkeys";
import type { WindowManager } from "./windowManager";

/** On the <html> of a window whose scrolling is linked (not its body: Obsidian copies the main window's body classes into pop-outs). */
const LINKED_CLASS = "mw-scroll-linked";
/** What scrolls in a note tab: the editor, reading view, or a PDF. */
const SCROLLERS = ".cm-scroller, .markdown-preview-view, .pdf-viewer-container";

/**
 * Linked scrolling: scrolling the note in one linked window scrolls the note
 * in each other linked window to the same place, as a share of its length,
 * so two notes (your notes and the lecture PDF, say) stay side by side.
 * Kept per window number.
 */
export class LinkedScroll extends Component {
	/** Windows we listen to, with their listener. */
	private listening = new Map<Window, (evt: Event) => void>();
	/** Scrollers we just moved ourselves, so their scroll event isn't passed on again. */
	private moved = new WeakMap<Element, number>();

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
		workspace.onLayoutReady(() => this.update());
		for (const name of ["layout-change", PREFS_CHANGE_EVENT] as const) {
			this.registerEvent(workspace.on(name as "layout-change", () => this.update()));
		}
	}

	onunload(): void {
		for (const [win, listener] of this.listening) {
			win.document.removeEventListener("scroll", listener, true);
			win.document.documentElement.removeClass(LINKED_CLASS);
		}
		this.listening.clear();
	}

	numberOf(win: Window): number | null {
		return win === window ? 1 : this.groups.numberOf(win);
	}

	isLinked(number: number): boolean {
		return this.persistence.prefs().linkedScroll.includes(number);
	}

	async setLinked(number: number, linked: boolean): Promise<void> {
		await this.persistence.updatePrefs((p) => {
			p.linkedScroll = p.linkedScroll.filter((n) => n !== number);
			if (linked) p.linkedScroll.push(number);
		});
	}

	/** The linked windows on screen now. */
	private linkedWindows(): Window[] {
		const wins = [window, ...this.manager.getManagedWindows().map((m) => m.win)];
		return wins.filter((w) => {
			const n = this.numberOf(w);
			return n !== null && this.isLinked(n);
		});
	}

	private update(): void {
		const linked = new Set(this.linkedWindows());
		for (const [win, listener] of [...this.listening]) {
			if (linked.has(win) && !win.closed) continue;
			win.document.removeEventListener("scroll", listener, true);
			win.document.documentElement.removeClass(LINKED_CLASS);
			this.listening.delete(win);
		}
		for (const win of linked) {
			win.document.documentElement.addClass(LINKED_CLASS);
			if (this.listening.has(win)) continue;
			const listener = (evt: Event) => this.onScroll(win, evt);
			// Scroll events don't bubble: listen while they are captured.
			win.document.addEventListener("scroll", listener, { capture: true, passive: true });
			this.listening.set(win, listener);
		}
	}

	/** The scroller of the note on screen in `win`'s main tab, if any. */
	private scrollerOf(win: Window): HTMLElement | null {
		const leaf = editorLeafOf(this.manager, win);
		if (!leaf) return null;
		for (const el of Array.from(leaf.view.containerEl.querySelectorAll<HTMLElement>(SCROLLERS))) {
			if (el.offsetParent !== null && el.scrollHeight > el.clientHeight) return el;
		}
		return null;
	}

	private onScroll(win: Window, evt: Event): void {
		// The note's own scroller in that window (an element from another window fails instanceof, so compare).
		const source = this.scrollerOf(win);
		if (!source || evt.target !== source) return;
		const ours = this.moved.get(source);
		if (ours !== undefined && Math.abs(ours - source.scrollTop) < 2) return;
		const share = source.scrollTop / Math.max(1, source.scrollHeight - source.clientHeight);
		for (const other of this.linkedWindows()) {
			if (other === win) continue;
			const target = this.scrollerOf(other);
			if (!target) continue;
			const top = Math.round(share * Math.max(0, target.scrollHeight - target.clientHeight));
			if (Math.abs(target.scrollTop - top) < 2) continue;
			this.moved.set(target, top);
			target.scrollTop = top;
		}
	}
}

export function addLinkedScrollCommands(plugin: Plugin, scroll: LinkedScroll): void {
	plugin.addCommand({
		id: "toggle-linked-scroll",
		name: "Link or unlink this window's scrolling",
		checkCallback: (checking) => {
			const n = scroll.numberOf(activeWindow);
			if (n === null) return false;
			if (!checking) {
				const linked = !scroll.isLinked(n);
				void scroll.setLinked(n, linked).then(() =>
					new Notice(
						linked
							? `Multi Window: window ${n} scrolls together with the other linked windows.`
							: `Multi Window: window ${n} scrolls on its own.`,
					),
				);
			}
			return true;
		},
	});
}
