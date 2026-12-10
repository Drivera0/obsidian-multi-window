// A small stand-in for the Folder Focus Mode plugin, written for the e2e tests.
// It has the same instance fields and method names as Folder Focus Mode 0.9.x
// and the same behaviour that matters here: one focus for the whole app,
// drawn in every file explorer it finds.
const { Plugin } = require("obsidian");

const inside = (folder, path) => path === folder || path.startsWith(folder + "/") || folder.startsWith(path + "/") || path === "/";

module.exports = class FolderFocusStub extends Plugin {
	async onload() {
		this.focusModeEnabled = false;
		this.focusModePath = null;
		this.upClicks = 0;
		this.app.workspace.onLayoutReady(() => this.initialiseFocusButton());
		this.app.workspace.onLayoutReady(() => this.initialiseUpButton());
		this.registerEvent(this.app.workspace.on("file-open", (file) => {
			if (!this.focusModeEnabled || !file || inside(this.focusModePath, file.path)) return;
			this.hideTreeElements(file.parent.path);
		}));
	}

	onunload() {
		for (const leaf of this.getFileExplorers()) leaf.view.containerEl.querySelector(".focus-folder-button")?.remove();
	}

	hideTreeElements(path) {
		this.focusModeEnabled = true;
		this.focusModePath = path;
		this.resetClasses();
		for (const leaf of this.app.workspace.getLeavesOfType("file-explorer")) {
			for (const [key, item] of Object.entries(leaf.view.fileItems)) item.el.classList.toggle("hidden-tree-element", !inside(path, key));
			leaf.view.containerEl.querySelector(".focus-folder-button")?.setAttribute("aria-label", "Unfocus folder");
		}
	}

	showAllTreeElements() {
		this.focusModeEnabled = false;
		this.focusModePath = null;
		this.resetClasses();
		for (const leaf of this.app.workspace.getLeavesOfType("file-explorer")) {
			for (const item of Object.values(leaf.view.fileItems)) item.el.classList.remove("hidden-tree-element");
			leaf.view.containerEl.querySelector(".focus-folder-button")?.setAttribute("aria-label", "Focus on this file folder");
		}
	}

	resetClasses() {
		for (const leaf of this.getFileExplorers()) leaf.view.containerEl.classList.toggle("folder-focus-mode", this.focusModeEnabled);
	}

	getFileExplorers() {
		return this.app.workspace.getLeavesOfType("file-explorer");
	}

	initialiseFocusButton() {
		for (const leaf of this.getFileExplorers()) this.addFocusFolderButton(leaf);
	}

	initialiseUpButton() {
		for (const leaf of this.getFileExplorers()) this.registerDomEvent(leaf.view.containerEl, "click", () => this.upClicks++);
	}

	addFocusFolderButton(leaf) {
		const nav = leaf.view.containerEl.querySelector("div.nav-buttons-container");
		if (!nav) return;
		let button = nav.querySelector(".focus-folder-button");
		if (!button) {
			button = nav.createDiv({ cls: "focus-folder-button" });
			this.registerDomEvent(button, "click", () => {
				if (this.focusModeEnabled) this.showAllTreeElements();
				else this.hideTreeElements(this.app.workspace.getActiveFile()?.parent?.path ?? "/");
			});
		}
		button.setAttribute("aria-label", this.focusModeEnabled ? "Unfocus folder" : "Focus on this file folder");
	}
};
