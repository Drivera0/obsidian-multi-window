import type { App } from "obsidian";
import { getStatusBarEl } from "./internals";

const FORWARDED = ["click", "contextmenu", "auxclick", "dblclick"] as const;

/**
 * A copy of the main window's status bar inside a pop-out window. Obsidian has
 * only one status bar, and plugins write their items into it, so this mirrors
 * it live and passes clicks on to the real items.
 */
/** Redraw the copy at most this often: plugins can update their items many times a second. */
const MIN_INTERVAL_MS = 250;

export class StatusBarMirror {
	readonly el: HTMLElement;
	private observer: MutationObserver | null = null;
	private timer: number | null = null;
	private lastRender = 0;
	/** What the copy was made from, to skip redrawing an unchanged status bar. */
	private lastSource = "";
	private readonly onVisible = () => {
		if (!this.win.document.hidden) this.schedule();
	};

	constructor(
		private app: App,
		private win: Window,
	) {
		this.el = win.document.body.createDiv({ cls: "status-bar mw-status-bar" });
		const source = getStatusBarEl(app);
		if (!source) {
			this.el.hide();
			return;
		}
		this.observer = new MutationObserver(() => this.schedule());
		this.observer.observe(source, { childList: true, subtree: true, attributes: true, characterData: true });
		// A minimized or hidden window is not redrawn; catch up when it shows again.
		win.document.addEventListener("visibilitychange", this.onVisible);
		this.render();
	}

	private schedule(): void {
		if (this.timer !== null || this.win.document.hidden) return;
		const wait = Math.max(0, this.lastRender + MIN_INTERVAL_MS - Date.now());
		this.timer = this.win.setTimeout(() => {
			this.timer = null;
			this.render();
		}, wait);
	}

	private render(): void {
		this.lastRender = Date.now();
		const source = getStatusBarEl(this.app);
		if (!source) return;
		const snapshot = source.className + "\n" + source.innerHTML;
		if (snapshot === this.lastSource) return;
		this.lastSource = snapshot;
		this.el.className = source.className + " mw-status-bar";
		this.el.empty();
		for (const item of Array.from(source.children) as HTMLElement[]) {
			const copy = item.cloneNode(true) as HTMLElement;
			for (const type of FORWARDED) copy.addEventListener(type, (evt) => this.forward(evt, copy, item));
			this.el.appendChild(copy);
		}
	}

	/** Replay a click on the real item, pointing any menu it opens at this window. */
	private forward(evt: MouseEvent, copy: HTMLElement, item: HTMLElement): void {
		// Hit the same inner element the user clicked: plugins often listen on a child.
		const path: number[] = [];
		for (let n = evt.target as Node | null; n && n !== copy; n = n.parentNode) {
			if (!n.parentNode) break;
			path.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n));
		}
		let target: Node = item;
		for (const i of path) target = target.childNodes[i] ?? target;
		evt.preventDefault();
		evt.stopPropagation();
		const init: MouseEventInit = {
			bubbles: true,
			cancelable: true,
			clientX: evt.clientX,
			clientY: evt.clientY,
			screenX: evt.screenX,
			screenY: evt.screenY,
			button: evt.button,
			buttons: evt.buttons,
			ctrlKey: evt.ctrlKey,
			shiftKey: evt.shiftKey,
			altKey: evt.altKey,
			metaKey: evt.metaKey,
		};
		let replay: MouseEvent;
		try {
			replay = new MouseEvent(evt.type, { ...init, view: this.win });
		} catch {
			replay = new MouseEvent(evt.type, init);
		}
		target.dispatchEvent(replay);
	}

	destroy(): void {
		this.observer?.disconnect();
		this.win.document.removeEventListener("visibilitychange", this.onVisible);
		if (this.timer !== null) this.win.clearTimeout(this.timer);
		this.el.remove();
	}
}
