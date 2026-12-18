import { App, Component, FuzzySuggestModal, Notice, Plugin, TFile } from "obsidian";
import { SCOPE_CHANGE_EVENT } from "./events";
import type { FolderScope } from "./folderScope";
import { homeNoteFor } from "./paths";
import type { Persistence } from "./persistence";
import { editorLeafOf } from "./windowHotkeys";
import type { WindowManager } from "./windowManager";

/**
 * Home note per folder: a window that starts showing a folder opens that
 * folder's home note, if its tab is empty. The home note is the one chosen
 * for the folder, else a note named like the folder, else its index or
 * README note. Can be turned off.
 */
export class HomeNotes extends Component {
	constructor(
		private app: App,
		private manager: WindowManager,
		private scope: FolderScope,
		private persistence: Persistence,
	) {
		super();
	}

	onload(): void {
		this.registerEvent(this.app.workspace.on(SCOPE_CHANGE_EVENT, (win: Window) => void this.openHome(win)));
	}

	/** The home note of `folder`, or null. */
	homeOf(folder: string): TFile | null {
		const files = this.app.vault.getMarkdownFiles().map((f) => f.path);
		const path = homeNoteFor(folder, files, this.persistence.prefs().homeNotes[folder] ?? null);
		const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
		return file instanceof TFile ? file : null;
	}

	private async openHome(win: Window): Promise<void> {
		if (!this.persistence.prefs().homeNotesOn || win.closed) return;
		const folder = this.scope.get(win)?.folder;
		if (!folder) return;
		const leaf = editorLeafOf(this.manager, win);
		// Only into an empty tab: a note already open stays.
		if (!leaf || leaf.view.getViewType() !== "empty") return;
		const home = this.homeOf(folder.path);
		if (home) await leaf.openFile(home);
	}
}

export function addHomeNoteCommands(plugin: Plugin, scope: FolderScope, persistence: Persistence): void {
	plugin.addCommand({
		id: "choose-home-note",
		name: "Choose the home note of this window's folder",
		checkCallback: (checking) => {
			const folder = scope.get(activeWindow)?.folder;
			if (!folder) return false;
			if (!checking) {
				new HomeSuggestModal(plugin.app, folder.path, (note) => {
					void persistence
						.updatePrefs((p) => {
							if (note) p.homeNotes[folder.path] = note.path;
							else delete p.homeNotes[folder.path];
						})
						.then(() =>
							new Notice(
								note
									? `Multi Window: windows opening on "${folder.name}" open "${note.basename}".`
									: `Multi Window: "${folder.name}" uses a note named like it, or its index or README note, if there is one.`,
							),
						);
				}).open();
			}
			return true;
		},
	});
	plugin.addCommand({
		id: "toggle-home-notes",
		name: "Turn folder home notes on or off",
		callback: () => {
			void persistence
				.updatePrefs((p) => {
					p.homeNotesOn = !p.homeNotesOn;
				})
				.then(() =>
					new Notice(
						persistence.prefs().homeNotesOn
							? "Multi Window: windows opening on a folder open its home note."
							: "Multi Window: windows opening on a folder no longer open its home note.",
					),
				);
		},
	});
}

const AUTOMATIC = "Automatic: a note named like the folder, or its index or README";

class HomeSuggestModal extends FuzzySuggestModal<TFile | typeof AUTOMATIC> {
	constructor(
		app: App,
		private folder: string,
		private onChoose: (note: TFile | null) => void,
	) {
		super(app);
		this.setPlaceholder(`Home note of "${folder}"…`);
	}

	getItems(): (TFile | typeof AUTOMATIC)[] {
		const prefix = this.folder + "/";
		return [AUTOMATIC, ...this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix))];
	}

	getItemText(item: TFile | typeof AUTOMATIC): string {
		return item === AUTOMATIC ? AUTOMATIC : item.path;
	}

	onChooseItem(item: TFile | typeof AUTOMATIC): void {
		this.onChoose(item === AUTOMATIC ? null : item);
	}
}
