import { App, Component, WorkspaceLeaf } from "obsidian";
import { FocusState, FolderFocusMethod, getFolderFocusPlugin, patchFolderFocus, withExplorersOf } from "./internals/plugins";
import { leafWindow } from "./windows";

/**
 * Works with the Folder Focus Mode plugin, which keeps one focused folder for
 * the whole app and applies it to the file explorer of every window. With
 * this, each window has its own focus: focusing a folder in one window leaves
 * the other windows' explorers as they are.
 *
 * Its focus state is read and written for "the window being worked on": the
 * window a pass is running for, or else the focused window (`activeWindow`),
 * which is where its buttons, menus, commands and file-open handler act.
 */
export class FolderFocusCompat extends Component {
	private plugin: object | null = null;
	private undo: ((final: FocusState) => void) | null = null;
	private states = new Map<Window, FocusState>();
	/** The window a pass is running for, when it is not simply the focused one. */
	private context: Window | null = null;
	/** Explorers its up-link click handler has been set up on (it would add a second one otherwise). */
	private upLinked = new WeakSet<WorkspaceLeaf>();
	/** When set, the only explorers it sees (for setting up new ones). */
	private only: Set<WorkspaceLeaf> | null = null;

	constructor(private app: App) {
		super();
	}

	onload(): void {
		const { workspace } = this.app;
		// Its own layout-ready setup runs first; ours comes on the next tick.
		workspace.onLayoutReady(() => window.setTimeout(() => this.check(), 0));
		this.registerEvent(workspace.on("layout-change", () => this.check()));
		this.registerEvent(workspace.on("active-leaf-change", () => this.check()));
		this.registerEvent(workspace.on("window-close", (_w, win) => this.states.delete(win)));
	}

	onunload(): void {
		this.unpatch();
	}

	/** Folder focused in `win`, or null. */
	focusedFolder(win: Window): string | null {
		const s = this.states.get(win);
		return s?.enabled ? s.path : null;
	}

	// ---- patching -------------------------------------------------------------------

	/** Patch Folder Focus Mode when it appears (or is enabled again), and set up new explorers. */
	private check(): void {
		if (!this.app.workspace.layoutReady) return;
		const plugin = getFolderFocusPlugin(this.app);
		if (plugin !== this.plugin) {
			this.unpatch();
			if (plugin) this.patch(plugin);
		}
		if (this.undo) {
			this.setUpNewExplorers();
			this.addMissingButtons();
		}
	}

	private patch(plugin: object): void {
		// Whatever it has focused so far belongs to the focused window.
		const p = plugin as { focusModeEnabled?: unknown; focusModePath?: unknown };
		const seed: FocusState = {
			enabled: !!p.focusModeEnabled,
			path: typeof p.focusModePath === "string" ? p.focusModePath : null,
		};
		const undo = patchFolderFocus(plugin, {
			getEnabled: () => this.state().enabled,
			setEnabled: (v) => {
				this.state().enabled = v;
			},
			getPath: () => this.state().path,
			setPath: (v) => {
				this.state().path = v;
			},
			around: (name, call, args) => this.around(name, call, args),
		});
		this.plugin = plugin;
		if (!undo) return;
		this.undo = undo;
		this.states.clear();
		const here = activeWindow;
		this.states.set(here, seed);
		// It already set up every explorer that exists now.
		for (const leaf of this.explorers()) this.upLinked.add(leaf);
		// Its focus was drawn in every window: clear it everywhere but here.
		for (const win of this.windows()) {
			if (win !== here) this.inWindow(win, () => this.call("showAllTreeElements"));
		}
	}

	private unpatch(): void {
		const undo = this.undo;
		this.undo = null;
		this.plugin = null;
		if (undo) undo(this.states.get(window) ?? { enabled: false, path: null });
		this.states.clear();
	}

	// ---- per-window state --------------------------------------------------------------

	private current(): Window {
		return this.context ?? activeWindow;
	}

	private state(win: Window = this.current()): FocusState {
		let s = this.states.get(win);
		if (!s) {
			s = { enabled: false, path: null };
			this.states.set(win, s);
		}
		return s;
	}

	private inWindow<T>(win: Window, fn: () => T): T {
		const prev = this.context;
		this.context = win;
		try {
			return fn();
		} finally {
			this.context = prev;
		}
	}

	/** Every file explorer, in any window. */
	private explorers(): WorkspaceLeaf[] {
		return this.app.workspace.getLeavesOfType("file-explorer");
	}

	/** Windows that have a file explorer. */
	private windows(): Window[] {
		return [...new Set(this.explorers().map(leafWindow))];
	}

	/** Call one of its (wrapped) methods. */
	private call(name: FolderFocusMethod, ...args: unknown[]): unknown {
		const fn = (this.plugin as Record<string, unknown> | null)?.[name];
		return typeof fn === "function" ? (fn as (...a: unknown[]) => unknown)(...args) : undefined;
	}

	// ---- its methods, per window ---------------------------------------------------------

	private around(name: FolderFocusMethod, call: (...args: unknown[]) => unknown, args: unknown[]): unknown {
		const plugin = this.plugin;
		if (!plugin) return call(...args);
		switch (name) {
			case "getFileExplorers": {
				const leaves = call() as WorkspaceLeaf[];
				if (!Array.isArray(leaves)) return leaves;
				if (this.only) return leaves.filter((l) => this.only?.has(l));
				const win = this.current();
				return leaves.filter((l) => leafWindow(l) === win);
			}
			case "hideTreeElements":
			case "showAllTreeElements": {
				// Show or hide in this window's explorers only.
				const win = this.current();
				return this.inWindow(win, () => withExplorersOf(plugin, (l) => leafWindow(l) === win, () => call(...args)));
			}
			case "resetClasses":
			case "initialiseFocusButton": {
				// Both go over every explorer using the focus state: do it window by window.
				if (this.context || this.only) return call(...args);
				for (const win of this.windows()) this.inWindow(win, () => call(...args));
				return undefined;
			}
			case "addFocusFolderButton": {
				const leaf = args[0] as WorkspaceLeaf | undefined;
				return leaf?.view ? this.inWindow(leafWindow(leaf), () => call(...args)) : call(...args);
			}
			case "initialiseUpButton": {
				// Set up only explorers it has not seen, in whatever window they are.
				const fresh = this.explorers().filter((l) => !this.upLinked.has(l));
				if (!fresh.length) return undefined;
				for (const l of fresh) this.upLinked.add(l);
				const prev = this.only;
				this.only = new Set(fresh);
				try {
					return call(...args);
				} finally {
					this.only = prev;
				}
			}
		}
	}

	/**
	 * Its own layout-change setup never reaches explorers opened later, so new
	 * windows got no focus button. Give new explorers the button and the up
	 * link, and redraw the focus of a window that has one.
	 */
	private setUpNewExplorers(): void {
		const fresh = this.explorers().filter((l) => !this.upLinked.has(l));
		if (!fresh.length) return;
		this.call("initialiseUpButton");
		this.call("initialiseFocusButton");
		for (const win of new Set(fresh.map(leafWindow))) {
			const path = this.focusedFolder(win);
			if (path !== null) this.inWindow(win, () => this.call("hideTreeElements", path));
		}
	}

	/** Add its focus button to any explorer that lacks one (it skips explorers that have it). */
	private addMissingButtons(): void {
		if (this.explorers().some((l) => !l.view.containerEl.querySelector(".focus-folder-button"))) this.call("initialiseFocusButton");
	}
}
