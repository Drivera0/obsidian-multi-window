// Test suites. Each function runs INSIDE Obsidian's main window (it is sent as
// source text), so it can only use the helpers defined in PRELUDE below.
// Use check(name, actual, expected) for every assertion.

/* global app, mw, ID, wait, until, check, paths, bar, click, folder, files, mainExplorer, followViews, menuTitles, setActive, closeWindows, savedData, windowState */

/** Helpers available to every suite. `ID` is the plugin id, set by the runner. */
export const PRELUDE = `
const mw = app.plugins.plugins[ID];
const results = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Wait until fn() returns something truthy (polls; gives up after ms and returns the last value). */
const until = async (fn, ms = 10000) => {
	let v;
	for (const end = Date.now() + ms; Date.now() < end; await wait(200)) {
		try { v = await fn(); } catch { v = undefined; }
		if (v) return v;
	}
	return v;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (name, actual, expected) => results.push({ name, ok: same(actual, expected), actual, expected });
const folder = (path) => app.vault.getAbstractFileByPath(path);
const files = () => app.vault.getFiles().map((f) => f.path).sort();
/** Paths shown at the top level (and in expanded folders) of a file explorer. */
const paths = (leaf) => leaf ? [...leaf.view.containerEl.querySelectorAll(".nav-files-container .tree-item-self[data-path]")].map((e) => e.getAttribute("data-path")) : null;
/** The folder bar of an explorer: its text and button labels. */
const bar = (leaf) => {
	const el = leaf.view.containerEl.querySelector(".mw-scope-bar");
	return el ? { text: el.textContent, buttons: [...el.querySelectorAll("[aria-label]")].map((b) => b.getAttribute("aria-label")) } : null;
};
const click = (leaf, labelStart) => {
	const b = [...leaf.view.containerEl.querySelectorAll(".mw-scope-bar [aria-label]")].find((x) => x.getAttribute("aria-label").startsWith(labelStart));
	if (!b) throw new Error("no folder bar button " + labelStart);
	b.click();
};
const mainExplorer = () => app.workspace.getLeavesOfType("file-explorer").find((l) => l.view.containerEl.win === window);
/** Outline, backlink and outgoing-link leaves in the sidebars of window w. */
const followViews = (w) => {
	const out = {};
	app.workspace.iterateAllLeaves((l) => {
		const type = l.view.getViewType();
		if (!["outline", "backlink", "outgoing-link"].includes(type) || l.view.containerEl.win !== w) return;
		if (w === window && l.getRoot() === app.workspace.rootSplit) return;
		out[type] = l;
	});
	return out;
};
/** Titles of the items plugins add to a file's right-click menu. */
const menuTitles = (file) => {
	const titles = [];
	const item = { setSection() { return this; }, setTitle(t) { titles.push(t); return this; }, setIcon() { return this; }, onClick() { return this; }, setChecked() { return this; } };
	const menu = { addItem(cb) { cb(Object.create(item)); return this; }, addSeparator() { return this; } };
	app.workspace.trigger("file-menu", menu, file, "file-explorer");
	return titles;
};
/** Make commands and menus act as if window w were focused. */
const setActive = (w) => { window.activeWindow = w; window.activeDocument = w.document; };
const closeWindows = async () => {
	for (const m of mw.manager.getManagedWindows()) m.win.close();
	await wait(1000);
};
const savedData = async () => JSON.parse(await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ID + "/data.json"));
const windowState = () => mw.manager.getManagedWindows().map((m) => ({
	scope: mw.scope.get(m.win)?.folder.path ?? null,
	locked: !!mw.scope.get(m.win)?.locked,
	right: mw.manager.isCollapsed(m, "right"),
}));
`;

