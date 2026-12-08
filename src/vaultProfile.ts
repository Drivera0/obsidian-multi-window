import { App, FileSystemAdapter, Keymap, Menu, Notice, Platform, setIcon, setTooltip, TFile, TFolder } from "obsidian";
import {
	getVaultList,
	openHelp,
	openSettings,
	openVault,
	openVaultChooser,
	setMenuParent,
	showVaultInFolder,
} from "./internals";

function basename(path: string): string {
	return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function plural(n: number, word: string): string {
	return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * The vault bar at the bottom of the main window's left sidebar (vault name,
 * help, settings), rebuilt for a pop-out window. Uses Obsidian's own classes,
 * so it looks the same; clicks do the same things as in the main window.
 */
export function createVaultProfile(app: App, doc: Document): HTMLElement {
	const basePath = app.vault.adapter instanceof FileSystemAdapter ? app.vault.adapter.getBasePath() : "";
	// Made in the window's own document; the caller moves it into place.
	const el = doc.createDocumentFragment().createDiv({ cls: "workspace-sidedock-vault-profile mw-vault-profile" });

	const switcher = el.createDiv({ cls: "workspace-drawer-vault-switcher" });
	setIcon(switcher.createDiv({ cls: "workspace-drawer-vault-switcher-icon" }), "chevrons-up-down");
	switcher.createDiv({ cls: "workspace-drawer-vault-name", text: app.vault.getName() });

	// Same tooltip as the main window: vault path and how many files/folders it has.
	switcher.addEventListener("mouseenter", () => {
		let files = 0;
		let folders = 0;
		for (const f of app.vault.getAllLoadedFiles()) {
			if (f instanceof TFile) files++;
			else if (f instanceof TFolder && !f.isRoot()) folders++;
		}
		setTooltip(switcher, `${basePath}\n\n${plural(files, "file")}, ${plural(folders, "folder")}`, { placement: "top" });
	});

	switcher.addEventListener("click", (evt) => {
		if (switcher.hasClass("has-active-menu")) return;
		const menu = new Menu();
		const vaults = getVaultList();
		for (const path of vaults?.paths ?? []) {
			const isCurrent = path === vaults?.current;
			menu.addItem((item) =>
				item
					.setTitle(basename(path))
					.setChecked(isCurrent)
					.onClick((e) => {
						if (isCurrent) return;
						const error = openVault(path);
						if (error) new Notice(`Failed to open vault. ${error}`);
						else if (e instanceof MouseEvent && Keymap.isModEvent(e)) activeWindow.close();
					}),
			);
		}
		if (vaults?.paths.length) menu.addSeparator();
		menu.addItem((item) => item.setTitle("Manage vaults...").setIcon("open-vault").onClick(() => openVaultChooser(app)));
		setMenuParent(menu, switcher);
		menu.showAtMouseEvent(evt);
	});

	switcher.addEventListener("contextmenu", (evt) => {
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle(Platform.isMacOS ? "Reveal in Finder" : "Show in system explorer")
				.setIcon("arrow-up-right")
				.onClick(() => showVaultInFolder(app)),
		);
		menu.addItem((item) =>
			item
				.setTitle("Copy path")
				.setIcon("clipboard")
				.onClick(async () => {
					await navigator.clipboard.writeText(basePath);
					new Notice("Copied to clipboard");
				}),
		);
		setMenuParent(menu, switcher);
		menu.showAtMouseEvent(evt);
	});

	const actions = el.createDiv({ cls: "workspace-drawer-vault-actions" });
	const help = actions.createSpan({ cls: "clickable-icon" });
	setIcon(help, "help");
	help.addEventListener("click", () => openHelp(app));
	const settings = actions.createSpan({ cls: "clickable-icon" });
	setIcon(settings, "lucide-settings");
	settings.addEventListener("click", () => openSettings(app));

	return el;
}
