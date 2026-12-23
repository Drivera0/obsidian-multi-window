// Every feature of the plugin, in the order they load. To add one: write its
// module, then add an entry here. Nothing else needs to know about it.

import type { Core, Feature } from "./feature";
import { FolderFocusCompat } from "./folderFocus";
import { addScopeCommands } from "./folderScope";
import { addHomeNoteCommands, HomeNotes } from "./homeNotes";
import { addLayoutCommands } from "./layouts";
import { addLinkedScrollCommands, LinkedScroll } from "./linkedScroll";
import { addTemplateCommand, NewNotesInFolder } from "./newNotes";
import { addReadingCommands, ReadingWindow } from "./readingWindow";
import { ScopedGraph } from "./scopedGraph";
import { ScopedBacklinks, ScopedBases, ScopedBookmarks, ScopedTags } from "./scopedPanels";
import { ScopedSearch } from "./scopedSearch";
import { ScopedSwitcher } from "./scopedSwitcher";
import { addSessionCommands } from "./sessions";
import { MultiWindowSettingTab } from "./settingsTab";
import { SmartPluginsCompat } from "./smartPlugins";
import { addArrangeCommands } from "./windowArrange";
import { WindowChrome } from "./windowChrome";
import { addColorCommands, colorCss, WindowColors } from "./windowColors";
import { WindowContext } from "./windowContext";
import { addFocusCommand, WindowFocus } from "./windowFocus";
import { addGroupCommands } from "./windowGroups";
import { addWindowCommands } from "./windowHotkeys";
import { WindowIndicator } from "./windowIndicator";
import { addOpenCommands } from "./windowOpening";
import { addThemeCommands, WindowThemes } from "./windowTheme";
import { addZoomCommands, WindowZoom } from "./windowZoom";

/** The features, as a new list: the window colors made by one entry are used by a later one. */
export function features(): Feature[] {
	/** Set by "window-colors"; without it (it failed to load) the number badges have no color. */
	let colors: WindowColors | null = null;

	return [
		{
			id: "folder-commands",
			load: ({ plugin, scope }) => addScopeCommands(plugin, scope),
		},
		{
			id: "combined-window-commands",
			load: ({ plugin, groups }) => addGroupCommands(plugin, groups),
		},
		{
			// Go to window N, move this tab to window N.
			id: "window-hotkeys",
			load: ({ plugin, manager, groups }) => addWindowCommands(plugin, manager, groups),
		},
		{
			id: "arrange-windows",
			load: ({ plugin, manager, groups }) => addArrangeCommands(plugin, manager, groups),
		},
		{
			// Windows that scroll together.
			id: "linked-scroll",
			load: ({ app, plugin, manager, groups, saved }) =>
				addLinkedScrollCommands(plugin, plugin.addChild(new LinkedScroll(app, manager, groups, saved))),
		},
		{
			// Links clicked in other windows open in the reading window.
			id: "reading-window",
			load: ({ app, plugin, manager, groups, saved }) =>
				addReadingCommands(plugin, plugin.addChild(new ReadingWindow(app, manager, groups, saved)), groups),
		},
		{
			// Save a window's layout by name; open it again in a new window.
			id: "saved-layouts",
			load: ({ plugin, groups, scope, saved }) => addLayoutCommands(plugin, groups, scope, saved),
		},
		{
			// Save and reopen every window at once.
			id: "sessions",
			load: ({ plugin, sessions, saved }) => addSessionCommands(plugin, sessions, saved),
		},
		{
			// New notes go into the folder of the window they are made in, with that folder's template.
			id: "new-notes-in-folder",
			load: ({ app, plugin, scope, saved }) => {
				plugin.addChild(new NewNotesInFolder(app, scope, saved));
				addTemplateCommand(plugin, scope, saved);
			},
		},
		{
			id: "home-notes",
			load: ({ app, plugin, manager, scope, saved }) => {
				plugin.addChild(new HomeNotes(app, manager, scope, saved));
				addHomeNoteCommands(plugin, scope, saved);
			},
		},
		{
			// Open a new window or a folder in one; toggle a window's sidebars.
			id: "open-windows",
			load: (core) => addOpenCommands(core),
		},
		// Search, the graph, tags, backlinks, Bases, bookmarks and the quick
		// switcher find notes in their own window's folder.
		{ id: "scoped-search", load: ({ app, plugin, scope }) => void plugin.addChild(new ScopedSearch(app, scope)) },
		{ id: "scoped-graph", load: ({ app, plugin, scope }) => void plugin.addChild(new ScopedGraph(app, scope)) },
		{ id: "scoped-tags", load: ({ app, plugin, scope }) => void plugin.addChild(new ScopedTags(app, scope)) },
		{ id: "scoped-backlinks", load: ({ app, plugin, scope }) => void plugin.addChild(new ScopedBacklinks(app, scope)) },
		{ id: "scoped-bases", load: ({ app, plugin, scope }) => void plugin.addChild(new ScopedBases(app, scope)) },
		{ id: "scoped-bookmarks", load: ({ app, plugin, scope }) => void plugin.addChild(new ScopedBookmarks(app, scope)) },
		{ id: "scoped-switcher", load: ({ app, plugin, scope }) => void plugin.addChild(new ScopedSwitcher(app, scope)) },
		{
			// The Folder Focus Mode plugin: a separate focused folder in each window.
			id: "folder-focus-mode",
			load: ({ app, plugin }) => void plugin.addChild(new FolderFocusCompat(app)),
		},
		{
			// Smart Connections and Smart Lookup: their panels open and follow notes in their own window.
			id: "smart-plugins",
			load: ({ app, plugin, manager }) => void plugin.addChild(new SmartPluginsCompat(app, manager)),
		},
		{
			// Outline, backlinks... follow the note active in their own window.
			id: "window-context",
			load: ({ app, plugin, manager }) => void plugin.addChild(new WindowContext(app, manager)),
		},
		{
			// Each window's color: a strip along its top and its number badge.
			id: "window-colors",
			load: ({ app, plugin, manager, groups, scope, saved }) => {
				colors = plugin.addChild(new WindowColors(app, manager, groups, scope, saved));
				addColorCommands(plugin, scope, saved);
			},
		},
		{
			id: "window-zoom",
			load: ({ app, plugin, manager, groups, saved }) => addZoomCommands(plugin, plugin.addChild(new WindowZoom(app, manager, groups, saved))),
		},
		{
			id: "window-theme",
			load: ({ app, plugin, manager, groups, saved }) => addThemeCommands(plugin, plugin.addChild(new WindowThemes(app, manager, groups, saved))),
		},
		{
			id: "focus-mode",
			load: ({ app, plugin, manager, groups, saved }) => addFocusCommand(plugin, plugin.addChild(new WindowFocus(app, manager, groups, saved))),
		},
		{
			// The ribbon and the window numbers in each of our windows.
			id: "window-chrome",
			load: ({ app, plugin, manager, groups, scope }: Core) => {
				const chrome = new WindowChrome(app, manager);
				plugin.addChild(
					new WindowIndicator(
						app,
						manager,
						groups,
						chrome,
						(win) => scope.label(win),
						(number, folder) => {
							const color = colors?.colorOf(number, folder);
							return color ? colorCss(color, "--mw-badge-color") : null;
						},
					),
				);
				plugin.addChild(chrome);
			},
		},
		{
			// The plugin's page in Obsidian's settings.
			id: "settings-tab",
			load: ({ app, plugin, saved }) => plugin.addSettingTab(new MultiWindowSettingTab(app, plugin, saved)),
		},
	];
}
