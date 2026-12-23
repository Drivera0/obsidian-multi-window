// Test suites. Each function runs INSIDE Obsidian's main window (it is sent as
// source text), so it can only use the helpers defined in PRELUDE below.
// Use check(name, actual, expected) for every assertion.

/* global app, mw, ID, wait, until, check, paths, bar, click, folder, files, mainExplorer, followViews, menuTitles, setActive, closeWindows, savedData, windowState, shownNotes, badges, dragBadge, byNumber */

/** Helpers available to every suite. `ID` is the plugin id, set by the runner. */
export const PRELUDE = `
const mw = app.plugins.plugins[ID];
const results = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isMac = navigator.platform.startsWith("Mac");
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
	for (const m of mw.manager.windows.all()) m.win.close();
	await wait(1000);
};
const savedData = async () => JSON.parse(await app.vault.adapter.read(app.vault.configDir + "/plugins/" + ID + "/data.json"));
/** Notes visible in window w (tab shown), and the window numbers on its ribbon. */
const shownNotes = (m) => {
	const out = [];
	app.workspace.iterateAllLeaves((l) => {
		if (l.getContainer() === m.container && l.view.getViewType() === "markdown" && l.containerEl.isShown()) out.push(l.view.file?.path);
	});
	return out;
};
const badges = (m) => [...m.win.document.querySelectorAll(".mw-window-badge")].map((b) => (b.hasClass("is-active") ? "*" : "") + b.textContent);
/** Fire a drag sequence the way the browser does: dragstart on the badge, dragover + drop on a ribbon, dragend on the badge. */
const dragBadge = async (from, number, to, endAt) => {
	const badge = [...from.win.document.querySelectorAll(".mw-window-badge")].find((b) => b.textContent === String(number));
	const dt = new from.win.DataTransfer();
	badge.dispatchEvent(new from.win.DragEvent("dragstart", { dataTransfer: dt, bubbles: true }));
	if (to) {
		const ribbon = to.win.document.querySelector(".mw-ribbon");
		ribbon.dispatchEvent(new to.win.DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
		ribbon.dispatchEvent(new to.win.DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
	}
	const [x, y] = endAt ?? [0, 0];
	badge.dispatchEvent(new from.win.DragEvent("dragend", { dataTransfer: dt, bubbles: true, clientX: x, clientY: y, screenX: x, screenY: y }));
};
const byNumber = (n) => mw.manager.windows.all().find((m) => mw.groups.numberOf(m.win) === n);
const windowState = () => mw.manager.windows.all().map((m) => ({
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
	const exp = mw.manager.windows.explorerLeaves(m)[0];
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
	const ms = mw.manager.windows.all();
	const m3 = ms[ms.length - 1];
	const exp3 = mw.manager.windows.explorerLeaves(m3)[0];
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
	{ // DEBUG-TEMP
		const dv = followViews(window).outline?.view;
		const chain = [];
		for (let p = dv; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) chain.push(Object.getOwnPropertyNames(p).filter((n) => /bound|pin|file|open|follow|group/i.test(n)));
		const src = (f) => (typeof f === "function" ? String(f).slice(0, 700) : typeof f);
		results.push({ name: "DEBUG " + JSON.stringify({ chain, own: !!Object.getOwnPropertyDescriptor(dv, "isLeafBoundToFile"), onFileOpen: src(dv?.onFileOpen), onLoadFile: src(dv?.loadFile) }), ok: true });
	}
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
	const b = await until(() => mw.manager.windows.all().find((m) => m.win !== a.win));
	await wait(1500);
	mw.scope.set(a.win, folder("Alpha/Sub"));
	mw.scope.set(window, folder("Alpha"), true);
	mw.manager.setCollapsed(a, "right", true);
	mw.manager.setCollapsed(b, "right", false);
	app.workspace.trigger("multi-window:sidebar-toggle", { win: a.win, side: "right", collapsed: true });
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
	for (const m of mw.manager.windows.all()) await mw.manager.toggle(m, "right");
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
	const beta = mw.manager.windows.all().find((m) => mw.scope.get(m.win)?.folder.path === "Beta");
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


/** Window groups: combine, switch, separate. */
export async function windowGroups() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	await wait(1200);
	await mw.manager.getEditorLeaf(a).openFile(folder("Alpha/Alpha note.md"));
	mw.scope.set(a.win, folder("Alpha"));
	mw.manager.setCollapsed(a, "right", false, false); // new windows copy the main window's, which may be closed
	const b = await mw.manager.openWindow();
	await wait(1200);
	await mw.manager.getEditorLeaf(b).openFile(folder("Beta/Beta note.md"));
	mw.manager.setCollapsed(b, "right", true, false);
	await wait(500);
	check("windows are numbered 2 and 3", [mw.groups.numberOf(a.win), mw.groups.numberOf(b.win)], [2, 3]);

	// Open folders are per window, and leave the main window alone.
	const expA = () => mw.manager.windows.explorerLeaves(mw.manager.windows.of(a.win))[0].view;
	const open = (view, path) => view.fileItems[path] && !view.fileItems[path].collapsed;
	const mainBefore = open(mainExplorer().view, "Beta");
	expA().fileItems["Alpha"].setCollapsed(false);
	mw.manager.windows.explorerLeaves(b)[0].view.fileItems["Alpha"].setCollapsed(true);
	mw.manager.windows.explorerLeaves(b)[0].view.fileItems["Beta"].setCollapsed(!mainBefore);
	await wait(800);
	check("a folder opened in window 2 stays closed in window 3", [open(expA(), "Alpha"), open(mw.manager.windows.explorerLeaves(b)[0].view, "Alpha")], [true, false]);
	check("opening folders in pop-outs leaves the main window alone", open(mainExplorer().view, "Beta"), mainBefore);
	check("each window saves its own folders", [Array.isArray(app.loadLocalStorage("file-explorer-unfold-mw-2")), Array.isArray(app.loadLocalStorage("file-explorer-unfold-mw-3"))], [true, true]);
	check("each window has one badge", [badges(a), badges(b)], [["*2"], ["*3"]]);

	await mw.groups.combine(b.win, 3, a.win);
	await wait(800);
	check("combining closes the dragged window", b.win.closed, true);
	check("one window is left", mw.manager.windows.all().length, 1);
	check("combined window shows both numbers, 3 on screen", badges(a), ["2", "*3"]);
	check("it shows window 3's note", shownNotes(a), ["Beta/Beta note.md"]);
	check("with window 3's folder (none)", mw.scope.get(a.win) ?? null, null);
	check("and window 3's collapsed right sidebar", mw.manager.isCollapsed(mw.manager.windows.of(a.win), "right"), true);
	check("title says window 3", a.win.document.title.startsWith("Window 3 · "), true);

	const t0 = performance.now();
	await mw.groups.switchTo(a.win, 2);
	const switchMs = performance.now() - t0;
	const leaf2 = mw.manager.windows.currentEditorLeaf(mw.manager.windows.of(a.win));
	await wait(500);
	check("switching shows window 2's note", shownNotes(a), ["Alpha/Alpha note.md"]);
	check("and its folder", mw.scope.get(a.win)?.folder.path, "Alpha");
	check("and its open right sidebar", mw.manager.isCollapsed(mw.manager.windows.of(a.win), "right"), false);
	check("badges follow", badges(a), ["*2", "3"]);
	check("switching back to a window it already showed is instant (under 50 ms)", switchMs < 50, true);
	check("window 2's folders came back with it", open(expA(), "Alpha"), true);

	[...a.win.document.querySelectorAll(".mw-window-badge")].find((x) => x.textContent === "3").click();
	await wait(800);
	check("clicking a badge switches", [badges(a), shownNotes(a)], [["2", "*3"], ["Beta/Beta note.md"]]);
	await mw.groups.switchTo(a.win, 2);
	check("the hidden window was kept loaded: same tab comes back", mw.manager.windows.currentEditorLeaf(mw.manager.windows.of(a.win)) === leaf2, true);
	check("and the main window's folders are still untouched", open(mainExplorer().view, "Beta"), mainBefore);
	await mw.groups.switchTo(a.win, 3);
	await wait(300);

	await mw.groups.separate(a.win, 3);
	await wait(1500);
	const c = byNumber(3);
	check("separating opens window 3 again", !!c && c.win !== a.win, true);
	check("separated window shows its note", c ? shownNotes(c) : null, ["Beta/Beta note.md"]);
	check("and keeps its collapsed sidebar", c ? mw.manager.isCollapsed(c, "right") : null, true);
	check("group window shows window 2 again", [badges(a), shownNotes(a), mw.scope.get(a.win)?.folder.path], [["*2"], ["Alpha/Alpha note.md"], "Alpha"]);

	// Drag and drop between ribbons
	await dragBadge(c, 3, a);
	await wait(1500);
	check("dropping a badge on another ribbon combines", [c.win.closed, badges(a)], [true, ["2", "*3"]]);
	await dragBadge(a, 2, a);
	await wait(500);
	check("dropping on its own ribbon does nothing", [mw.manager.windows.all().length, badges(a)], [1, ["2", "*3"]]);
	await dragBadge(a, 2, null, [600, 400]);
	await wait(1500);
	const d = byNumber(2);
	check("dragging a badge away gives it its own window", !!d && d.win !== a.win && !d.win.closed, true);
	check("which shows its note and folder", d ? [shownNotes(d), mw.scope.get(d.win)?.folder.path] : null, [["Alpha/Alpha note.md"], "Alpha"]);
	check("the other window keeps the rest", badges(a), ["*3"]);

	// Commands
	await mw.groups.combine(d.win, 2, a.win);
	await wait(1000);
	setActive(a.win);
	const cmd = (id) => app.commands.findCommand(ID + ":" + id);
	check("next-window command offered in a combined window", !!cmd("show-next-combined-window").checkCallback(true), true);
	cmd("show-next-combined-window").checkCallback(false);
	await wait(1000);
	check("next-window command switches", badges(a), ["*3", "2"]);
	cmd("show-next-combined-window").checkCallback(false);
	await wait(1000);
	check("and wraps around", badges(a), ["3", "*2"]);
	setActive(window);
	check("not offered in the main window", !!cmd("show-next-combined-window").checkCallback(true), false);
}

/** Leaves a combined window (3 hidden, 2 on screen) for the restart. */
export async function groupsPersistSetup() {
	const m = mw.manager.windows.all()[0];
	check("set up: one window holding 2 and 3", m ? badges(m) : null, ["3", "*2"]);
	await wait(1500); // let it save
	const saved = (await savedData()).windows.find((w) => w.number === 2);
	check("saved with window 3 inside", saved?.hidden?.map((h) => h.number), [3]);
}

export async function groupsPersistVerify() {
	const m = await until(() => mw.manager.windows.all()[0]);
	await until(() => badges(m).length === 2);
	check("combined window came back with both numbers", badges(m), ["3", "*2"]);
	check("showing window 2", [shownNotes(m), mw.scope.get(m.win)?.folder.path], [["Alpha/Alpha note.md"], "Alpha"]);
	const exp = mw.manager.windows.explorerLeaves(m)[0]?.view;
	check("with the folders it had open", !!exp?.fileItems["Alpha/Sub"] || !exp?.fileItems["Alpha"]?.collapsed, true);
	await mw.groups.switchTo(m.win, 3);
	await wait(800);
	check("window 3 can still be shown", [badges(m), shownNotes(m)], [["*3", "2"], ["Beta/Beta note.md"]]);
	await closeWindows();
}

/** Closing a window forgets its open folders, so a new window with its number starts fresh. */
export async function foldsForgotten() {
	await closeWindows();
	await wait(3500);
	const mainOpen = !mainExplorer().view.fileItems["Beta"]?.collapsed;
	const a = await mw.manager.openWindow();
	await wait(1500);
	check("new window is number 2", mw.groups.numberOf(a.win), 2);
	const view = () => mw.manager.windows.explorerLeaves(mw.manager.windows.all()[0])[0].view;
	view().fileItems["Beta"].setCollapsed(mainOpen); // the opposite of the main window
	await wait(800);
	check("its folders are saved under its number", Array.isArray(app.loadLocalStorage("file-explorer-unfold-mw-2")), true);
	a.win.close();
	await wait(3500);
	check("closing it forgets them", app.loadLocalStorage("file-explorer-unfold-mw-2"), null);
	const b = await mw.manager.openWindow();
	await wait(1500);
	check("the next window gets number 2 again", mw.groups.numberOf(b.win), 2);
	check("and starts with the main window's folders, not the closed one's", !view().fileItems["Beta"]?.collapsed, mainOpen);
	await closeWindows();
}

/** Bugs fixed after 0.6.0. */
export async function bugFixes() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	await wait(1500);
	await mw.manager.getEditorLeaf(a).openFile(folder("Alpha/Alpha note.md"));
	const fresh = () => mw.manager.windows.of(a.win);
	const width = (col) => col.containerEl.offsetWidth;
	mw.manager.setCollapsed(fresh(), "right", false, false);
	await wait(300);

	// A sidebar reopens as wide as it was, every time.
	const rightBefore = width(fresh().right);
	const leftBefore = width(fresh().left);
	for (let i = 0; i < 3; i++) {
		mw.manager.setCollapsed(fresh(), "right", true);
		await wait(300);
		mw.manager.setCollapsed(fresh(), "right", false);
		await wait(300);
	}
	check("right sidebar reopens at the same width after 3 slides", Math.abs(width(fresh().right) - rightBefore) <= 2, true);
	check("and the left sidebar kept its width", Math.abs(width(fresh().left) - leftBefore) <= 2, true);

	// The divider hidden next to a collapsed column moves with the columns.
	mw.manager.setCollapsed(fresh(), "right", true, false);
	const split = app.workspace.createLeafBySplit(mw.manager.getEditorLeaf(fresh()), "vertical", false);
	await split.openFile(folder("Beta/Beta note.md"));
	await wait(800);
	const marked = () => [...fresh().container.containerEl.children].filter((el) => el.hasClass("mw-before-collapsed")).length;
	check("only the column just before the collapsed one hides its divider", marked(), 1);
	mw.manager.setCollapsed(fresh(), "right", false, false);
	await wait(500);
	check("expanding leaves no hidden divider behind", marked(), 0);
	split.detach();
	await wait(500);

	// A missing right sidebar is built at the window's edge, not next to the focused editor.
	for (const leaf of mw.manager.windows.leavesIn(fresh().right)) leaf.detach();
	await wait(800);
	check("right sidebar is gone", fresh()?.right ?? null, null);
	const second = app.workspace.createLeafBySplit(mw.manager.getEditorLeaf(fresh()), "vertical", false);
	await second.openFile(folder("Beta/Beta note.md"));
	app.workspace.setActiveLeaf(mw.manager.windows.leavesIn(fresh().container).find((l) => l.view.file?.path === "Alpha/Alpha note.md"), { focus: true });
	await wait(500);
	await mw.manager.toggle(fresh(), "right");
	await wait(1000);
	const cols = fresh().container.children;
	check("toggling builds it as the last column", fresh().right === cols[cols.length - 1], true);
	check("and only one", cols.length, 4);
	second.detach();
	await wait(500);

	// A hidden combined window keeps its folder through a rename.
	mw.scope.set(a.win, folder("Alpha"), true);
	const b = await mw.manager.openWindow();
	await wait(1500);
	await mw.groups.combine(a.win, 2, b.win);
	await wait(1500);
	await mw.groups.switchTo(b.win, 3);
	await wait(800);
	check("set up: window 2 hidden in window 3", badges(b), ["*3", "2"]);
	await app.fileManager.renameFile(folder("Alpha"), "Alpha renamed");
	await wait(800);
	await mw.groups.switchTo(b.win, 2);
	await wait(800);
	check("its folder followed the rename", [mw.scope.get(b.win)?.folder.path, !!mw.scope.get(b.win)?.locked], ["Alpha renamed", true]);
	check("and its note too", shownNotes(b), ["Alpha renamed/Alpha note.md"]);
	await app.fileManager.renameFile(folder("Alpha renamed"), "Alpha");
	await wait(800);

	// Closing the explorer of a combined window gives the hidden ones their own window.
	await mw.groups.switchTo(b.win, 3);
	await wait(800);
	for (const leaf of mw.manager.windows.explorerLeaves(mw.manager.windows.of(b.win))) leaf.detach();
	await until(() => byNumber(2), 8000);
	const c = byNumber(2);
	check("the hidden window gets its own window again", !!c && c.win !== b.win, true);
	check("with its note", c ? shownNotes(c) : null, ["Alpha/Alpha note.md"]);
	await closeWindows();
}

/** With Folder Focus Mode on, each window has its own focused folder. */
export async function folderFocus() {
	await closeWindows();
	const FOCUS = "obsidian-folder-focus-mode";
	await app.plugins.enablePlugin(FOCUS);
	const focus = await until(() => app.plugins.plugins[FOCUS]);
	await wait(500);
	/** Top-level items of an explorer that the focus plugin hid. */
	const hidden = (leaf) => Object.entries(leaf.view.fileItems).filter(([k, i]) => !k.includes("/") && i.el.classList.contains("hidden-tree-element")).map(([k]) => k).sort();
	const button = (leaf) => leaf.view.containerEl.querySelector(".focus-folder-button")?.getAttribute("aria-label") ?? null;

	const m = await mw.manager.openWindow();
	await wait(1500);
	const exp = () => mw.manager.windows.explorerLeaves(mw.manager.windows.of(m.win))[0];
	check("a new window's explorer gets the focus button", button(exp()), "Focus on this file folder");

	setActive(m.win);
	focus.hideTreeElements("Alpha");
	check("focusing in a window hides other folders there", hidden(exp()), ["Beta", "Root note.md"]);
	check("and leaves the main window alone", hidden(mainExplorer()), []);
	check("the window shows as focused", [focus.focusModeEnabled, focus.focusModePath], [true, "Alpha"]);
	check("its button says unfocus", button(exp()), "Unfocus folder");
	check("the main window's button does not", button(mainExplorer()), "Focus on this file folder");
	setActive(window);
	check("the main window is not focused", [focus.focusModeEnabled, focus.focusModePath], [false, null]);

	focus.hideTreeElements("Beta");
	check("the main window can focus another folder", hidden(mainExplorer()), ["Alpha", "Root note.md"]);
	check("and the window keeps its own", hidden(exp()), ["Beta", "Root note.md"]);

	setActive(m.win);
	focus.showAllTreeElements();
	check("unfocusing a window shows everything there", hidden(exp()), []);
	check("and the main window stays focused", hidden(mainExplorer()), ["Alpha", "Root note.md"]);

	// Opening a note outside the focus moves only that window's focus.
	setActive(window);
	app.workspace.trigger("file-open", folder("Alpha/Alpha note.md"));
	check("a note opened in the main window moves its focus", hidden(mainExplorer()), ["Beta", "Root note.md"]);
	check("and not the other window's", hidden(exp()), []);

	// A window opened while the main window is focused starts unfocused.
	const n = await mw.manager.openWindow();
	await wait(1500);
	const exp2 = mw.manager.windows.explorerLeaves(mw.manager.windows.of(n.win))[0];
	check("a second window starts unfocused", hidden(exp2), []);
	check("with one up-link handler per explorer", (() => {
		const before = focus.upClicks;
		exp2.view.containerEl.click();
		return focus.upClicks - before;
	})(), 1);

	setActive(window);
	focus.showAllTreeElements();
	await app.plugins.disablePlugin(FOCUS);
	app.workspace.trigger("layout-change");
	await wait(300);
	check("turning it off gives it plain fields back", typeof Object.getOwnPropertyDescriptor(focus, "focusModeEnabled")?.value, "boolean");
	await closeWindows();
}

/** Smart Connections (a stand-in with the same view classes): one panel per window, following its own note. */
export async function smartPlugins() {
	await closeWindows();
	const SC = "smart-connections";
	const TYPE = "smart-connections-view";
	await app.plugins.enablePlugin(SC);
	const sc = await until(() => app.plugins.plugins[SC]);
	app.workspace.trigger("layout-change");
	await wait(300);
	const panels = () => app.workspace.getLeavesOfType(TYPE);
	const inWin = (w) => panels().filter((l) => l.view.containerEl.win === w);

	// The main window: open a note, then the panel.
	setActive(window);
	const mainEditor = app.workspace.getLeaf(false);
	await mainEditor.openFile(folder("Alpha/Alpha note.md"));
	app.workspace.setActiveLeaf(mainEditor, { focus: true });
	await sc.open_connections_view();
	await wait(500);
	check("main window: panel in its right sidebar", inWin(window).map((l) => l.getRoot() === app.workspace.rightSplit), [true]);

	// A new window: the panel opens in ITS sidebar.
	const m = await mw.manager.openWindow();
	await wait(1500);
	for (const leaf of inWin(m.win)) leaf.detach();
	await wait(300);
	const editor = mw.manager.getEditorLeaf(mw.manager.windows.of(m.win));
	await editor.openFile(folder("Beta/Beta note.md"));
	app.workspace.setActiveLeaf(editor, { focus: true });
	setActive(m.win);
	await sc.open_connections_view();
	await wait(800);
	const fresh = () => mw.manager.windows.of(m.win);
	check("window: panel opens in this window", inWin(m.win).length, 1);
	check("in its sidebar", inWin(m.win).every((l) => mw.manager.windows.isInSidebar(l, fresh())), true);
	check("and the main window keeps its own", inWin(window).length, 1);
	await sc.open_connections_view();
	await wait(500);
	check("opening it again reuses it", inWin(m.win).length, 1);
	sc.ensure_connections_view_leaf_location();
	await wait(300);
	check("it is not closed for being outside the main sidebars", inWin(m.win).length, 1);

	// Each panel follows its own window's note.
	const mainPanel = inWin(window)[0].view;
	const winPanel = inWin(m.win)[0].view;
	await mainPanel.render_target({ key: "Alpha/Alpha note.md" }, { force: true });
	await editor.openFile(folder("Alpha/Sub/Sub note.md"));
	app.workspace.setActiveLeaf(editor, { focus: true });
	app.workspace.trigger("file-open", folder("Alpha/Sub/Sub note.md"));
	await wait(300);
	check("a note opened in the window shows in its panel", winPanel.current?.key, "Alpha/Sub/Sub note.md");
	check("and not in the main window's", mainPanel.current?.key, "Alpha/Alpha note.md");
	app.workspace.setActiveLeaf(mainEditor, { focus: true });
	setActive(window);
	await winPanel.render_view({});
	check("a panel redrawn with no note shows its own window's note", winPanel.current?.key, "Alpha/Sub/Sub note.md");

	// Results clicked in the window's panel open in that window.
	setActive(m.win);
	app.workspace.setActiveLeaf(inWin(m.win)[0], { focus: false });
	const recent = app.workspace.getMostRecentLeaf();
	check("most recent leaf, asked from the panel, is this window's editor", [recent?.view.containerEl.win === m.win, mw.manager.windows.isInSidebar(recent, fresh())], [true, false]);
	check("asked for the main window, still the main window", app.workspace.getMostRecentLeaf(app.workspace.rootSplit)?.view.containerEl.win === window, true);
	const split = app.workspace.splitActiveLeaf("vertical");
	check("splitting from the panel splits this window's editor", [split.getContainer().win === m.win, mw.manager.windows.isInSidebar(split, fresh())], [true, false]);
	split.detach();

	setActive(window);
	await app.plugins.disablePlugin(SC);
	app.workspace.trigger("layout-change");
	await wait(300);
	check("turning it off gives it its own methods back", Object.prototype.hasOwnProperty.call(sc, "ensure_connections_view_leaf_location"), false);
	await closeWindows();
}

/** The status bar and ribbon copies in our windows: still live, but not redrawn on every tiny change. */
export async function lighterMirrors() {
	await closeWindows();
	const m = await mw.manager.openWindow();
	await wait(1500);
	const copy = () => m.win.document.querySelector(".mw-status-bar");
	const item = mw.addStatusBarItem();
	item.setText("mirror test 0");
	await wait(500);
	check("a status bar item shows in the window", copy()?.textContent.includes("mirror test 0"), true);

	// 100 updates in a burst (the observer sees each one): the copy is redrawn once, not 100 times.
	let redraws = 0;
	const observer = new m.win.MutationObserver((records) => {
		if (records.some((r) => r.type === "childList")) redraws++;
	});
	observer.observe(copy(), { childList: true });
	for (let i = 1; i <= 100; i++) {
		item.setText("mirror test " + i);
		await Promise.resolve();
	}
	await wait(800);
	check("a burst of 100 updates redraws the copy once", redraws, 1);
	check("and it ends on the latest text", copy()?.textContent.includes("mirror test 100"), true);
	// Changes that leave the status bar looking the same do not redraw it.
	redraws = 0;
	for (let i = 0; i < 5; i++) {
		item.setAttribute("data-mirror-test", "same");
		item.setText("mirror test 100");
		await wait(300);
	}
	observer.disconnect();
	check("updates that change nothing do not redraw it", redraws <= 1, true);
	item.remove();
	await wait(500);
	check("a removed item goes from the window too", copy()?.textContent.includes("mirror test"), false);

	// Ribbon buttons added or removed in the main window follow in ours.
	const ribbonLabels = () => [...m.win.document.querySelectorAll(".mw-ribbon [aria-label]")].map((b) => b.getAttribute("aria-label"));
	const icon = mw.addRibbonIcon("dice", "Mirror test button", () => undefined);
	await wait(400);
	check("a new ribbon button shows in the window", ribbonLabels().includes("Mirror test button"), true);
	icon.remove();
	await closeWindows();
}

/** Go to window N and move a tab to window N, by command. */
export async function windowHotkeys() {
	await closeWindows();
	const run = (id) => app.commands.executeCommandById(ID + ":" + id);
	// Shown in the command palette (and runnable by hotkey) right now.
	const available = (id) => app.commands.findCommand(ID + ":" + id).checkCallback(true);
	const leafWin = (l) => l.view?.containerEl?.win ?? l.getContainer().win;
	const focusedWin = () => (app.workspace.activeLeaf ? leafWin(app.workspace.activeLeaf) : null);
	const notesIn = (win) => {
		const out = [];
		app.workspace.iterateAllLeaves((l) => {
			if (l.view.getViewType() === "markdown" && leafWin(l) === win && l.getRoot() !== app.workspace.leftSplit && l.getRoot() !== app.workspace.rightSplit) out.push(l.view.file?.path);
		});
		return out.sort();
	};
	const a = await mw.manager.openWindow();
	const b = await mw.manager.openWindow();
	await wait(1500);
	const na = mw.groups.numberOf(a.win);
	const nb = mw.groups.numberOf(b.win);
	// Earlier suites can leave a number taken; use a number no window has.
	let free = 2;
	while (mw.groups.windowWith(free)) free++;
	check("the new windows have numbers", na > 1 && nb > 1 && na !== nb, true);

	const main = mw.manager.windows.mainEditorLeaf();
	await main.openFile(app.vault.getAbstractFileByPath("Root note.md"));
	app.workspace.setActiveLeaf(main, { focus: true });
	await wait(300);
	check("go to window 3 works", run("go-to-window-" + nb), true);
	await wait(500);
	check("and focuses a tab in window 3", focusedWin() === b.win, true);
	run("go-to-window-1");
	await wait(500);
	check("go to window 1 focuses the main window", focusedWin() === window, true);
	check("there is no window 4 to go to", available("go-to-window-" + free), false);

	// The focused note moves from the main window to window 2.
	app.workspace.setActiveLeaf(main, { focus: true });
	await wait(300);
	check("moving a tab to window 2 works", run("move-tab-to-window-" + na), true);
	await wait(1000);
	check("the note is now in window 2", notesIn(a.win).includes("Root note.md"), true);
	check("and gone from the main window", notesIn(window).includes("Root note.md"), false);
	check("and window 2 has focus", focusedWin() === a.win, true);
	check("a tab can't move to the window it is in", available("move-tab-to-window-" + na), false);
	check("but can move back to the main window", available("move-tab-to-window-1"), true);

	// Window 3 combined into window 2: going to 3 shows it there.
	await mw.groups.combine(b.win, nb, a.win);
	await wait(1500);
	run("go-to-window-" + na);
	await wait(1000);
	check("window 2 is on screen", mw.groups.numberOf(a.win), na);
	check("going to combined window 3 works", run("go-to-window-" + nb), true);
	await wait(1500);
	check("and shows it in its window", mw.groups.numberOf(a.win), nb);
	await closeWindows();
}

/** A window's Search panel finds notes in that window's folder only. */
export async function scopedSearch() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	await wait(1500);
	const searchIn = (win) => app.workspace.getLeavesOfType("search").find((l) => l.view.containerEl.win === win);
	let leaf = searchIn(a.win);
	check("the window has its own Search panel", !!leaf, true);
	if (!leaf) return;
	const mainLeaf = searchIn(window);
	const found = (l) => [...l.view.dom.resultDomLookup.keys()].map((f) => f.path).sort();
	const barText = (l) => l.view.containerEl.querySelector(".mw-search-scope")?.textContent ?? null;
	const search = async (l, query) => {
		await l.setViewState({ type: "search", state: { query } });
		await wait(1000);
	};
	const all = ["Alpha/Alpha note.md", "Alpha/Sub/Sub note.md", "Beta/Beta note.md", "Root note.md"];

	mw.scope.set(a.win, folder("Alpha"));
	await search(leaf, "heading");
	if (mainLeaf) await search(mainLeaf, "heading");
	check("it finds notes in its folder only", found(leaf), ["Alpha/Alpha note.md", "Alpha/Sub/Sub note.md"]);
	check("and says so", barText(leaf), "In Alpha");
	check("the query is left as typed", leaf.view.getState().query, "heading");
	if (mainLeaf) check("the main window still searches the whole vault", found(mainLeaf), all);
	if (mainLeaf) check("and has no bar", barText(mainLeaf), null);

	// A new note outside the folder is not added; one inside is.
	await app.vault.create("Beta/New beta.md", "## heading\n");
	await app.vault.create("Alpha/New alpha.md", "## heading\n");
	await wait(1500);
	check("new notes show only if inside the folder", found(leaf), ["Alpha/Alpha note.md", "Alpha/New alpha.md", "Alpha/Sub/Sub note.md"]);
	await app.vault.delete(folder("Beta/New beta.md"));
	await app.vault.delete(folder("Alpha/New alpha.md"));
	await wait(800);

	// The bar's button widens this panel to the whole vault, and back.
	const button = () => leaf.view.containerEl.querySelector(".mw-search-scope .clickable-icon");
	button().click();
	await wait(1000);
	check("the button searches the whole vault", found(leaf), all);
	check("and the bar says so", barText(leaf), "Whole vault");
	button().click();
	await wait(1000);
	check("and back to the folder", found(leaf), ["Alpha/Alpha note.md", "Alpha/Sub/Sub note.md"]);

	// Another folder: results follow, and a widened panel goes back to the folder.
	button().click();
	await wait(500);
	mw.scope.set(a.win, folder("Beta"));
	await wait(1000);
	check("a new folder changes the results", found(leaf), ["Beta/Beta note.md"]);
	check("and the bar", barText(leaf), "In Beta");
	mw.scope.set(a.win, null);
	await wait(1000);
	check("the whole vault again when the window shows it", found(leaf), all);
	check("and no bar", barText(leaf), null);
	await closeWindows();
}

/** Save a window's layout by name and open it again, even twice. */
export async function savedLayouts() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	await wait(1500);
	mw.scope.set(a.win, folder("Alpha"), true);
	await mw.manager.getEditorLeaf(a).openFile(app.vault.getAbstractFileByPath("Alpha/Alpha note.md"));
	mw.manager.setCollapsed(a, "right", true, false);
	await wait(800);
	const saved = mw.groups.layoutOf(a.win);
	check("a window's layout can be saved", !!saved && saved.layout.length > 0, true);
	check("without leaf ids", JSON.stringify(saved.layout).includes('"id"'), false);
	await mw.saved.layouts.save({ name: "Study", ...saved });
	await wait(300);
	check("it is in data.json", (await savedData()).layouts?.map((l) => l.name), ["Study"]);
	await closeWindows();

	const layout = (await mw.saved.layouts.all()).find((l) => l.name === "Study");
	const w1 = await mw.groups.openLayout(layout);
	await wait(2000);
	const m1 = mw.manager.windows.of(w1);
	check("it opens in a new window of ours", !!m1, true);
	check("with its folder and lock", { path: mw.scope.get(w1)?.folder.path, locked: mw.scope.get(w1)?.locked }, { path: "Alpha", locked: true });
	check("its note", shownNotes(m1), ["Alpha/Alpha note.md"]);
	check("its collapsed sidebar", [mw.manager.isCollapsed(m1, "left"), mw.manager.isCollapsed(m1, "right")], [false, true]);
	check("and a number", mw.groups.numberOf(w1) > 1, true);

	const w2 = await mw.groups.openLayout(layout);
	await wait(2000);
	const m2 = mw.manager.windows.of(w2);
	check("it can be opened twice", !!m2 && w2 !== w1, true);
	check("as separate windows", mw.groups.numberOf(w2) !== mw.groups.numberOf(w1), true);
	const ids = [];
	app.workspace.iterateAllLeaves((l) => ids.push(l.id));
	check("with no tab ids shared", new Set(ids).size, ids.length);

	await mw.saved.layouts.delete("Study");
	await wait(300);
	check("a deleted layout is gone", (await savedData()).layouts, []);

	// Kept for the restart (see layoutsAfterRestart).
	await mw.saved.layouts.save({ name: "Keep", ...mw.groups.layoutOf(w1) });
	await closeWindows();
}

/** After a restart: the layout saved before it is still there, and window changes did not drop it. */
export async function layoutsAfterRestart() {
	await wait(2000);
	check("a saved layout survives a restart", (await mw.saved.layouts.all()).map((l) => l.name), ["Keep"]);
	const w = await mw.groups.openLayout((await mw.saved.layouts.all())[0]);
	await wait(2000);
	check("and opens", mw.scope.get(w)?.folder.path, "Alpha");
	await wait(1000);
	check("still saved after windows change", (await savedData()).layouts?.map((l) => l.name), ["Keep"]);
	await mw.saved.layouts.delete("Keep");
	await closeWindows();
}

/** New notes made in a window that shows a folder go into it, with the folder's template. */
export async function newNotesInFolder() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	await wait(1500);
	mw.scope.set(a.win, folder("Alpha"));
	setActive(a.win);
	check("a new note's folder is the window's folder", app.fileManager.getNewFileParent("").path, "Alpha");
	const made = await app.fileManager.createNewMarkdownFile(app.fileManager.getNewFileParent(""), "Made here");
	check("and the note is made there", made.path, "Alpha/Made here.md");
	setActive(window);
	check("the main window keeps Obsidian's choice", app.fileManager.getNewFileParent("").path, "/");

	// A template for the folder fills new notes there.
	await app.vault.createFolder("Templates").catch(() => undefined);
	await app.vault.create("Templates/Lecture.md", "# {{title}}\\nYear {{date:YYYY}}\\n");
	await mw.saved.templates.set("Alpha", "Templates/Lecture.md");
	setActive(a.win);
	const note = await app.fileManager.createNewMarkdownFile(app.fileManager.getNewFileParent(""), "Lecture 1");
	await wait(1200);
	check("a new note there starts from the folder's template", await app.vault.read(note), "# Lecture 1\\nYear " + new Date().getFullYear() + "\\n");
	check("the template setting is saved", (await savedData()).folderTemplates, { Alpha: "Templates/Lecture.md" });
	await app.fileManager.renameFile(app.vault.getAbstractFileByPath("Templates/Lecture.md"), "Templates/Class.md");
	await wait(800);
	check("and follows a renamed template", (await savedData()).folderTemplates, { Alpha: "Templates/Class.md" });

	// A note made with content already (another plugin, a paste) is left alone.
	setActive(a.win);
	const full = await app.fileManager.createNewMarkdownFile(app.fileManager.getNewFileParent(""), "Has text", "Mine\\n");
	await wait(1200);
	check("a note that already has text is left alone", await app.vault.read(full), "Mine\\n");

	await mw.saved.templates.set("Alpha", null);
	for (const p of ["Alpha/Made here.md", "Alpha/Lecture 1.md", "Alpha/Has text.md", "Templates/Class.md"]) {
		const f = app.vault.getAbstractFileByPath(p);
		if (f) await app.vault.delete(f);
	}
	const t = folder("Templates");
	if (t) await app.vault.delete(t, true);
	setActive(window);
	await closeWindows();
}

/** Each window has a color: a strip on top and its number badge. A folder can have its own color. */
export async function windowColors() {
	await closeWindows();
	await mw.saved.prefs.update((p) => { p.autoColors = true; p.folderColors = {}; });
	const a = await mw.manager.openWindow();
	await wait(1500);
	const n = mw.groups.numberOf(a.win);
	const root = a.win.document.documentElement;
	const color = () => (root.hasClass("mw-colored-window") ? root.style.getPropertyValue("--mw-window-color") : null);
	const badge = () => a.win.document.querySelector(".mw-window-badge.is-active")?.style.getPropertyValue("--mw-badge-color") ?? null;
	const auto = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"][(n - 2) % 8];
	check("a pop-out is colored by its number", color(), `var(--color-${auto})`);
	check("so is its badge", badge(), `var(--color-${auto})`);
	check("the strip is drawn", getComputedStyle(a.win.document.body, "::after").height, "3px");
	check("the main window has no color", document.documentElement.hasClass("mw-colored-window"), false);

	mw.scope.set(a.win, folder("Alpha"));
	setActive(a.win);
	check("choosing a folder's color needs a folder", !!app.commands.findCommand("multi-window:choose-window-color").checkCallback(true), true);
	await mw.saved.prefs.update((p) => { p.folderColors.Alpha = "blue"; });
	await wait(300);
	check("a folder's own color wins", [color(), badge()], ["var(--color-blue)", "var(--color-blue)"]);
	mw.scope.set(window, folder("Alpha"));
	await wait(300);
	check("the main window showing that folder gets it too", document.documentElement.style.getPropertyValue("--mw-window-color"), "var(--color-blue)");
	mw.scope.set(window, null);
	await wait(300);
	check("and loses it again", document.documentElement.hasClass("mw-colored-window"), false);

	await mw.saved.prefs.update((p) => { p.folderColors.Alpha = "none"; });
	await wait(300);
	check("a folder can have no color", color(), null);
	await mw.saved.prefs.update((p) => { delete p.folderColors.Alpha; p.autoColors = false; });
	await wait(300);
	check("automatic colors can be turned off", color(), null);
	check("the choice is saved", (await savedData()).prefs, { autoColors: false, folderColors: {}, windowZoom: {}, windowTheme: {}, focusMode: {}, homeNotes: {}, homeNotesOn: true, readingWindow: null, linkedScroll: [] });

	await mw.saved.prefs.update((p) => { p.autoColors = true; p.folderColors.Alpha = "green"; });
	await app.fileManager.renameFile(folder("Alpha"), "Alpha2");
	await wait(800);
	check("a folder's color follows a rename", (await savedData()).prefs.folderColors, { Alpha2: "green" });
	await app.fileManager.renameFile(folder("Alpha2"), "Alpha");
	await wait(800);
	await mw.saved.prefs.update((p) => { p.folderColors = {}; });
	setActive(window);
	await closeWindows();
}

/** The graph view in a window that shows one folder shows that folder's notes only. */
export async function scopedGraph() {
	await closeWindows();
	await app.vault.createFolder("Alpha/Sub folder").catch(() => undefined);
	const deep = await app.vault.create("Alpha/Sub folder/Deep note.md", "[[Beta note]]\n");
	const a = await mw.manager.openWindow();
	await wait(1500);
	const leaf = app.workspace.createLeafInParent(mw.manager.getEditorLeaf(a).parent, 0);
	await leaf.setViewState({ type: "graph", active: true });
	await until(() => leaf.view?.dataEngine);
	const nodes = async () => {
		await wait(1500);
		return Object.keys(leaf.view.renderer.nodes?.length ? Object.fromEntries(leaf.view.renderer.nodes.map((n) => [n.id, 1])) : {}).sort();
	};
	const all = await nodes();
	check("an unscoped window's graph shows the whole vault", all.includes("Beta/Beta note.md") && all.includes("Alpha/Alpha note.md"), true);
	const barOf = () => leaf.view.contentEl.querySelector(".mw-graph-scope");
	check("with no bar", barOf(), null);

	mw.scope.set(a.win, folder("Alpha"));
	const scoped = await nodes();
	check("scoped, it shows the folder's notes only, subfolders included", scoped, all.filter((p) => p.startsWith("Alpha/")));
	check("a folder with spaces in its name works too", scoped.includes("Alpha/Sub folder/Deep note.md"), true);
	mw.scope.set(a.win, folder("Alpha/Sub folder"));
	check("and as the window's folder", await nodes(), ["Alpha/Sub folder/Deep note.md"]);
	mw.scope.set(a.win, folder("Alpha"));
	await nodes();
	check("a bar says so", barOf()?.textContent, "In Alpha");

	// The graph's own filter still applies on top.
	leaf.view.dataEngine.filterOptions.search.setValue("Deep");
	leaf.view.dataEngine.updateSearch();
	check("its own filter still works on top", await nodes(), ["Alpha/Sub folder/Deep note.md"]);
	check("and the filter text is unchanged", leaf.view.dataEngine.filterOptions.search.getValue(), "Deep");
	leaf.view.dataEngine.filterOptions.search.setValue("");
	leaf.view.dataEngine.updateSearch();

	barOf().querySelector(".clickable-icon").click();
	const wide = await nodes();
	check("the bar's button shows the whole vault", wide.includes("Beta/Beta note.md"), true);
	check("and the bar says so", barOf()?.textContent, "Whole vault");
	barOf().querySelector(".clickable-icon").click();
	check("and back", (await nodes()).includes("Beta/Beta note.md"), false);

	mw.scope.set(a.win, null);
	check("the whole vault again when the window shows the whole vault", (await nodes()).includes("Beta/Beta note.md"), true);
	check("and the bar is gone", barOf(), null);
	const main = app.workspace.getLeavesOfType("graph").filter((l) => l.view.containerEl.win === window);
	check("graphs in other windows are not affected", main.length, 0);

	leaf.detach();
	await app.vault.delete(deep);
	await app.vault.delete(folder("Alpha/Sub folder"), true);
	await closeWindows();
}

/** The Tags and Bookmarks panels in a window that shows one folder cover that folder only. */
export async function scopedPanels() {
	await closeWindows();
	const plugins = app.internalPlugins;
	for (const id of ["tag-pane", "bookmarks"]) if (!plugins.getEnabledPluginById(id)) await plugins.plugins[id].enable(true);
	const a1 = await app.vault.create("Alpha/Tagged.md", "#physics #shared\n#physics\n");
	const b1 = await app.vault.create("Beta/Tagged.md", "#chemistry #shared\n");
	await wait(1500);
	const bookmarks = plugins.getEnabledPluginById("bookmarks");
	const before = JSON.stringify(bookmarks.items);
	bookmarks.addItem({ type: "file", path: "Alpha/Tagged.md" });
	bookmarks.addItem({ type: "file", path: "Beta/Tagged.md" });
	bookmarks.addItem({ type: "search", query: "anything" });
	bookmarks.addItem({ type: "group", title: "Beta only", items: [{ type: "folder", path: "Beta" }] });

	const a = await mw.manager.openWindow();
	await wait(1500);
	const parent = mw.manager.getEditorLeaf(a).parent;
	const tagLeaf = app.workspace.createLeafInParent(parent, 0);
	await tagLeaf.setViewState({ type: "tag" });
	const bmLeaf = app.workspace.createLeafInParent(parent, 0);
	await bmLeaf.setViewState({ type: "bookmarks" });
	await wait(1000);
	const tagNames = () => (tagLeaf.view.updateTags(), Object.keys(tagLeaf.view.tagDoms).filter((t) => ["physics", "shared", "chemistry"].includes(t.replace(/^#/, "").toLowerCase())).map((t) => t.replace(/^#/, "").toLowerCase()).sort());
	const shownBookmarks = () =>
		bmLeaf.view.root.vChildren.children.filter((c) => !c.el.hasClass("is-filtered-out")).map((c) => c.item.path ?? c.item.query ?? c.item.title);
	const bars = () => [tagLeaf, bmLeaf].map((l) => l.view.containerEl.querySelector(".mw-scope-bar")?.textContent ?? null);

	check("unscoped, Tags lists the whole vault", tagNames(), ["chemistry", "physics", "shared"]);
	check("and Bookmarks shows all", shownBookmarks().filter((p) => p !== undefined).slice(-4), ["Alpha/Tagged.md", "Beta/Tagged.md", "anything", "Beta only"]);
	check("with no bars", bars(), [null, null]);

	mw.scope.set(a.win, folder("Alpha"));
	await wait(500);
	check("scoped, Tags lists the folder's tags only", tagNames(), ["physics", "shared"]);
	const tagDom = Object.entries(tagLeaf.view.tagDoms).find(([t]) => t.replace(/^#/, "").toLowerCase() === "physics")?.[1];
	check("counted in that folder", tagDom?.el?.textContent?.match(/\d+/)?.[0] ?? tagDom?.innerEl?.parentElement?.textContent?.match(/\d+/)?.[0], "2");
	const shown = shownBookmarks();
	check("Bookmarks shows that folder's bookmarks and searches", [shown.includes("Alpha/Tagged.md"), shown.includes("anything")], [true, true]);
	check("but not other folders' bookmarks or a group with none", [shown.includes("Beta/Tagged.md"), shown.includes("Beta only")], [false, false]);
	check("both panels say so", bars(), ["In Alpha", "In Alpha"]);

	tagLeaf.view.containerEl.querySelector(".mw-scope-bar .clickable-icon").click();
	bmLeaf.view.containerEl.querySelector(".mw-scope-bar .clickable-icon").click();
	await wait(300);
	check("their buttons show the whole vault", [tagNames().includes("chemistry"), shownBookmarks().includes("Beta/Tagged.md")], [true, true]);

	mw.scope.set(a.win, null);
	await wait(300);
	check("the whole vault again with no folder", [tagNames(), bars()], [["chemistry", "physics", "shared"], [null, null]]);
	check("Obsidian's own tag counts are untouched", Object.keys(app.metadataCache.getTags()).some((t) => t.toLowerCase() === "#chemistry"), true);

	tagLeaf.detach();
	bmLeaf.detach();
	bookmarks.items = JSON.parse(before);
	bookmarks.onItemsChanged?.(true);
	await bookmarks.saveData?.();
	await app.vault.delete(a1);
	await app.vault.delete(b1);
	await closeWindows();
}

/** The quick switcher opened in a window that shows one folder suggests that folder's notes only. */
export async function scopedSwitcher() {
	await closeWindows();
	if (!app.internalPlugins.getEnabledPluginById("switcher")) await app.internalPlugins.plugins.switcher.enable(true);
	const a = await mw.manager.openWindow();
	await wait(1500);
	const open = async (win) => {
		setActive(win);
		app.commands.executeCommandById("switcher:open");
		await wait(500);
		return win.document.querySelector(".modal-container .prompt");
	};
	const type = async (prompt, text) => {
		const input = prompt.querySelector("input");
		input.value = text;
		input.dispatchEvent(new Event("input"));
		await wait(400);
		return [...prompt.querySelectorAll(".suggestion-item")].map((e) => e.textContent);
	};
	const close = async (prompt) => {
		prompt.closest(".modal-container").querySelector(".modal-bg")?.click();
		prompt.ownerDocument.defaultView.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		await wait(300);
	};
	const notes = (items) => ["Alpha note", "Beta note"].filter((n) => items.some((t) => t.includes(n)));

	let p = await open(a.win);
	check("unscoped, it suggests the whole vault", notes(await type(p, "note")), ["Alpha note", "Beta note"]);
	check("with no bar", p.querySelector(".mw-switcher-scope"), null);
	await close(p);

	mw.scope.set(a.win, folder("Alpha"));
	p = await open(a.win);
	check("scoped, it suggests the folder's notes only", notes(await type(p, "note")), ["Alpha note"]);
	check("a bar says so", p.querySelector(".mw-switcher-scope")?.textContent, "In Alpha");
	p.querySelector(".mw-switcher-scope .clickable-icon").click();
	await wait(400);
	check("its button suggests the whole vault", notes(await type(p, "note")), ["Alpha note", "Beta note"]);
	check("and the bar says so", p.querySelector(".mw-switcher-scope")?.textContent, "Whole vault");
	p.querySelector("input").dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", ctrlKey: !isMac, metaKey: isMac, shiftKey: true, bubbles: true }));
	await wait(400);
	check("Ctrl+Shift+A (Cmd on macOS) goes back to the folder", notes(await type(p, "note")), ["Alpha note"]);
	await close(p);

	p = await open(window);
	check("the main window's quick switcher is not affected", notes(await type(p, "note")), ["Alpha note", "Beta note"]);
	await close(p);
	check("its own quick switcher is a fresh one, back to the folder", notes(await type((p = await open(a.win)), "note")), ["Alpha note"]);
	await close(p);
	setActive(window);
	await closeWindows();
}

/** Each window can be zoomed on its own, kept per window number. */
export async function windowZoom() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	await wait(1500);
	const n = mw.groups.numberOf(a.win);
	const leaf = mw.manager.getEditorLeaf(a);
	await leaf.openFile(app.vault.getAbstractFileByPath("Alpha/Alpha note.md"));
	await wait(500);
	const zoomOf = (win) => win.document.body.style.zoom || "1";
	const run = (id) => app.commands.executeCommandById("multi-window:" + id);

	setActive(a.win);
	run("zoom-in-window");
	await wait(300);
	check("Zoom in zooms this window", zoomOf(a.win), "1.1");
	check("and not the main window", zoomOf(window), "1");
	run("zoom-in-window");
	run("zoom-in-window");
	await wait(300);
	check("in steps", zoomOf(a.win), "1.5");
	check("saved for its window number", (await savedData()).prefs.windowZoom, { [n]: 1.5 });

	// Clicks still land where they should in a zoomed window.
	const cm = leaf.view.editor.cm;
	const pos = 5;
	const at = cm.coordsAtPos(pos);
	results.push({ name: "DEBUG " + JSON.stringify({ inner: [a.win.innerWidth, a.win.innerHeight], screen: [a.win.screen.width, a.win.screen.height], at, cm: cm.dom.getBoundingClientRect(), content: cm.contentDOM.getBoundingClientRect(), dpr: a.win.devicePixelRatio, len: cm.state.doc.length }), ok: true }); // DEBUG-TEMP
	check("the editor still finds the text you click on", cm.posAtCoords({ x: at.left + 1, y: (at.top + at.bottom) / 2 }), pos);

	setActive(window);
	run("zoom-out-window");
	await wait(300);
	check("the main window has its own zoom", [zoomOf(window), zoomOf(a.win)], ["0.9", "1.5"]);
	run("reset-window-zoom");
	await wait(300);
	check("and resets to 100%", [zoomOf(window), (await savedData()).prefs.windowZoom], ["1", { [n]: 1.5 }]);

	// A window opened later with the same number gets its zoom back.
	await closeWindows();
	const b = await mw.manager.openWindow();
	await wait(1500);
	check("a window with that number comes back zoomed", [mw.groups.numberOf(b.win), zoomOf(b.win)], [n, "1.5"]);
	setActive(b.win);
	run("reset-window-zoom");
	await wait(300);
	check("reset in it too", [zoomOf(b.win), (await savedData()).prefs.windowZoom], ["1", {}]);
	setActive(window);
	await closeWindows();
}

/** Arrange windows side by side or in a grid on the screen of the window you're in. */
export async function arrangeWindows() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	const b = await mw.manager.openWindow();
	await wait(1500);
	const bounds = (w) => w.electronWindow.getBounds();
	const area = window.electron.remote.screen.getDisplayMatching(window.electronWindow.getBounds()).workArea;
	const run = (id) => app.commands.executeCommandById("multi-window:" + id);
	setActive(window);
	run("arrange-windows-side-by-side");
	await wait(800);
	const [m, x, y] = [bounds(window), bounds(a.win), bounds(b.win)];
	const third = Math.round(area.width / 3);
	check("side by side: three columns across the screen", [m.x, x.x, y.x].map((v) => v - area.x), [0, third, Math.round((area.width * 2) / 3)]);
	check("each the screen's height", [m.height, x.height, y.height].every((h) => Math.abs(h - area.height) <= 2), true);
	check("main window first, then by number", m.x < x.x && x.x < y.x, mw.groups.numberOf(a.win) < mw.groups.numberOf(b.win));
	run("arrange-windows-grid");
	await wait(800);
	const [gm, gx, gy] = [bounds(window), bounds(a.win), bounds(b.win)];
	check("grid: two on top, one below across", [gm.y === gx.y, gy.y > gm.y, Math.abs(gy.width - area.width) <= 2], [true, true, true]);
	await closeWindows();
	check("with only the main window, there is nothing to arrange", !!app.commands.findCommand("multi-window:arrange-windows-grid").checkCallback(true), false);
}

/** A reading window: links clicked in other windows open there. */
export async function readingWindow() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	await wait(1500);
	const n = mw.groups.numberOf(a.win);
	const readingLeaf = mw.manager.getEditorLeaf(a);
	const mainLeaf = mw.manager.windows.mainEditorLeaf();
	await mainLeaf.openFile(app.vault.getAbstractFileByPath("Root note.md"));
	const run = (id) => app.commands.executeCommandById("multi-window:" + id);
	const available = (id) => !!app.commands.findCommand("multi-window:" + id).checkCallback(true);
	const path = (leaf) => leaf.view?.file?.path ?? null;

	setActive(a.win);
	check("no reading window at first", available("clear-reading-window"), false);
	run("set-reading-window");
	await wait(300);
	check("a window can be made the reading window", (await savedData()).prefs.readingWindow, n);
	check("and is marked", a.win.document.documentElement.hasClass("mw-reading-window"), true);
	check("it can't be made it twice", available("set-reading-window"), false);

	const clickIn = (win, leaf) => {
		setActive(win);
		app.workspace.setActiveLeaf(leaf, { focus: false });
	};
	clickIn(window, mainLeaf);
	await app.workspace.openLinkText("Beta note#Beta heading", "Root note.md", false);
	await wait(800);
	check("a link clicked in another window opens there", path(readingLeaf), "Beta/Beta note.md");
	check("and the note you were in stays put", path(mainLeaf), "Root note.md");
	clickIn(window, mainLeaf);
	await app.workspace.openLinkText("Alpha note", "Root note.md", "tab");
	await wait(500);
	check("a link opened in a new tab opens where you are", app.workspace.getLeavesOfType("markdown").some((l) => l.view.containerEl.win === window && path(l) === "Alpha/Alpha note.md"), true);
	check("and not in the reading window", path(readingLeaf), "Beta/Beta note.md");

	clickIn(a.win, readingLeaf);
	await app.workspace.openLinkText("Alpha note", "Beta/Beta note.md", false);
	await wait(500);
	check("links in the reading window itself open as usual", path(readingLeaf), "Alpha/Alpha note.md");

	run("clear-reading-window");
	await wait(300);
	clickIn(window, mainLeaf);
	await app.workspace.openLinkText("Beta note", "Root note.md", false);
	await wait(500);
	check("turned off, links open where they're clicked", [path(mainLeaf), path(readingLeaf)], ["Beta/Beta note.md", "Alpha/Alpha note.md"]);
	check("and the mark is gone", [a.win.document.documentElement.hasClass("mw-reading-window"), (await savedData()).prefs.readingWindow], [false, null]);
	for (const l of app.workspace.getLeavesOfType("markdown")) if (l !== mainLeaf && l.view.containerEl.win === window) l.detach();
	await closeWindows();
}

/** Linked scrolling: scrolling a linked window's note scrolls the other linked windows' notes to the same place. */
export async function linkedScroll() {
	await closeWindows();
	const long = Array.from({ length: 400 }, (_, i) => `Line ${i}`).join("\n");
	const f1 = await app.vault.create("Long one.md", long);
	const f2 = await app.vault.create("Long two.md", long + "\n" + long);
	const a = await mw.manager.openWindow();
	await wait(1500);
	const mainLeaf = mw.manager.windows.mainEditorLeaf();
	await mainLeaf.openFile(f1);
	await mw.manager.getEditorLeaf(a).openFile(f2);
	await wait(800);
	const scroller = (leaf) => [...leaf.view.containerEl.querySelectorAll(".cm-scroller")].find((e) => e.offsetParent !== null);
	const s1 = scroller(mainLeaf);
	const s2 = scroller(mw.manager.getEditorLeaf(a));
	const share = (s) => Math.round((s.scrollTop / (s.scrollHeight - s.clientHeight)) * 100);
	const run = (id) => app.commands.executeCommandById("multi-window:" + id);
	const scrollTo = async (s, pct) => {
		s.scrollTop = (s.scrollHeight - s.clientHeight) * pct;
		await wait(400);
	};

	await scrollTo(s1, 0.5);
	check("unlinked, windows scroll on their own", share(s2), 0);
	setActive(window);
	run("toggle-linked-scroll");
	setActive(a.win);
	run("toggle-linked-scroll");
	await wait(300);
	check("both windows can be linked", (await savedData()).prefs.linkedScroll.sort(), [1, mw.groups.numberOf(a.win)].sort());
	// Somewhere new: scrolling to where it already is fires no scroll event.
	await scrollTo(s1, 0.6);
	check("scrolling one scrolls the other to the same place", Math.abs(share(s2) - 60) <= 2, true);
	await scrollTo(s2, 0.25);
	check("and the other way round", Math.abs(share(s1) - 25) <= 2, true);

	run("toggle-linked-scroll");
	await wait(300);
	await scrollTo(s1, 0.9);
	check("unlinked again, it stays put", Math.abs(share(s2) - 25) <= 2, true);
	setActive(window);
	run("toggle-linked-scroll");
	await wait(300);
	check("nothing linked", (await savedData()).prefs.linkedScroll, []);
	await closeWindows();
	for (const l of app.workspace.getLeavesOfType("markdown")) if (l.view.file === f1) await l.setViewState({ type: "empty" });
	await app.vault.delete(f1);
	await app.vault.delete(f2);
}

/** Sessions: every window saved under a name and opened again in one go. */
export async function sessions() {
	await closeWindows();
	await mw.saved.prefs.update((p) => {
		p.windowZoom = {};
		p.readingWindow = null;
		p.linkedScroll = [];
	});
	const a = await mw.manager.openWindow();
	const b = await mw.manager.openWindow();
	const c = await mw.manager.openWindow();
	await wait(1500);
	const [na, nb, nc] = [a, b, c].map((m) => mw.groups.numberOf(m.win));
	mw.scope.set(a.win, folder("Alpha"), true);
	await mw.manager.getEditorLeaf(a).openFile(app.vault.getAbstractFileByPath("Alpha/Alpha note.md"));
	mw.scope.set(b.win, folder("Beta"), false);
	await mw.manager.getEditorLeaf(b).openFile(app.vault.getAbstractFileByPath("Beta/Beta note.md"));
	mw.scope.set(window, folder("Alpha"), false);
	await mw.groups.combine(c.win, nc, b.win);
	await wait(1000);
	const area = window.electron.remote.screen.getDisplayMatching(window.electronWindow.getBounds()).workArea;
	const placed = { x: area.x + 40, y: area.y + 60, width: 700, height: 500 };
	a.win.electronWindow.setBounds(placed);
	await mw.saved.prefs.update((p) => {
		p.windowZoom = { [na]: 1.25 };
		p.readingWindow = nb;
		p.linkedScroll = [1, na];
	});
	await wait(300);
	const shown = mw.groups.membersOf(b.win).find((m) => m.shown).number;

	app.commands.executeCommandById("multi-window:save-session");
	await wait(300);
	check("Save all windows as a session asks for a name", !!document.querySelector(".modal-container .modal input"), true);
	document.querySelector(".modal-container .modal-close-button")?.click();
	await mw.saved.sessions.save(mw.sessions.capture("Study"));
	await wait(300);
	const saved = (await savedData()).sessions?.[0];
	check("it is in data.json", saved?.name, "Study");
	check("with each window and the windows combined in one", saved?.windows.map((w) => w.members.map((m) => m.number)), [[na], [nb, nc]]);
	check("which one is on screen", saved?.windows[1].shown, shown);
	check("the main window's folder", saved?.main.scope, { path: "Alpha", locked: false });
	check("and zoom, reading window and linked scrolling", [saved?.zoom, saved?.readingWindow, saved?.linkedScroll], [{ [na]: 1.25 }, nb, [1, na]]);

	await closeWindows();
	mw.scope.set(window, null);
	await mw.saved.prefs.update((p) => {
		p.windowZoom = {};
		p.readingWindow = null;
		p.linkedScroll = [];
	});
	const session = (await mw.saved.sessions.all())[0];
	check("opening it reports no failures", await mw.sessions.open(session, false), 0);
	await wait(1500);
	const a2 = byNumber(na);
	const b2 = byNumber(shown);
	check("its windows come back with their numbers", [!!a2, !!b2, mw.manager.windows.all().length], [true, true, 2]);
	check("with their folders and locks", { path: mw.scope.get(a2.win)?.folder.path, locked: mw.scope.get(a2.win)?.locked }, { path: "Alpha", locked: true });
	check("windows combined in one keep their own folders", mw.groups.membersOf(b2.win).map((m) => [m.number, m.folder]), [
		[nb, "Beta"],
		[nc, null],
	]);
	check("and notes", shownNotes(a2), ["Alpha/Alpha note.md"]);
	check("still combined, the same one on screen", badges(b2), [nb, nc].map((n) => (n === shown ? "*" : "") + n));
	const got = a2.win.electronWindow.getBounds();
	check("in the same place on screen", ["x", "y", "width", "height"].every((k) => Math.abs(got[k] - placed[k]) <= 2), true);
	check("zoomed as before", a2.win.document.body.style.zoom, "1.25");
	const prefs = (await savedData()).prefs;
	check("reading window and linked scrolling back, the main window left as it is", [prefs.readingWindow, prefs.linkedScroll], [nb, [na]]);
	check("kept, the main window's folder is left alone", mw.scope.get(window), null);

	await mw.sessions.open(session, false);
	await wait(1500);
	const numbers = mw.manager.windows.all().map((m) => mw.groups.numberOf(m.win));
	check("opened again, it adds windows with new numbers", [numbers.length, new Set(numbers).size], [4, 4]);
	const copy = mw.manager.windows.all().find((m) => mw.scope.get(m.win)?.locked && m !== a2);
	check("its zoom moves to the new number", copy?.win.document.body.style.zoom, "1.25");

	await mw.sessions.open(session, true);
	await wait(1500);
	check("Replace closes the open windows first", mw.manager.windows.all().map((m) => mw.groups.numberOf(m.win)).sort(), [na, shown].sort());
	check("and gives the main window its folder", mw.scope.get(window)?.folder.path, "Alpha");

	await mw.saved.sessions.delete("Study");
	await wait(300);
	check("a deleted session is gone", (await savedData()).sessions, []);
	mw.scope.set(window, null);
	await mw.saved.prefs.update((p) => {
		p.windowZoom = {};
		p.readingWindow = null;
		p.linkedScroll = [];
	});
	await closeWindows();
}

/** Light or dark per window. */
export async function windowTheme() {
	await closeWindows();
	await mw.saved.prefs.update((p) => {
		p.windowTheme = {};
	});
	const a = await mw.manager.openWindow();
	await wait(1500);
	const n = mw.groups.numberOf(a.win);
	const themeOf = (w) => (w.document.body.hasClass("theme-dark") ? "dark" : "light") + (w.document.body.hasClass("theme-dark") && w.document.body.hasClass("theme-light") ? "+both" : "");
	const background = (w) => w.getComputedStyle(w.document.body).getPropertyValue("--background-primary").trim();
	const run = (id) => app.commands.executeCommandById("multi-window:" + id);
	const own = themeOf(window);
	const other = own === "dark" ? "light" : "dark";
	check("a new window has Obsidian's theme", themeOf(a.win), own);

	setActive(a.win);
	run(other + "-theme-in-window");
	await wait(300);
	check("Use the " + other + " theme in this window changes it", themeOf(a.win), other);
	check("and not the main window", themeOf(window), own);
	check("its colors follow", background(a.win) !== background(window), true);
	check("saved for its window number", (await savedData()).prefs.windowTheme, { [n]: other });
	check("the command for its current theme is not offered", !!app.commands.findCommand("multi-window:" + other + "-theme-in-window").checkCallback(true), false);

	// Obsidian copies the main window's classes into pop-outs when styles change.
	a.win.document.body.className = document.body.className;
	app.workspace.trigger("css-change");
	await wait(300);
	check("it stays when Obsidian copies the main window's classes over", themeOf(a.win), other);

	// The main window can have its own too; windows without a choice keep Obsidian's.
	const b = await mw.manager.openWindow();
	await wait(1500);
	setActive(window);
	run(other + "-theme-in-window");
	await wait(500);
	check("the main window can change", themeOf(window), other);
	check("a window without a choice keeps Obsidian's theme", themeOf(b.win), own);
	run("obsidian-theme-in-window");
	await wait(500);
	check("Use Obsidian's theme gives it back", [themeOf(window), themeOf(b.win)], [own, own]);

	setActive(a.win);
	run("obsidian-theme-in-window");
	await wait(300);
	check("in a pop-out too", [themeOf(a.win), (await savedData()).prefs.windowTheme], [own, {}]);

	// A window opened later with the same number gets its theme back.
	setActive(a.win);
	run(other + "-theme-in-window");
	await closeWindows();
	const c = await mw.manager.openWindow();
	await wait(1500);
	check("a window with that number comes back with its theme", [mw.groups.numberOf(c.win), themeOf(c.win)], [n, other]);
	setActive(c.win);
	run("obsidian-theme-in-window");
	await wait(300);
	setActive(window);
	await closeWindows();
}

/** Focus mode per window: just the note. */
export async function focusMode() {
	await closeWindows();
	await mw.saved.prefs.update((p) => {
		p.focusMode = {};
	});
	const a = await mw.manager.openWindow();
	await wait(1500);
	const n = mw.groups.numberOf(a.win);
	await mw.manager.getEditorLeaf(a).openFile(app.vault.getAbstractFileByPath("Alpha/Alpha note.md"));
	if (mw.manager.isCollapsed(a, "left")) mw.manager.setCollapsed(a, "left", false, false);
	if (!mw.manager.isCollapsed(a, "right")) mw.manager.setCollapsed(a, "right", true, false);
	await wait(500);
	const shown = (w, sel) => [...w.document.querySelectorAll(sel)].some((e) => e.offsetParent !== null || w.getComputedStyle(e).display !== "none" && e.getClientRects().length > 0);
	const parts = (w) => ({
		ribbon: shown(w, ".workspace-ribbon"),
		tabs: shown(w, ".mod-root .workspace-tab-header-container-inner"),
		status: shown(w, ".status-bar"),
	});
	const sides = (m) => [mw.manager.isCollapsed(m, "left"), mw.manager.isCollapsed(m, "right")];
	const run = (id) => app.commands.executeCommandById("multi-window:" + id);
	check("a window shows its ribbon, tabs and status bar", parts(a.win), { ribbon: true, tabs: true, status: true });

	setActive(a.win);
	run("toggle-focus-mode");
	await wait(800);
	check("focus mode hides them", parts(a.win), { ribbon: false, tabs: false, status: false });
	check("and collapses its sidebars", sides(a), [true, true]);
	check("the note is still there", shownNotes(a), ["Alpha/Alpha note.md"]);
	check("the main window is not changed", parts(window).ribbon, true);
	check("saved with the sidebars that were open", (await savedData()).prefs.focusMode, { [n]: { left: true, right: false } });

	run("toggle-focus-mode");
	await wait(800);
	check("turned off, they come back", parts(a.win), { ribbon: true, tabs: true, status: true });
	check("with only the sidebar that was open", sides(a), [false, true]);
	check("and nothing saved", (await savedData()).prefs.focusMode, {});

	// The main window.
	const left = app.workspace.leftSplit;
	if (left.collapsed) left.expand();
	await wait(300);
	setActive(window);
	run("toggle-focus-mode");
	await wait(800);
	check("in the main window too", [parts(window).ribbon, left.collapsed], [false, true]);
	check("pop-outs are not changed", parts(a.win).ribbon, true);
	// Obsidian copies the main window's body classes into pop-outs: the main window's marks must not reach them.
	await mw.saved.prefs.update((p) => {
		p.readingWindow = 1;
		p.linkedScroll = [1];
	});
	await wait(300);
	check("nor marked as the reading window or linked when the main window is", ["mw-reading-window", "mw-scroll-linked"].map((c) => a.win.document.documentElement.hasClass(c) || a.win.document.body.hasClass(c)), [false, false]);
	await mw.saved.prefs.update((p) => {
		p.readingWindow = null;
		p.linkedScroll = [];
	});
	run("toggle-focus-mode");
	await wait(800);
	check("and back", [parts(window).ribbon, left.collapsed], [true, false]);

	// Kept by number: a window opened later with that number is in focus mode.
	setActive(a.win);
	run("toggle-focus-mode");
	await wait(500);
	await closeWindows();
	const b = await mw.manager.openWindow();
	await wait(1500);
	check("a window with that number comes back in focus mode", [mw.groups.numberOf(b.win), parts(b.win).ribbon], [n, false]);
	setActive(b.win);
	run("toggle-focus-mode");
	await wait(500);
	check("and leaves it", parts(b.win).ribbon, true);
	setActive(window);
	await closeWindows();
}

/** Backlinks per window: mentions from the window's folder only. */
export async function scopedBacklinks() {
	await closeWindows();
	const fa = await app.vault.create("Alpha/Links root.md", "See [[Root note]].\n");
	const fb = await app.vault.create("Beta/Links root.md", "See [[Root note]].\n");
	const fc = await app.vault.create("Alpha/Mentions root.md", "Plain text about Root note here.\n");
	await wait(1500);
	const a = await mw.manager.openWindow();
	await wait(1500);
	if (mw.manager.isCollapsed(a, "right")) mw.manager.setCollapsed(a, "right", false, false);
	mw.scope.set(a.win, folder("Alpha"), false);
	await mw.manager.getEditorLeaf(a).openFile(app.vault.getAbstractFileByPath("Root note.md"));
	const rootLeaf = mw.manager.windows.mainEditorLeaf();
	await rootLeaf.openFile(app.vault.getAbstractFileByPath("Root note.md"));
	app.workspace.setActiveLeaf(rootLeaf, { focus: false });
	setActive(window);
	const panel = (w) => app.workspace.getLeavesOfType("backlink").find((l) => l.view.containerEl.win === w)?.view;
	await until(() => panel(a.win)?.backlink?.file?.path === "Root note.md");
	const view = panel(a.win);
	for (const p of [view, panel(window)]) if (p?.backlink?.unlinkedCollapsed) p.backlink.unlinkedHeaderEl.click();
	const listed = (dom) => [...dom.resultDomLookup.keys()].map((f) => f.path).sort();
	const linked = (p) => listed(p.backlink.backlinkDom);
	const unlinked = (p) => listed(p.backlink.unlinkedDom);
	await wait(1500);
	check("a window showing a folder lists backlinks from that folder only", linked(view), ["Alpha/Links root.md"]);
	check("and unlinked mentions too", unlinked(view), ["Alpha/Mentions root.md"]);
	check("its count says so", view.backlink.backlinkCountEl.textContent, "1");
	const bar = view.containerEl.querySelector(".mw-backlinks-scope");
	check("a bar says which folder", bar?.textContent, "From Alpha");
	// Following the main window's note is covered by windowContext; here, only that its list is not limited.
	const mainLeaf = app.workspace.getLeavesOfType("backlink").find((l) => l.view.containerEl.win === window);
	if (mainLeaf) {
		app.workspace.rightSplit.expand();
		await app.workspace.revealLeaf(mainLeaf);
		await mainLeaf.view.loadFile(app.vault.getAbstractFileByPath("Root note.md"));
		await until(() => linked(mainLeaf.view).length === 2);
	}
	check("the main window lists them all", mainLeaf ? linked(mainLeaf.view) : null, ["Alpha/Links root.md", "Beta/Links root.md"]);

	bar.querySelector(".clickable-icon").click();
	await wait(1500);
	check("its button shows the whole vault's", linked(view), ["Alpha/Links root.md", "Beta/Links root.md"]);
	view.containerEl.querySelector(".mw-backlinks-scope .clickable-icon").click();
	await wait(1500);
	check("and back", linked(view), ["Alpha/Links root.md"]);

	mw.scope.set(a.win, null);
	await wait(1500);
	check("showing the whole vault, the window lists them all", [linked(view), !!view.containerEl.querySelector(".mw-backlinks-scope")?.isConnected], [["Alpha/Links root.md", "Beta/Links root.md"], false]);
	await closeWindows();
	for (const f of [fa, fb, fc]) await app.vault.delete(f);
}

/** Home note per folder: a window that starts showing a folder opens its home note. */
export async function homeNotes() {
	await closeWindows();
	await mw.saved.prefs.update((p) => {
		p.homeNotes = {};
		p.homeNotesOn = true;
	});
	const home = await app.vault.create("Alpha/Alpha.md", "# Alpha home\n");
	const openOn = async (path) => {
		const m = await mw.manager.openWindow();
		await wait(1500);
		mw.scope.set(m.win, folder(path), true);
		await wait(800);
		return m;
	};
	const a = await openOn("Alpha");
	check("a window opened on a folder opens the note named like it", shownNotes(a), ["Alpha/Alpha.md"]);
	const b = await openOn("Beta");
	check("a folder with no home note leaves the tab empty", shownNotes(b), []);

	await mw.saved.prefs.update((p) => {
		p.homeNotes = { Alpha: "Alpha/Alpha note.md" };
	});
	const c = await openOn("Alpha");
	check("a chosen home note comes first", shownNotes(c), ["Alpha/Alpha note.md"]);

	const d = await mw.manager.openWindow();
	await wait(1500);
	await mw.manager.getEditorLeaf(d).openFile(app.vault.getAbstractFileByPath("Root note.md"));
	mw.scope.set(d.win, folder("Alpha"), false);
	await wait(800);
	check("a window already showing a note keeps it", shownNotes(d), ["Root note.md"]);

	setActive(c.win);
	check("Choose the home note of this window's folder is offered in a window showing a folder", !!app.commands.findCommand("multi-window:choose-home-note").checkCallback(true), true);
	setActive(window);

	// vault.rename: fileManager.renameFile can stop to ask whether to update links.
	await app.vault.rename(app.vault.getAbstractFileByPath("Alpha/Alpha note.md"), "Alpha/Alpha note renamed.md");
	await wait(800);
	check("the chosen note follows a rename", (await savedData()).prefs.homeNotes, { Alpha: "Alpha/Alpha note renamed.md" });
	await app.vault.rename(app.vault.getAbstractFileByPath("Alpha/Alpha note renamed.md"), "Alpha/Alpha note.md");
	await wait(800);

	app.commands.executeCommandById("multi-window:toggle-home-notes");
	await wait(300);
	check("they can be turned off", (await savedData()).prefs.homeNotesOn, false);
	const e = await openOn("Alpha");
	check("then a window opened on a folder stays empty", shownNotes(e), []);
	await mw.saved.prefs.update((p) => {
		p.homeNotes = {};
		p.homeNotesOn = true;
	});
	await closeWindows();
	for (const l of app.workspace.getLeavesOfType("markdown")) if (l.view.file === home) await l.setViewState({ type: "empty" });
	await app.vault.delete(home);
}



/** Drag a note onto a window's ribbon or number to open it there. */
export async function dropOnWindow() {
	await closeWindows();
	const a = await mw.manager.openWindow();
	const b = await mw.manager.openWindow();
	const c = await mw.manager.openWindow();
	await wait(1500);
	const [nb, nc] = [b, c].map((m) => mw.groups.numberOf(m.win));
	await mw.manager.getEditorLeaf(a).openFile(app.vault.getAbstractFileByPath("Alpha/Alpha note.md"));
	await mw.groups.combine(c.win, nc, b.win);
	await wait(1000);
	if (mw.groups.membersOf(b.win).find((m) => m.shown).number !== nb) await mw.groups.switchTo(b.win, nb);
	await wait(500);
	/** Drag `path` from the main window's file explorer and drop it on `target` in window m. */
	const dropNote = async (path, m, target) => {
		const item = mainExplorer().view.fileItems[path].selfEl;
		const dt = new DataTransfer();
		item.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true }));
		const el = target(m.win.document);
		const over = new m.win.DragEvent("dragover", { dataTransfer: new m.win.DataTransfer(), bubbles: true, cancelable: true });
		el.dispatchEvent(over);
		const accepted = over.defaultPrevented;
		const highlighted = m.win.document.querySelector(".mw-ribbon").hasClass("is-drop-target");
		el.dispatchEvent(new m.win.DragEvent("drop", { dataTransfer: new m.win.DataTransfer(), bubbles: true, cancelable: true }));
		item.dispatchEvent(new DragEvent("dragend", { dataTransfer: dt, bubbles: true }));
		await wait(1000);
		return { accepted, highlighted };
	};
	const ribbon = (d) => d.querySelector(".mw-ribbon .side-dock-actions") ?? d.querySelector(".mw-ribbon");
	const got = await dropNote("Root note.md", a, ribbon);
	check("a window's ribbon takes a note dragged from the file explorer", got, { accepted: true, highlighted: true });
	check("and opens it there in a new tab, keeping the note it had", shownNotes(a).length === 1 && shownNotes(a)[0] === "Root note.md", true);
	const tabs = [];
	app.workspace.iterateAllLeaves((l) => {
		if (l.getContainer() === a.container && l.view.getViewType() === "markdown") tabs.push(l.view.file.path);
	});
	check("both tabs are there", tabs.sort(), ["Alpha/Alpha note.md", "Root note.md"]);
	check("the highlight goes away", a.win.document.querySelector(".mw-ribbon").hasClass("is-drop-target"), false);

	// A top-level note: notes in a collapsed folder have no row in the explorer to drag.
	await dropNote("Root note.md", b, (d) => [...d.querySelectorAll(".mw-window-badge")].find((e) => e.textContent === String(nc)));
	check("dropped on the number of a window combined in, it shows that window with the note", [mw.groups.membersOf(b.win).find((m) => m.shown).number, shownNotes(b)], [nc, ["Root note.md"]]);

	// Other drags (a window number) still combine windows, and plain text is not taken.
	const plain = new a.win.DragEvent("dragover", { dataTransfer: new a.win.DataTransfer(), bubbles: true, cancelable: true });
	ribbon(a.win.document).dispatchEvent(plain);
	check("something that isn't a note is not taken", plain.defaultPrevented, false);
	await closeWindows();
}

/** Bases per window: a Base open in a window showing a folder lists that folder's notes only. */
export async function scopedBases() {
	await closeWindows();
	const file = await app.vault.create("All notes.base", "views:\n  - type: table\n    name: Table\n");
	const a = await mw.manager.openWindow();
	await wait(1500);
	mw.scope.set(a.win, folder("Alpha"), false);
	const leaf = mw.manager.getEditorLeaf(a);
	await leaf.openFile(file);
	const mainLeaf = mw.manager.windows.mainEditorLeaf();
	await mainLeaf.openFile(file);
	await wait(2500);
	const listed = (v) => [...v.controller.results.keys()].map((f) => f.path).sort();
	const view = leaf.view;
	const all = listed(mainLeaf.view);
	check("the main window's base lists the whole vault", all.includes("Root note.md") && all.includes("Alpha/Alpha note.md") && all.includes("Beta/Beta note.md"), true);
	const inAlpha = all.filter((p) => p.startsWith("Alpha/"));
	check("a window showing a folder lists that folder's notes only", listed(view), inAlpha);
	const bar = view.containerEl.querySelector(".mw-bases-scope");
	check("a bar says which folder", bar?.textContent, "Notes in Alpha");
	check("the bar sits under the base's toolbar", bar?.nextElementSibling === view.controller.viewContainerEl, true);
	const rows = (v) => v.containerEl.querySelectorAll(".bases-tr").length;
	check("its table has that many fewer rows than the main window's", rows(mainLeaf.view) - rows(view), all.length - inAlpha.length);

	bar.querySelector(".clickable-icon").click();
	await wait(2000);
	check("its button lists the whole vault", listed(view), all);
	view.containerEl.querySelector(".mw-bases-scope .clickable-icon").click();
	await wait(2000);
	check("and back", listed(view), inAlpha);

	mw.scope.set(a.win, folder("Beta"), false);
	await wait(2000);
	check("a new folder lists its notes", listed(view), all.filter((p) => p.startsWith("Beta/")));
	mw.scope.set(a.win, null);
	await wait(2000);
	check("showing the whole vault, it lists them all, with no bar", [listed(view), !!view.containerEl.querySelector(".mw-bases-scope")?.isConnected], [all, false]);
	await mainLeaf.setViewState({ type: "empty" });
	await closeWindows();
	await app.vault.delete(file);
}

export async function settingsTab() {
	await closeWindows();
	await mw.saved.prefs.update((p) => {
		p.autoColors = true;
		p.homeNotesOn = true;
		p.folderColors = { Alpha: "blue" };
		p.homeNotes = { Beta: "Beta/Beta note.md" };
	});
	for (const l of [...(await mw.saved.layouts.all())]) await mw.saved.layouts.delete(l.name);
	for (const s of [...(await mw.saved.sessions.all())]) await mw.saved.sessions.delete(s.name);
	for (const f of Object.keys(await mw.saved.templates.all())) await mw.saved.templates.set(f, null);
	await mw.saved.templates.set("Alpha", "Templates/Lecture.md");
	await mw.saved.layouts.save({ name: "Study", layout: [{ type: "tabs" }], scope: { path: "Alpha", locked: false }, collapsed: { left: false, right: false } });
	await mw.saved.sessions.save(mw.sessions.capture("Morning"));

	app.setting.open();
	app.setting.openTabById(ID);
	const page = () => app.setting.activeTab?.containerEl;
	const row = (key) => page()?.querySelector('[data-mw-row="' + key + '"]');
	const rows = () => [...(page()?.querySelectorAll("[data-mw-row]") ?? [])].map((e) => e.getAttribute("data-mw-row"));
	const isOn = (key) => row(key)?.querySelector(".checkbox-container")?.hasClass("is-enabled") ?? null;
	await until(() => row("autoColors"));
	check("the plugin has a page in settings", app.setting.activeTab?.id, ID);
	check("it lists the choices and everything saved", rows(), [
		"autoColors", "homeNotesOn", "color:Alpha", "home:Beta", "template:Alpha", "layout:Study", "session:Morning",
	]);
	check("the switches show the saved choices", [isOn("autoColors"), isOn("homeNotesOn")], [true, true]);
	check("a row says what it holds", [
		row("home:Beta").querySelector(".setting-item-description").textContent,
		row("template:Alpha").querySelector(".setting-item-description").textContent,
		row("layout:Study").querySelector(".setting-item-description").textContent,
		row("color:Alpha").querySelector("select").value,
	], ["Beta/Beta note.md", "Templates/Lecture.md", "Folder: Alpha", "blue"]);

	row("autoColors").querySelector(".checkbox-container").click();
	await until(() => mw.saved.prefs.get().autoColors === false);
	check("a switch changes the choice", mw.saved.prefs.get().autoColors, false);
	await until(() => isOn("autoColors") === false);
	check("and the page shows it", isOn("autoColors"), false);

	await mw.saved.prefs.update((p) => { p.homeNotesOn = false; });
	await until(() => isOn("homeNotesOn") === false);
	check("a choice changed by a command shows on the open page", isOn("homeNotesOn"), false);

	const select = row("color:Alpha").querySelector("select");
	select.value = "green";
	select.dispatchEvent(new Event("change"));
	await until(() => mw.saved.prefs.get().folderColors.Alpha === "green");
	check("a folder's color can be changed", mw.saved.prefs.get().folderColors.Alpha, "green");

	const remove = async (key) => {
		row(key).querySelector(".extra-setting-button").click();
		await wait(300);
	};
	await remove("color:Alpha");
	await remove("home:Beta");
	await remove("template:Alpha");
	await until(() => !row("template:Alpha"));
	check("colors, home notes and templates can be removed", [
		mw.saved.prefs.get().folderColors, mw.saved.prefs.get().homeNotes, await mw.saved.templates.all(),
	], [{}, {}, {}]);

	const answer = async (text) => {
		const button = await until(() => [...activeDocument.querySelectorAll(".modal-container .modal button")].find((b) => b.textContent === text));
		button.click();
		await wait(300);
	};
	await remove("layout:Study");
	await answer("Cancel");
	check("deleting a layout asks first", (await mw.saved.layouts.all()).map((l) => l.name), ["Study"]);
	await remove("layout:Study");
	await answer("Delete");
	await remove("session:Morning");
	await answer("Delete");
	await until(() => !row("session:Morning"));
	check("layouts and sessions can be deleted", [(await mw.saved.layouts.all()).length, (await mw.saved.sessions.all()).length], [0, 0]);
	check("what is left is the two switches", rows(), ["autoColors", "homeNotesOn"]);
	check("an empty list says so", ["No folder has a color of its own.", "No session is saved."].map((t) => page().textContent.includes(t)), [true, true]);

	// Adding: each list has a button that asks the same questions as its command.
	const add = (label) => page().querySelector('[aria-label="' + label + '"]').click();
	const pick = async (text) => {
		const item = await until(() => [...activeDocument.querySelectorAll(".modal-container .prompt .suggestion-item")].find((e) => e.textContent === text));
		item.click();
		await wait(300);
	};
	const name = async (text) => {
		const input = await until(() => activeDocument.querySelector(".modal-container .mw-prompt-input"));
		input.value = text;
		input.dispatchEvent(new Event("input"));
		await answer("Save");
	};
	add("Choose a folder's color");
	await pick("Alpha");
	await pick("Purple");
	await until(() => row("color:Alpha"));
	check("a folder's color can be added", [mw.saved.prefs.get().folderColors, !!row("color:Alpha")], [{ Alpha: "purple" }, true]);
	add("Choose a folder's home note");
	await pick("Alpha");
	await pick("Alpha/Alpha note.md");
	await until(() => row("home:Alpha"));
	check("so can a home note", [mw.saved.prefs.get().homeNotes, !!row("home:Alpha")], [{ Alpha: "Alpha/Alpha note.md" }, true]);
	add("Choose a folder's template");
	await pick("Beta");
	await pick("Alpha/Alpha note.md");
	await until(() => row("template:Beta"));
	check("and a template", [await mw.saved.templates.all(), !!row("template:Beta")], [{ Beta: "Alpha/Alpha note.md" }, true]);
	add("Save all windows as a session");
	await name("Evening");
	await until(() => row("session:Evening"));
	check("all windows can be saved as a session", [(await mw.saved.sessions.all()).map((s) => s.name), !!row("session:Evening")], [["Evening"], true]);
	add("Save the layout of an open window");
	await wait(300);
	check("saving a layout needs an open window", [activeDocument.querySelector(".modal-container .prompt"), (await mw.saved.layouts.all()).length], [null, 0]);
	const popout = await mw.manager.openWindow();
	await wait(1500);
	mw.scope.set(popout.win, folder("Beta"));
	add("Save the layout of an open window");
	await pick("Window " + mw.groups.numberOf(popout.win) + " · Beta");
	await name("Reading");
	await until(() => row("layout:Reading"));
	check("a window's layout can be saved from the page", [(await mw.saved.layouts.all()).map((l) => [l.name, l.scope?.path]), !!row("layout:Reading")], [[["Reading", "Beta"]], true]);
	await closeWindows();
	await mw.saved.prefs.update((p) => { p.folderColors = {}; p.homeNotes = {}; });
	await mw.saved.templates.set("Beta", null);
	await mw.saved.layouts.delete("Reading");
	await mw.saved.sessions.delete("Evening");
	await until(() => rows().length === 2);

	// Obsidian before 1.13 has no declarative settings: it calls display(), which draws the same page.
	await mw.saved.templates.set("Alpha", "Templates/Lecture.md");
	const tab = app.setting.activeTab;
	tab.display();
	check("drawn the old way, the page has the same rows", rows(), ["autoColors", "homeNotesOn", "template:Alpha"]);
	check("with their text, headings and empty lists", [
		row("template:Alpha").querySelector(".setting-item-description").textContent,
		[...page().querySelectorAll(".setting-item-heading")].map((h) => h.textContent),
		page().querySelectorAll("p.setting-item-description").length,
		[...page().querySelectorAll(".setting-item-heading .extra-setting-button")].map((b) => b.getAttribute("aria-label")),
	], ["Templates/Lecture.md", ["Folder colors", "Home notes", "Templates for new notes", "Saved window layouts", "Sessions"], 4, [
		"Choose a folder's color", "Choose a folder's home note", "Choose a folder's template", "Save the layout of an open window", "Save all windows as a session",
	]]);
	row("template:Alpha").querySelector(".extra-setting-button").click();
	await until(async () => !Object.keys(await mw.saved.templates.all()).length);
	check("and its buttons work", await mw.saved.templates.all(), {});
	const saved = await until(async () => { const d = await savedData(); return d.layouts.length === 0 && d.sessions.length === 0 ? d : null; });
	check("the changes are in data.json", [saved.prefs.autoColors, saved.prefs.homeNotesOn, saved.prefs.folderColors, saved.folderTemplates], [false, false, {}, {}]);

	app.setting.close();
	await mw.saved.prefs.update((p) => { p.autoColors = true; p.homeNotesOn = true; });
}