/** Phase 2: one folder per window. */
export async function folderScope() {
	await closeWindows();
	const VAULT = ["Alpha", "Beta", "Root note.md"];
	const mainExp = mainExplorer();
	check("main explorer shows the whole vault", paths(mainExp), VAULT);

	const m = await mw.manager.openWindow();
	await wait(1500);
	check("new window is a pop-out", m.win !== window, true);
	const exp = mw.manager.explorerLeaves(m)[0];
	check("pop-out has a core file explorer", exp?.view.getViewType(), "file-explorer");
	check("pop-out explorer shows the whole vault", paths(exp), VAULT);

	mw.scope.set(m.win, folder("Alpha"));
	await wait(600);
	check("scoped explorer shows only the folder", paths(exp), ["Alpha/Sub", "Alpha/Alpha note.md"]);
	check("main explorer is unchanged", paths(mainExp), VAULT);
	check("folder bar names the folder", bar(exp)?.text, "Alpha");
	check("title names window and folder", m.win.document.title.startsWith("Window 2 · Alpha · "), true);

	await exp.view.createAbstractFile("file", app.vault.getRoot());
	await wait(600);
	const created = files().filter((p) => p.includes("Untitled"));
	check("new note is created inside the folder", created, ["Alpha/Untitled.md"]);
	for (const p of created) await app.vault.delete(folder(p));

	// Folder bar buttons
	mw.scope.set(m.win, folder("Alpha/Sub"));
	await wait(300);
	click(exp, "Show the parent");
	await wait(300);
	check("parent button shows the parent folder", mw.scope.get(m.win)?.folder.path, "Alpha");
	click(exp, "Lock this");
	await wait(300);
	check("lock button locks the folder", mw.scope.get(m.win)?.locked, true);
	check("locked bar has only the lock button", bar(exp)?.buttons.length, 2);
	click(exp, "Folder is locked");
	await wait(300);
	check("lock button unlocks the folder", mw.scope.get(m.win)?.locked, false);
	click(exp, "Show the whole");
	await wait(400);
	check("whole-vault button clears the folder", mw.scope.get(m.win) ?? null, null);
	check("whole vault shown again", paths(exp), VAULT);

	// Commands follow the focused window
	const cmd = (id) => app.commands.findCommand(ID + ":" + id);
	const available = () => ["choose-window-folder", "show-whole-vault", "toggle-folder-lock"].map((id) => !!cmd(id)?.checkCallback?.(true));
	setActive(m.win);
	check("commands offered in an unscoped window", available(), [true, false, false]);
	mw.scope.set(m.win, folder("Alpha"), true);
	check("commands offered in a locked window", available(), [false, false, true]);

	// Right-click menu
	check("folder menu in a locked window", menuTitles(folder("Beta")).filter((t) => /window/i.test(t)), ["Open in new window"]);
	mw.scope.setLocked(m.win, false);
	check("folder menu in an unlocked window", menuTitles(folder("Beta")).filter((t) => /window/i.test(t)), ["Open in new window", "Show only this folder in this window"]);
	setActive(window);

	// Dropping a file on the empty space under a scoped tree moves it into the folder
	await wait(300);
	const W = m.win;
	const root = folder("Root note.md");
	app.dragManager.draggable = { source: "file-explorer", type: "file", file: root, title: root.basename };
	const dt = new W.DataTransfer();
	const c = exp.view.navFileContainerEl;
	c.dispatchEvent(new W.DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
	c.dispatchEvent(new W.DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
	await wait(800);
	app.dragManager.draggable = null;
	check("drop on empty space moves the file into the folder", files().includes("Alpha/Root note.md"), true);
	const moved = folder("Alpha/Root note.md");
	if (moved) await app.fileManager.renameFile(moved, "Root note.md");
	await wait(300);

	// Rename and delete the scoped folder
	await app.fileManager.renameFile(folder("Alpha"), "Alpha2");
	await wait(800);
	check("scope follows a renamed folder", mw.scope.get(m.win)?.folder.path, "Alpha2");
	check("bar shows the new name", bar(exp)?.text, "Alpha2");
	await app.fileManager.renameFile(folder("Alpha2"), "Alpha");
	await wait(800);
	await app.vault.createFolder("Temp");
	await app.vault.create("Temp/t.md", "x");
	mw.scope.set(m.win, folder("Temp"));
	await wait(400);
	await app.vault.delete(folder("Temp"), true);
	await wait(800);
	check("deleting the folder clears the scope", mw.scope.get(m.win) ?? null, null);
	check("deleting the folder shows the whole vault", paths(exp), VAULT);

	// Open folder in new window
	await mw.openFolderWindow(folder("Beta"));
	await wait(1500);
	const ms = mw.manager.getManagedWindows();
	const m3 = ms[ms.length - 1];
	const exp3 = mw.manager.explorerLeaves(m3)[0];
	check("folder window opens locked on the folder", { path: mw.scope.get(m3.win)?.folder.path, locked: mw.scope.get(m3.win)?.locked }, { path: "Beta", locked: true });
	check("folder window explorer", paths(exp3), ["Beta/Beta note.md"]);
	check("folder window title", m3.win.document.title.startsWith("Window 3 · Beta · "), true);
	await closeWindows();
}

/** Phase 3: pop-out sidebars look like the main window's and really hide when collapsed. */
export async function sidebarStyles() {
	await closeWindows();
	const m = await mw.manager.openWindow();
	await wait(1500);
	const W = m.win;
	const display = (el) => (el ? W.getComputedStyle(el).display : "missing");
	if (mw.manager.isCollapsed(m, "right")) mw.manager.setCollapsed(m, "right", false);
	await wait(300);
	const col = m.right.containerEl;
	const before = col.previousElementSibling;
	const handle = () => [...(before?.children ?? [])].find((c) => c.classList.contains("workspace-leaf-resize-handle"));
	check("right sidebar is shown", display(col) !== "none", true);
	check("resize handle next to a shown sidebar is visible", display(handle()) !== "none", true);
	mw.manager.setCollapsed(m, "right", true);
	await wait(300);
	check("collapsed sidebar is hidden", display(col), "none");
	check("resize handle next to a collapsed sidebar is hidden", display(handle()), "none");
	mw.manager.setCollapsed(m, "right", false);
	await wait(300);
	check("expanded sidebar is shown again", display(col) !== "none", true);
	check("resize handle is visible again", display(handle()) !== "none", true);
	const side = m.left.containerEl;
	const shownButtons = [".workspace-tab-header-new-tab", ".workspace-tab-header-tab-list", ".workspace-tab-header-inner-close-button"]
		.flatMap((sel) => [...side.querySelectorAll(sel)])
		.filter((el) => display(el) !== "none").length;
	check("sidebar tab headers hide new-tab, tab-list and close buttons", shownButtons, 0);
	await closeWindows();
}

/** Phase 6: the main window can be scoped too. */
export async function mainWindowScope() {
	const VAULT = ["Alpha", "Beta", "Root note.md"];
	const mainExp = mainExplorer();
	mw.scope.set(window, folder("Beta"));
	await wait(600);
	check("main explorer shows only the folder", paths(mainExp), ["Beta/Beta note.md"]);
	check("main folder bar", bar(mainExp)?.text, "Beta");
	check("main title starts with the folder", document.title.startsWith("Beta · "), true);
	mw.scope.set(window, null);
	await wait(600);
	check("main explorer shows the whole vault again", paths(mainExp), VAULT);
	check("main title without folder", document.title.startsWith("Beta · "), false);
}

/** Phase 4: outline, backlinks and outgoing links follow their own window. */
export async function windowContext() {
	await closeWindows();
	const m = await mw.manager.openWindow();
	await wait(1500);
	for (const leaf of [...Object.values(followViews(window)), ...Object.values(followViews(m.win))]) await leaf.loadIfDeferred?.();
	app.workspace.trigger("layout-change");
	await wait(500);
	const shown = (w) => Object.fromEntries(Object.entries(followViews(w)).map(([t, l]) => [t, l.view.file?.path ?? null]).sort());
	const all = (path) => ({ backlink: path, "outgoing-link": path, outline: path });

	let mainLeaf = null;
	app.workspace.iterateRootLeaves((l) => {
		if (!mainLeaf && l.getRoot() === app.workspace.rootSplit) mainLeaf = l;
	});
	const popLeaf = mw.manager.getEditorLeaf(m);

	await mainLeaf.openFile(folder("Alpha/Alpha note.md"));
	app.workspace.setActiveLeaf(mainLeaf, { focus: true });
	await wait(600);
	check("main views follow the main window's note", shown(window), all("Alpha/Alpha note.md"));

	await popLeaf.openFile(folder("Beta/Beta note.md"));
	app.workspace.setActiveLeaf(popLeaf, { focus: true });
	await wait(600);
	check("pop-out views follow the pop-out's note", shown(m.win), all("Beta/Beta note.md"));
	check("main views keep the main window's note", shown(window), all("Alpha/Alpha note.md"));

	app.workspace.setActiveLeaf(mainLeaf, { focus: true });
	await mainLeaf.openFile(folder("Root note.md"));
	await wait(600);
	check("main views follow a new note in the main window", shown(window), all("Root note.md"));
	check("pop-out views keep their note", shown(m.win), all("Beta/Beta note.md"));

	const outline = followViews(window).outline;
	outline.setPinned(true);
	await mainLeaf.openFile(folder("Alpha/Alpha note.md"));
	await wait(600);
	check("a pinned outline keeps its note", outline.view.file?.path, "Root note.md");
	outline.setPinned(false);
	await closeWindows();
}

/** Phase 5, before a restart: set up windows to restore. */
export async function persistenceSetup() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	await wait(1500);
	await mw.openFolderWindow(folder("Beta"));
	const b = await until(() => mw.manager.getManagedWindows().find((m) => m.win !== a.win));
	await wait(1500);
	mw.scope.set(a.win, folder("Alpha/Sub"));
	mw.scope.set(window, folder("Alpha"), true);
	mw.manager.setCollapsed(a, "right", true);
	mw.manager.setCollapsed(b, "right", false);
	app.workspace.trigger("multi-window:sidebar-toggle", a.win);
	await wait(2000);
	app.workspace.requestSaveLayout();
	const savedNow = async () => (await savedData()).windows.map((w) => [w.scope?.path ?? null, w.collapsed.right]).sort();
	const want = [["Alpha/Sub", true], ["Beta", false]];
	const saved = await until(async () => { const v = await savedNow(); return same(v, want) ? v : null; }) ?? await savedNow();
	check("windows are saved", saved, [["Alpha/Sub", true], ["Beta", false]]);
}

/** Phase 5, after a restart: each window got its folder, lock and sidebars back. */
export async function persistenceVerify() {
	await until(() => windowState().length === 2 && windowState().every((w) => w.scope));
	await wait(1000);
	const state = windowState().sort((x, y) => String(x.scope).localeCompare(String(y.scope)));
	check("both windows came back with their state", state, [
		{ scope: "Alpha/Sub", locked: false, right: true },
		{ scope: "Beta", locked: true, right: false },
	]);
	check("main window kept its folder", { path: mw.scope.get(window)?.folder.path, locked: mw.scope.get(window)?.locked }, { path: "Alpha", locked: true });
	// Flip the collapsed sidebars, so the other window has to restore one next time.
	for (const m of mw.manager.getManagedWindows()) await mw.manager.toggle(m, "right");
	await wait(2000);
}

/** Phase 5, after a second restart: flipped state restored; then close one window. */
export async function persistenceVerifyFlipped() {
	await until(() => windowState().length === 2 && windowState().every((w) => w.scope));
	await wait(1000);
	const state = windowState().sort((x, y) => String(x.scope).localeCompare(String(y.scope)));
	check("flipped sidebars came back", state, [
		{ scope: "Alpha/Sub", locked: false, right: false },
		{ scope: "Beta", locked: true, right: true },
	]);
	const beta = mw.manager.getManagedWindows().find((m) => mw.scope.get(m.win)?.folder.path === "Beta");
	beta.win.close();
	await wait(4500);
	check("a closed window is forgotten", (await savedData()).windows.map((w) => w.scope?.path ?? null), ["Alpha/Sub"]);
}

/** Phase 5, after a third restart: only the window left open came back. */
export async function persistenceVerifyClosed() {
	await wait(1000);
	check("only the remaining window came back", windowState(), [{ scope: "Alpha/Sub", locked: false, right: false }]);
	mw.scope.set(window, null);
	await closeWindows();
}
