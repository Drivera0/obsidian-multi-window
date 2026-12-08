import type { App } from "obsidian";
import { getStatusBarEl } from "./internals";

const FORWARDED = ["click", "contextmenu", "auxclick", "dblclick"] as const;

/**
 * A copy of the main window's status bar inside a pop-out window. Obsidian has
 * only one status bar, and plugins write their items into it, so this mirrors
 * it live and passes clicks on to the real items.
 */
export class StatusBarMirror {
	readonly el: HTMLElement;
	private observer: MutationObserver | null = null;
	private frame: number | null = null;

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
		this.render();
	}

	private schedule(): void {
		if (this.frame !== null) return;
		this.frame = this.win.requestAnimationFrame(() => {
			this.frame = null;
			this.render();
		});
	}

	private render(): void {
		const source = getStatusBarEl(this.app);
		if (!source) return;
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
		if (this.frame !== null) this.win.cancelAnimationFrame(this.frame);
		this.el.remove();
	}
}
