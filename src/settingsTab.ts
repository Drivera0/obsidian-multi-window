import { App, Plugin, PluginSettingTab, Setting, SettingDefinitionItem } from "obsidian";
import { COLORS, FolderColor } from "./colors";
import { PREFS_CHANGE_EVENT } from "./events";
import { confirm } from "./modals";
import type { Saved } from "./saved";
import { AUTO, COLOR_LABEL } from "./windowColors";

/** One row of the page: a name, a line under it, and the controls `render` adds. */
interface Row {
	/** Stable name of the row, also set on its element as `data-mw-row` (for tests and CSS). */
	id: string;
	name: string;
	desc: string;
	render: (setting: Setting) => void;
}

/** A heading with the rows under it, and what to say when there are none. */
interface Section {
	heading: string;
	empty: string;
	rows: Row[];
}

/**
 * The plugin's page in Obsidian's settings: the two on/off choices, and what
 * has been saved with commands (folder colors, home notes, templates, layouts,
 * sessions), to look over, change or remove in one place. Everything here can
 * also be done with a command; the page saves nothing differently.
 *
 * The page is described once (`choices()` and `sections()`), and drawn in two
 * ways: Obsidian 1.13 and later draws it from `getSettingDefinitions()`, which
 * also makes it show up in the settings search; older versions call `display()`.
 */
export class MultiWindowSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		plugin: Plugin,
		private saved: Saved,
	) {
		super(app, plugin);
		// Read from data.json, or changed by a command while the page is open.
		plugin.registerEvent(app.workspace.on(PREFS_CHANGE_EVENT, () => this.refresh()));
		void saved.loaded();
	}

	// ---- what is on the page ----------------------------------------------------------

	private choices(): Row[] {
		const prefs = this.saved.prefs.get();
		const toggle = (id: "autoColors" | "homeNotesOn", name: string, desc: string): Row => ({
			id,
			name,
			desc,
			render: (setting) =>
				setting.addToggle((t) =>
					t.setValue(prefs[id]).onChange((on) => {
						void this.saved.prefs.update((p) => {
							p[id] = on;
						});
					}),
				),
		});
		return [
			toggle("autoColors", "Color windows by number", "Give each pop-out window a color from its number. A folder with a color of its own keeps it."),
			toggle(
				"homeNotesOn",
				"Open home notes",
				"When a window starts showing a folder, open the folder's home note in it: the one chosen below, or the note named like the folder.",
			),
		];
	}

	private sections(): Section[] {
		const prefs = this.saved.prefs.get();
		const remove = (tooltip: string, onClick: () => Promise<void>) => (setting: Setting) =>
			void setting.addExtraButton((b) =>
				b
					.setIcon("x")
					.setTooltip(tooltip)
					.onClick(() => void onClick().then(() => this.refresh())),
			);
		const none = (command: string) => `None yet. Add one with the command "${command}".`;
		return [
			{
				heading: "Folder colors",
				empty: none("Choose the color of this window's folder"),
				rows: Object.entries(prefs.folderColors).map(([folder, color]) => ({
					id: `color:${folder}`,
					name: folder || "/",
					desc: "",
					render: (setting) => {
						setting.addDropdown((d) => {
							for (const c of ["none", ...COLORS] as FolderColor[]) d.addOption(c, COLOR_LABEL[c]);
							d.setValue(color).onChange((c) => {
								void this.saved.prefs.update((p) => {
									p.folderColors[folder] = c as FolderColor;
								});
							});
						});
						remove(`Remove: ${COLOR_LABEL[AUTO].toLowerCase()}`, () =>
							this.saved.prefs.update((p) => {
								delete p.folderColors[folder];
							}),
						)(setting);
					},
				})),
			},
			{
				heading: "Home notes",
				empty: none("Choose the home note of this window's folder"),
				rows: Object.entries(prefs.homeNotes).map(([folder, note]) => ({
					id: `home:${folder}`,
					name: folder || "/",
					desc: note,
					render: remove("Remove", () =>
						this.saved.prefs.update((p) => {
							delete p.homeNotes[folder];
						}),
					),
				})),
			},
			{
				heading: "Templates for new notes",
				empty: none("Choose the template for new notes in this window's folder"),
				rows: Object.entries(this.saved.templates.current()).map(([folder, template]) => ({
					id: `template:${folder}`,
					name: folder || "/",
					desc: template,
					render: remove("Remove", () => this.saved.templates.set(folder, null)),
				})),
			},
			{
				heading: "Saved window layouts",
				empty: none("Save this window's layout"),
				rows: this.saved.layouts.current().map(({ name, scope }) => ({
					id: `layout:${name}`,
					name,
					desc: scope ? `Folder: ${scope.path}` : "",
					render: remove("Delete", async () => {
						if (await confirm(this.app, "Delete window layout", `Delete the saved layout "${name}"? Open windows are not affected.`)) {
							await this.saved.layouts.delete(name);
						}
					}),
				})),
			},
			{
				heading: "Sessions",
				empty: none("Save all windows as a session"),
				rows: this.saved.sessions.current().map(({ name, windows }) => ({
					id: `session:${name}`,
					name,
					desc: windows.length === 1 ? "1 window" : `${windows.length} windows`,
					render: remove("Delete", async () => {
						if (await confirm(this.app, "Delete session", `Delete the session "${name}"? Open windows are not affected.`)) {
							await this.saved.sessions.delete(name);
						}
					}),
				})),
			},
		];
	}

	// ---- drawing it ---------------------------------------------------------------------

	/** Obsidian 1.13 and later: the page as definitions, which it draws and indexes for search. */
	getSettingDefinitions(): SettingDefinitionItem[] {
		const item = (row: Row) => ({
			id: row.id,
			name: row.name,
			desc: row.desc,
			render: (setting: Setting) => {
				setting.settingEl.setAttribute("data-mw-row", row.id);
				row.render(setting);
			},
		});
		return [
			...this.choices().map(item),
			...this.sections().map((s) => ({ type: "list" as const, heading: s.heading, emptyState: s.empty, items: s.rows.map(item) })),
		];
	}

	/** Before Obsidian 1.13: the same page, drawn here. Later versions do not call this. */
	display(): void {
		const el = this.containerEl;
		el.empty();
		const draw = (row: Row) => {
			const setting = new Setting(el).setName(row.name).setDesc(row.desc);
			setting.settingEl.setAttribute("data-mw-row", row.id);
			row.render(setting);
		};
		this.choices().forEach(draw);
		for (const section of this.sections()) {
			new Setting(el).setName(section.heading).setHeading();
			if (section.rows.length) section.rows.forEach(draw);
			else el.createEl("p", { cls: "setting-item-description", text: section.empty });
		}
	}

	/** Draw the page again after what it shows changed. */
	private refresh(): void {
		// update() is Obsidian 1.13 and later: it reads the definitions again.
		const update = (this as { update?: () => void }).update;
		if (typeof update === "function") update.call(this);
		else if (this.containerEl.isShown()) this.display();
	}
}
