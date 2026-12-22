import { App, Component, Modal, setIcon, setTooltip, TFile } from "obsidian";
import type { FolderScope } from "./folderScope";
import { quickSwitcherPrototype } from "./internals/app";
import { wrapMethod } from "./internals/patch";
import { isSameOrInside } from "./paths";

/** A quick switcher modal, as far as we use it. */
type Switcher = Modal & { inputEl?: HTMLInputElement };

/**
 * Quick switcher per window: opened in a window that shows one folder, the
 * core quick switcher suggests notes in that folder only. A bar under its
 * search box says so; its button, or Ctrl/Cmd+Shift+A, switches that
 * quick switcher to the whole vault (and back). Creating a note from it
 * still goes into the folder (see newNotes.ts).
 */
export class ScopedSwitcher extends Component {
	/** Quick switchers the user widened to the whole vault. */
	private wide = new WeakSet<Switcher>();
	/** The folder each open quick switcher is limited to. */
	private folders = new WeakMap<Switcher, string>();

	constructor(
		private app: App,
		private scope: FolderScope,
	) {
		super();
	}

	onload(): void {
		this.app.workspace.onLayoutReady(() => this.install());
	}

	private install(): void {
		const proto = quickSwitcherPrototype(this.app);
		if (!proto) return;
		const undoOpen = wrapMethod(proto, "onOpen", (call, self) => {
			const result = call();
			this.opened(self as Switcher);
			return result;
		});
		const undoSuggest = wrapMethod(proto, "getSuggestions", (call, self) => {
			const result = call();
			const filter = (list: unknown) => this.filter(self as Switcher, list);
			return result instanceof Promise ? result.then(filter) : filter(result);
		});
		if (undoOpen) this.register(undoOpen);
		if (undoSuggest) this.register(undoSuggest);
	}

	private opened(modal: Switcher): void {
		const win = modal.containerEl?.win ?? activeWindow;
		const folder = this.scope.get(win)?.folder;
		if (!folder) return;
		this.folders.set(modal, folder.path);
		const bar = createDiv({ cls: "mw-scope-bar mw-switcher-scope" });
		const input = modal.inputEl?.closest(".prompt-input-container") ?? modal.inputEl;
		if (input) input.after(bar);
		else modal.modalEl.prepend(bar);
		const draw = () => {
			const wide = this.wide.has(modal);
			bar.empty();
			setIcon(bar.createDiv({ cls: "mw-scope-bar-icon" }), wide ? "vault" : "folder-search");
			bar.createDiv({ cls: "mw-scope-bar-name", text: wide ? "Whole vault" : `In ${folder.name}` });
			const button = bar.createDiv({ cls: "mw-scope-bar-actions" }).createDiv({ cls: "clickable-icon" });
			setIcon(button, wide ? "folder-open" : "x");
			setTooltip(button, `${wide ? `Only notes in "${folder.name}"` : "Notes in the whole vault"} (Ctrl/Cmd+Shift+A)`, { placement: "bottom" });
			button.addEventListener("click", (evt) => {
				evt.preventDefault();
				toggle();
			});
		};
		const toggle = () => {
			if (this.wide.has(modal)) this.wide.delete(modal);
			else this.wide.add(modal);
			draw();
			// Suggest again for what's typed.
			modal.inputEl?.dispatchEvent(new Event("input"));
			modal.inputEl?.focus();
		};
		modal.scope.register(["Mod", "Shift"], "a", (evt) => {
			evt.preventDefault();
			toggle();
			return false;
		});
		draw();
		modal.inputEl?.dispatchEvent(new Event("input"));
	}

	/** Keep only suggestions in the folder `modal` is limited to (and those that aren't a file: new notes...). */
	private filter(modal: Switcher, list: unknown): unknown {
		const folder = this.folders.get(modal);
		if (!folder || this.wide.has(modal) || !Array.isArray(list)) return list;
		return list.filter((item: { file?: unknown }) => !(item?.file instanceof TFile) || isSameOrInside(item.file.path, folder));
	}
}
