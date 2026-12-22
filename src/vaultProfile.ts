import { App, FileSystemAdapter, Menu, Notice, Platform, setIcon, setTooltip, TFile, TFolder } from "obsidian";
import { openHelp, openSettings, openVaultChooser, setMenuParent, showVaultInFolder } from "./internals/app";

function plural(n: number, word: string): string {
	return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * The vault bar at the bottom of the main window's left sidebar (vault name,
 * help, settings), rebuilt for a pop-out window. Uses Obsidian's own classes,
 * so it looks the same; clicks do the same things as in the main window.
 */
export function createVaultProfile(app: App): HTMLElement {
	const basePath = app.vault.adapter instanceof FileSystemAdapter ? app.vault.adapter.getBasePath() : "";
	// Detached; the caller moves it into the window, which adopts it into that window's document.
	const el = createDiv({ cls: "workspace-sidedock-vault-profile mw-vault-profile" });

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

	// Opens Obsidian's own vault switcher, which lists and opens your vaults.
	switcher.addEventListener("click", () => openVaultChooser(app));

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
