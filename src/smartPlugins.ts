import { App, Component, FileView, TFile, View, WorkspaceLeaf } from "obsidian";
import { getCommunityPlugin } from "./internals/app";
import { wrapMethod } from "./internals/patch";
import { patchSmartView, SMART_PLUGIN_IDS, smartViewClasses } from "./internals/plugins";
import type { WindowManager } from "./windowManager";
import { activeLeaf, leafWindow } from "./windows";

interface SmartSources {
	get: (key: string) => unknown;
}

/** What we use of a Smart Connections "connections" view. */
interface ConnectionsView {
	containerEl: HTMLElement;
	env?: { smart_sources?: SmartSources };
}

/**
 * Works with Smart Connections and Smart Lookup (by Brian Petro), which were
 * made for one window: their panels open in the main window's sidebar, every
 * open panel follows the note focused in any window, and a clicked result
 * opens in the main window.
 *
 * - Opening a panel (ribbon, command, "Search selection"...) shows or makes
 *   it in the window you are in, in that window's own sidebar.
 * - A Smart Connections panel shows the notes related to the note of ITS
 *   window, not the one focused in another window.
 * - Smart Connections no longer closes a panel it finds in one of our
 *   windows' sidebars (it took it for a panel in the wrong place).
 *
 * Opening a clicked result in the panel's own window is done for every plugin
 * in main.ts (`getMostRecentLeaf` from one of our sidebars).
 */
export class SmartPluginsCompat extends Component {
	/** Uninstallers for each plugin instance we patched. */
	private patched = new Map<object, Array<() => void>>();

	constructor(
		private app: App,
		private manager: WindowManager,
	) {
		super();
	}

	onload(): void {
		const { workspace } = this.app;
		// The Smart plugins set up their views when the layout is ready; patch after them.
		workspace.onLayoutReady(() => window.setTimeout(() => this.check(), 0));
		this.registerEvent(workspace.on("layout-change", () => this.check()));
	}

	onunload(): void {
		for (const undo of this.patched.values()) undo.forEach((u) => u());
		this.patched.clear();
	}

	/** Patch the Smart plugins that are enabled (again after one is re-enabled). */
	private check(): void {
		if (!this.app.workspace.layoutReady) return;
		const live = new Set<object>();
		for (const id of SMART_PLUGIN_IDS) {
			const plugin = getCommunityPlugin(this.app, id);
			if (!plugin) continue;
			live.add(plugin);
			if (!this.patched.has(plugin)) this.patched.set(plugin, this.patch(id, plugin));
		}
		// A plugin turned off: its instance is gone, drop our patches with it.
		for (const [plugin, undo] of this.patched) {
			if (live.has(plugin)) continue;
			undo.forEach((u) => u());
			this.patched.delete(plugin);
		}
	}

	private patch(id: string, plugin: object): Array<() => void> {
		const undo: Array<() => void> = [];
		const add = (u: (() => void) | null) => {
			if (u) undo.push(u);
		};
		for (const cls of smartViewClasses(plugin)) {
			add(
				patchSmartView(cls, {
					pick: (leaves) => this.pick(leaves),
					ownSidebars: () => !!this.manager.windows.of(activeWindow),
					newLeaf: (side) => {
						const m = this.manager.windows.of(activeWindow);
						return m ? this.manager.newSidebarLeaf(m, side) : null;
					},
					reuse: (leaf) => this.manager.showSidebarOf(leaf),
				}),
			);
			if (id === "smart-connections" && cls.view_type === "smart-connections-view") this.patchConnectionsView(cls.prototype, undo);
		}
		if (id === "smart-connections") {
			// It closes a panel that is not in the main window's left or right
			// sidebar (to move it where its settings say). Our windows' sidebars
			// are not those, so leave panels there alone.
			add(
				wrapMethod(plugin, "ensure_connections_view_leaf_location", (call) => {
					const leaf = this.connectionsLeaf();
					if (leaf && this.manager.windows.of(leaf)) return undefined;
					return call();
				}),
			);
		}
		return undo;
	}

	/** The connections panel Smart Connections would act on now. */
	private connectionsLeaf(): WorkspaceLeaf | undefined {
		return this.pick(this.app.workspace.getLeavesOfType("smart-connections-view"));
	}

	/**
	 * The leaf of the focused window, or, in a window without its own
	 * sidebars (the main window), one that is not in one of our windows.
	 */
	private pick(leaves: WorkspaceLeaf[]): WorkspaceLeaf | undefined {
		const win = activeWindow;
		const here = leaves.find((l) => leafWindow(l) === win);
		if (here || this.manager.windows.of(win)) return here;
		return leaves.find((l) => !this.manager.windows.of(l));
	}

	/** Make each connections panel follow the note of its own window. */
	private patchConnectionsView(proto: object, undo: Array<() => void>): void {
		// A note opened anywhere is sent to every panel as `render_target(item)`
		// (one argument). Panels in another window than the focused one ignore it.
		const target = wrapMethod(proto, "render_target", (call, self, args) => {
			if (args.length === 1 && args[0] && this.isForeign(self as View)) return Promise.resolve(false);
			return call();
		});
		if (target) undo.push(target);
		// With no note given, it shows the note focused anywhere: show its own window's note instead.
		const view = wrapMethod(proto, "render_view", (call, self, args) => {
			const params = (args[0] ?? {}) as { connections_item?: unknown };
			if (params.connections_item) return call();
			const v = self as ConnectionsView;
			const file = this.currentFileOf(v.containerEl.win);
			const item = file ? v.env?.smart_sources?.get(file.path) : undefined;
			return item ? call({ ...params, connections_item: item }, ...args.slice(1)) : call();
		});
		if (view) undo.push(view);
	}

	/** Is the focused leaf in another window than `view`? */
	private isForeign(view: View): boolean {
		const win = view?.containerEl?.win;
		if (!win) return false;
		const active = activeLeaf(this.app);
		return (active ? leafWindow(active) : activeWindow) !== win;
	}

	/** The note window `win` is showing: its last used editor. */
	private currentFileOf(win: Window): TFile | null {
		const { workspace } = this.app;
		const m = this.manager.windows.of(win);
		const leaf = m ? this.manager.windows.currentEditorLeaf(m) : win === window ? workspace.getMostRecentLeaf(workspace.rootSplit) : null;
		const view = leaf?.view;
		return view instanceof FileView ? view.file : null;
	}
}
