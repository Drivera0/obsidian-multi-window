// A small stand-in for Smart Connections, written for the e2e tests. Its view
// class has the same static members and methods as the Smart plugins' view
// classes, with the same window-blind behaviour: the first panel anywhere is
// reused, new panels go to the main window's right sidebar, and every panel
// follows the note opened in any window.
const { ItemView, Plugin } = require("obsidian");

const VIEW_TYPE = "smart-connections-view";

class ConnectionsItemView extends ItemView {
	static get view_type() { return VIEW_TYPE; }
	static get default_open_location() { return "right"; }
	static get_leaf(workspace) { return workspace.getLeavesOfType(this.view_type)[0]; }
	static get_view(workspace) { return this.get_leaf(workspace)?.view; }
	static open(workspace, params = {}) {
		const leaf = this.get_leaf(workspace) || workspace.getRightLeaf(false);
		if (workspace.rightSplit?.collapsed) workspace.rightSplit.toggle();
		return Promise.resolve(leaf.setViewState({ type: this.view_type, active: false })).then(() => workspace.revealLeaf(leaf));
	}

	constructor(leaf, plugin) {
		super(leaf);
		this.plugin = plugin;
		this.env = plugin.env;
		this.current = null;
	}
	getViewType() { return VIEW_TYPE; }
	getDisplayText() { return "Connections"; }
	async onOpen() { await this.render_view(); }
	async render_target(target_item = this.current, params = {}) {
		if (!target_item) return false;
		await this.render_view({ ...params, connections_item: target_item });
		return true;
	}
	async render_view(params = {}) {
		if (!params.connections_item) params.connections_item = this.env.smart_sources.get(this.plugin.app.workspace.getActiveFile()?.path);
		this.current = params.connections_item ?? null;
	}
}

module.exports = class SmartConnectionsStub extends Plugin {
	get item_views() { return { ConnectionsItemView }; }
	async onload() {
		this.env = { smart_sources: { get: (path) => (path ? { key: path } : undefined) } };
		this.registerView(VIEW_TYPE, (leaf) => new ConnectionsItemView(leaf, this));
		this.open_connections_view = (...args) => {
			this.ensure_connections_view_leaf_location();
			return ConnectionsItemView.open(this.app.workspace, ...args);
		};
		this.registerEvent(this.app.workspace.on("file-open", (file) => {
			if (!file) return;
			for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) leaf.view.render_target(this.env.smart_sources.get(file.path));
		}));
	}
	/** Close the panel if it is not in the main window's right sidebar. */
	ensure_connections_view_leaf_location() {
		const leaf = ConnectionsItemView.get_leaf(this.app.workspace);
		if (leaf && leaf.getRoot() !== this.app.workspace.rightSplit) leaf.detach();
	}
	onunload() {
		this.app.workspace.detachLeavesOfType(VIEW_TYPE);
	}
};
