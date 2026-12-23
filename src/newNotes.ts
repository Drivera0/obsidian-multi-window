import { App, Component, FuzzySuggestModal, moment, Notice, Plugin, TAbstractFile, TFile, TFolder } from "obsidian";
import type { FolderScope } from "./folderScope";
import { getTemplateFormats } from "./internals/app";
import { wrapMethod } from "./internals/patch";
import { isSameOrInside, templateFor } from "./paths";
import type { Saved } from "./saved";

/** A note made within this long after its folder was chosen counts as the new note. */
const NEW_NOTE_MS = 5000;
/** Wait this long before filling a new note, so Obsidian's own default template (1.16+) goes first. */
const FILL_DELAY_MS = 300;

/**
 * New notes made in a window that shows one folder go into that folder
 * (unless Obsidian already put them somewhere inside it), whichever way they
 * are made: new note button or command, a link to a missing note, Canvas,
 * Bases. A folder can have its own template, filled into new notes there
 * that are still empty.
 */
export class NewNotesInFolder extends Component {
	/** The folder a new note was just sent to. */
	private pending: { folder: string; until: number } | null = null;

	constructor(
		private app: App,
		private scope: FolderScope,
		private saved: Saved,
	) {
		super();
	}

	onload(): void {
		const { fileManager, vault } = this.app;
		// FileManager.getNewFileParent is public API; every way of making a note asks it.
		const undo = wrapMethod(fileManager, "getNewFileParent", (call) => {
			const parent = call();
			const scope = this.scope.get(activeWindow);
			if (!scope) return parent;
			const parentPath = (parent as TAbstractFile | null)?.path;
			const target = typeof parentPath === "string" && isSameOrInside(parentPath, scope.folder.path) ? parent : scope.folder;
			this.pending = { folder: (target as TAbstractFile).path, until: Date.now() + NEW_NOTE_MS };
			return target;
		});
		if (undo) this.register(undo);
		this.registerEvent(vault.on("create", (file) => void this.onCreate(file)));
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				void this.saved.renamePaths((p) => (isSameOrInside(p, oldPath) ? file.path + p.slice(oldPath.length) : p));
			}),
		);
	}

	/** Fill a just-made note with its folder's template, if it has one and the note is still empty. */
	private async onCreate(file: TAbstractFile): Promise<void> {
		const pending = this.pending;
		if (!(file instanceof TFile) || file.extension !== "md" || !pending || Date.now() > pending.until) return;
		if (!isSameOrInside(file.path, pending.folder)) return;
		this.pending = null;
		const templatePath = templateFor(await this.saved.templates.all(), file.path);
		const template = templatePath ? this.app.vault.getAbstractFileByPath(templatePath) : null;
		if (!(template instanceof TFile) || template === file) return;
		await new Promise((r) => window.setTimeout(r, FILL_DELAY_MS));
		const text = fillTemplate(await this.app.vault.read(template), file.basename, getTemplateFormats(this.app));
		await this.app.vault.process(file, (current) => (current.trim() ? current : text));
	}
}

/** The same variables as Obsidian's Templates core plugin: {{title}}, {{date}}, {{time}}, {{date:FORMAT}}, {{time:FORMAT}}. */
function fillTemplate(text: string, title: string, formats: { date: string | null; time: string | null }): string {
	const now = moment();
	return text.replace(/{{\s*(title|date|time)\s*(?::([^}]*))?}}/gi, (_m, name: string, format?: string) => {
		const key = name.toLowerCase();
		if (key === "title") return title;
		const fallback = key === "date" ? (formats.date ?? "YYYY-MM-DD") : (formats.time ?? "HH:mm");
		return now.format(format?.trim() || fallback);
	});
}

/** Ask for the template of new notes in `folder`, and save it. */
export function chooseFolderTemplate(app: App, saved: Saved, folder: TFolder): void {
	new TemplateSuggestModal(app, folder.path, (template) => {
		void saved.templates.set(folder.path, template?.path ?? null).then(() => {
			new Notice(
				template
					? `Multi Window: new notes in "${folder.name}" start from "${template.basename}".`
					: `Multi Window: new notes in "${folder.name}" start empty.`,
			);
		});
	}).open();
}

/** "Choose the new-note template for this window's folder." */
export function addTemplateCommand(plugin: Plugin, scope: FolderScope, saved: Saved): void {
	plugin.addCommand({
		id: "set-folder-template",
		name: "Choose the template for new notes in this window's folder",
		checkCallback: (checking) => {
			const folder = scope.get(activeWindow)?.folder;
			if (!folder) return false;
			if (!checking) chooseFolderTemplate(plugin.app, saved, folder);
			return true;
		},
	});
}

const NO_TEMPLATE = "No template";

class TemplateSuggestModal extends FuzzySuggestModal<TFile | typeof NO_TEMPLATE> {
	constructor(
		app: App,
		folder: string,
		private onChoose: (template: TFile | null) => void,
	) {
		super(app);
		this.setPlaceholder(`Template for new notes in "${folder}"…`);
	}

	getItems(): (TFile | typeof NO_TEMPLATE)[] {
		return [NO_TEMPLATE, ...this.app.vault.getMarkdownFiles()];
	}

	getItemText(item: TFile | typeof NO_TEMPLATE): string {
		return item === NO_TEMPLATE ? NO_TEMPLATE : item.path;
	}

	onChooseItem(item: TFile | typeof NO_TEMPLATE): void {
		this.onChoose(item === NO_TEMPLATE ? null : item);
	}
}
