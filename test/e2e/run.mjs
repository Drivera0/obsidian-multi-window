// End-to-end tests: start a separate Obsidian on a throwaway vault, load the
// built plugin, and run the suites in suites.mjs over the DevTools protocol.
//
//   npm run test:e2e
//
// Your own Obsidian, vaults and settings are not touched: the test instance
// uses its own profile folder (--user-data-dir) in the system temp folder.
//
// Environment:
//   OBSIDIAN_PATH  Obsidian executable (defaults to the usual install location)
//   E2E_PORT       DevTools port (default 9333)
//   E2E_KEEP=1     keep the temp vault and profile afterwards
//   E2E_ONLY       comma-separated suites to run instead of the whole plan
//                  (restarts in between are kept), e.g. E2E_ONLY=windowGroups
//   E2E_APP        "installer" to test the app version bundled with the
//                  installer. By default the newest version your own Obsidian
//                  downloaded (early access included) is copied into the test
//                  profile, so the tests run on what you run.
//   E2E_ARGS       extra arguments for Obsidian, separated by spaces
//                  (e.g. --no-sandbox, on Linux machines that need it)
//   E2E_SUITE_MS   how long one suite may take, in milliseconds (default 120000)
//   E2E_SHOW=1     show the test Obsidian's windows. By default they are
//                  invisible (fully transparent, off the taskbar, ignoring the
//                  mouse and never taking focus), so you can keep working.

import { spawn } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectMain } from "./cdp.mjs";
import * as suites from "./suites.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const manifest = JSON.parse(readFileSync(join(repo, "manifest.json"), "utf8"));
const ID = manifest.id;
const PORT = Number(process.env.E2E_PORT ?? 9333);
const SHOW = !!process.env.E2E_SHOW;

/**
 * Run in the test Obsidian as soon as it can be reached, and after each
 * restart: make every window it has or opens invisible (unless E2E_SHOW),
 * and close the "Do you trust the author of this vault?" dialog a fresh test
 * vault gets (enablePlugin turns plugins on itself). Windows stay "visible"
 * to Chromium, so the plugin behaves as it does on screen.
 */
const QUIET = `(() => {
	for (const m of document.querySelectorAll(".modal.mod-trust-folder")) m.querySelector(".modal-close-button")?.click();
	if (${SHOW}) return true;
	const remote = window.electron?.remote;
	if (!remote) return false;
	const hide = (w) => {
		try {
			w.setOpacity(0);
			w.setSkipTaskbar(true);
			w.setIgnoreMouseEvents(true);
			w.setFocusable(false);
			// A window no one can see is throttled: no frames, so no scroll events. Keep it running as if seen.
			w.webContents.setBackgroundThrottling(false);
		} catch {}
	};
	if (!window.__e2eQuiet) {
		window.__e2eQuiet = true;
		remote.app.on("browser-window-created", (_e, w) => {
			hide(w);
			w.once("ready-to-show", () => hide(w));
			w.once("show", () => hide(w));
		});
	}
	remote.BrowserWindow.getAllWindows().forEach(hide);
	return true;
})()`;

/** Suites to run, in order. "restart" quits Obsidian and starts it again. */
const PLAN = [
	"folderScope",
	"sidebarStyles",
	"mainWindowScope",
	"windowContext",
	"persistenceSetup",
	"restart",
	"persistenceVerify",
	"restart",
	"persistenceVerifyFlipped",
	"restart",
	"persistenceVerifyClosed",
	"windowGroups",
	"groupsPersistSetup",
	"restart",
	"groupsPersistVerify",
	"foldsForgotten",
	"bugFixes",
	"folderFocus",
	"smartPlugins",
	"lighterMirrors",
	"windowHotkeys",
	"scopedSearch",
	"savedLayouts",
	"restart",
	"layoutsAfterRestart",
	"newNotesInFolder",
	"windowColors",
	"scopedGraph",
	"scopedPanels",
	"scopedSwitcher",
	"windowZoom",
	"arrangeWindows",
	"readingWindow",
	"linkedScroll",
	"sessions",
	"windowTheme",
	"focusMode",
	"scopedBacklinks",
	"homeNotes",
	"dropOnWindow",
	"scopedBases",
	"settingsTab",
];

/** PLAN, or only the suites named in E2E_ONLY (and the restarts between them). */
function plan() {
	const only = process.env.E2E_ONLY?.split(",").map((s) => s.trim()).filter(Boolean);
	if (!only?.length) return PLAN;
	for (const name of only) if (name !== "restart" && typeof suites[name] !== "function") throw new Error(`no suite ${name}`);
	return only;
}

function obsidianPath() {
	if (process.env.OBSIDIAN_PATH) return process.env.OBSIDIAN_PATH;
	if (process.platform === "win32") return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData/Local"), "Programs/Obsidian/Obsidian.exe");
	if (process.platform === "darwin") return "/Applications/Obsidian.app/Contents/MacOS/Obsidian";
	return "obsidian";
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Your own Obsidian's profile folder, where it keeps the app updates it downloads. */
function ownProfile() {
	if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData/Roaming"), "obsidian");
	if (process.platform === "darwin") return join(homedir(), "Library/Application Support/obsidian");
	return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "obsidian");
}

/** "1.16.1" from "obsidian-1.16.1.asar", as numbers for sorting. */
const versionOf = (name) => name.slice("obsidian-".length, -".asar".length).split(".").map(Number);
const newer = (a, b) => {
	const x = versionOf(a);
	const y = versionOf(b);
	for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
	return 0;
};

/**
 * Copy the newest app update your Obsidian downloaded into the test profile,
 * which Obsidian then loads instead of the installer's bundled version. Only
 * reads your profile. Returns the version, or null for the installer's.
 */
function useOwnAppVersion(userData) {
	if (process.env.E2E_APP === "installer") return null;
	const dir = ownProfile();
	if (!existsSync(dir)) return null;
	const asars = readdirSync(dir).filter((n) => /^obsidian-\d+(\.\d+)*\.asar$/.test(n)).sort(newer);
	const latest = asars[asars.length - 1];
	if (!latest) return null;
	copyFileSync(join(dir, latest), join(userData, latest));
	return versionOf(latest).join(".");
}

function makeVault(root) {
	const vault = join(root, "vault");
	const files = {
		"Alpha/Alpha note.md": "# Alpha note\n\n## Alpha heading 1\n\nLinks to [[Beta note]].\n\n## Alpha heading 2\n",
		"Alpha/Sub/Sub note.md": "# Sub note\n\n## Sub heading\n",
		"Beta/Beta note.md": "# Beta note\n\n## Beta heading\n\nLinks to [[Alpha note]].\n",
		"Root note.md": "# Root note\n\n## Root heading\n",
	};
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(vault, path)), { recursive: true });
		writeFileSync(join(vault, path), text);
	}
	const pluginDir = join(vault, ".obsidian/plugins", ID);
	mkdirSync(pluginDir, { recursive: true });
	for (const f of ["main.js", "manifest.json", "styles.css"]) cpSync(join(repo, f), join(pluginDir, f));
	writeFileSync(join(vault, ".obsidian/community-plugins.json"), JSON.stringify([ID]));
	// A stand-in for Folder Focus Mode, left off: the folderFocus suite turns it on.
	const stubDir = join(vault, ".obsidian/plugins/obsidian-folder-focus-mode");
	cpSync(join(repo, "test/e2e/fixtures/folder-focus-stub"), stubDir, { recursive: true });
	cpSync(join(repo, "test/e2e/fixtures/smart-connections-stub"), join(vault, ".obsidian/plugins/smart-connections"), { recursive: true });

	// Register the vault in the test profile and open it on start.
	const userData = join(root, "userdata");
	mkdirSync(userData, { recursive: true });
	writeFileSync(join(userData, "obsidian.json"), JSON.stringify({ vaults: { e2etestvault0001: { path: vault, ts: Date.now(), open: true } } }));
	// Where Obsidian puts the vault's window: off screen, so it doesn't flash before it can be made invisible.
	if (!SHOW) writeFileSync(join(userData, "e2etestvault0001.json"), JSON.stringify({ x: -20000, y: -20000, width: 1200, height: 800, isMaximized: false }));
	return { vault, userData };
}

let child = null;

async function start(userData) {
	// Open the test vault, not the vault picker. Obsidian 1.7 forgets that the
	// vault was open when its main window is closed, which is how quit() leaves.
	const list = join(userData, "obsidian.json");
	const known = JSON.parse(readFileSync(list, "utf8"));
	for (const v of Object.values(known.vaults ?? {})) v.open = true;
	writeFileSync(list, JSON.stringify(known));
	const extra = (process.env.E2E_ARGS ?? "").split(" ").filter(Boolean);
	child = spawn(obsidianPath(), [`--user-data-dir=${userData}`, `--remote-debugging-port=${PORT}`, ...extra], { stdio: "ignore" });
	child.on("error", (err) => {
		console.error(`Could not start Obsidian (${obsidianPath()}): ${err.message}. Set OBSIDIAN_PATH.`);
		process.exit(2);
	});
	for (let i = 0; i < 120; i++) {
		await sleep(500);
		const session = await connectMain(PORT).catch(() => null);
		if (!session) continue;
		await session.evaluate(QUIET, 5000).catch(() => undefined);
		const ready = await session.evaluate("!!(app.workspace && app.workspace.layoutReady)", 5000).catch(() => false);
		if (ready) return session;
		session.close();
	}
	const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json(), () => null);
	throw new Error(`Obsidian did not start. Its windows: ${JSON.stringify(targets?.map((t) => ({ type: t.type, url: t.url, title: t.title })))}`);
}

async function enablePlugin(session) {
	const ok = await session.evaluate(`(async () => {
		if (!app.plugins.isEnabled()) await app.plugins.setEnable(true);
		await app.plugins.loadManifests();
		if (!app.plugins.plugins[${JSON.stringify(ID)}]) await app.plugins.enablePluginAndSave(${JSON.stringify(ID)});
		return !!app.plugins.plugins[${JSON.stringify(ID)}];
	})()`);
	if (!ok) throw new Error(`plugin ${ID} did not load`);
	// The trust dialog may have opened while we were connecting.
	await session.evaluate(QUIET, 5000).catch(() => undefined);
}

/**
 * Wait until Obsidian has written its window layout to disk: every pop-out
 * window that is open, and no other. Obsidian saves it a few seconds after a
 * change, and Obsidian 1.7 does not save it again when it quits, so quitting
 * straight after a suite would bring back the windows of a moment earlier.
 */
const LAYOUT_SAVED = `(async () => {
	const live = new Map();
	app.workspace.iterateAllLeaves((l) => {
		const c = l.getContainer();
		if (c.win === window) return;
		if (!live.has(c)) live.set(c, []);
		if (l.id) live.get(c).push(l.id);
	});
	const ids = [...live.values()].flat();
	app.workspace.requestSaveLayout();
	for (const end = Date.now() + 10000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
		const text = await app.vault.adapter.read(app.vault.configDir + "/workspace.json").catch(() => "");
		let saved = null;
		try { saved = JSON.parse(text); } catch {}
		if (saved && (saved.floating?.children?.length ?? 0) === live.size && ids.every((id) => text.includes(id))) return true;
	}
	const text = await app.vault.adapter.read(app.vault.configDir + "/workspace.json").catch((e) => "read failed: " + e);
	let err = null;
	try { await app.workspace.saveLayout(); } catch (e) { err = String(e && e.stack || e).slice(0, 600); }
	const after = await app.vault.adapter.read(app.vault.configDir + "/workspace.json").catch((e) => "read failed: " + e);
	return { live: [...live.values()], floating: (() => { try { return JSON.stringify(JSON.parse(text).floating).slice(0, 900); } catch (e) { return text.slice(0, 300); } })(), err, afterHas: ids.map((id) => after.includes(id)), layout: (() => { try { return JSON.stringify(app.workspace.getLayout().floating).slice(0, 900); } catch (e) { return "getLayout: " + e; } })() };
})()`;

/**
 * Quit the test Obsidian like a user would: by closing its main window, or
 * on macOS, where that leaves the app running, with its Quit command.
 */
async function quit(session) {
	const layoutSaved = await session.evaluate(LAYOUT_SAVED, 20000).catch((e) => String(e));
	if (layoutSaved !== true) console.log("  DEBUG layout " + JSON.stringify(layoutSaved)); // DEBUG-TEMP
	const exited = new Promise((r) => child.once("exit", r));
	const leave = process.platform === "darwin" ? "window.electron.remote.app.quit()" : "window.close()";
	await session.evaluate(`setTimeout(() => ${leave}, 100), true`, 5000).catch(() => undefined);
	session.close();
	const timedOut = await Promise.race([exited.then(() => false), sleep(15000).then(() => true)]);
	if (timedOut) child.kill();
	// Wait until the DevTools port is free again.
	for (let i = 0; i < 40; i++) {
		if (!(await fetch(`http://127.0.0.1:${PORT}/json`).then(() => true, () => false))) break;
		await sleep(250);
	}
}

/** Wait until the plugin has loaded and restored its windows after a start. */
async function settle(session) {
	for (let i = 0; i < 40; i++) {
		if (await session.evaluate(`!!app.plugins.plugins[${JSON.stringify(ID)}]`, 5000).catch(() => false)) break;
		await sleep(250);
	}
	await sleep(3000);
}

/** How long one suite may take. The slowest takes about 20 seconds. */
const SUITE_MS = Number(process.env.E2E_SUITE_MS ?? 120000);
/** After this many suites that did not finish, the run stops. */
const MAX_STUCK = 3;
let stuck = 0;

const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => within.LATE)]);
within.LATE = Symbol("late");

/**
 * Run one suite. A suite that does not finish in time is reported as failed,
 * with the checks it did get through, instead of holding up the run forever.
 */
async function runSuite(session, name) {
	const done = await within(evaluateSuite(session, name), SUITE_MS);
	if (done !== within.LATE) return done;
	stuck++;
	// What it got through, if Obsidian still answers.
	const partial = await within(session.evaluate(`JSON.parse(JSON.stringify(window.__e2eResults ?? [], (k, v) => (v && typeof v === "object" && "vault" in v && "path" in v ? v.path : v)))`).catch(() => null), 5000);
	const got = Array.isArray(partial) ? partial : [];
	const where = got.length ? `after "${got[got.length - 1].name}"` : "before its first check";
	const answers = Array.isArray(partial) ? "Obsidian still answers" : "Obsidian stopped answering";
	return [...got, { name: `did not finish in ${SUITE_MS / 1000} seconds: stopped ${where} (${answers})`, ok: false }];
}

async function evaluateSuite(session, name) {
	const fn = suites[name];
	const expression = `(async () => {
		const ID = ${JSON.stringify(ID)};
		${suites.PRELUDE}
		try { await (${fn.toString()})(); }
		catch (e) { results.push({ name: "threw: " + (e && e.stack || e), ok: false }); }
		return JSON.parse(JSON.stringify(results, (k, v) => (v && typeof v === "object" && "vault" in v && "path" in v ? v.path : v)));
	})()`;
	return session.evaluate(expression);
}

async function main() {
	if (!existsSync(join(repo, "main.js"))) throw new Error("main.js not found: run npm run build first");
	const root = mkdtempSync(join(tmpdir(), "multi-window-e2e-"));
	const { userData } = makeVault(root);
	const version = useOwnAppVersion(userData);
	console.log(`Obsidian app ${version ?? "bundled with the installer"}\n`);
	let failed = 0;
	let passed = 0;
	let session = await start(userData);
	try {
		await enablePlugin(session);
		await settle(session);
		for (const step of plan()) {
			if (step === "restart") {
				console.log("\n↻ restarting Obsidian");
				await quit(session);
				session = await start(userData);
				await settle(session);
				continue;
			}
			console.log(`\n${step}`);
			for (const r of await runSuite(session, step)) {
				if (r.ok) {
					passed++;
					console.log(`  ✓ ${r.name}`);
				} else {
					failed++;
					console.log(`  ✗ ${r.name}`);
					if ("expected" in r) console.log(`      expected ${JSON.stringify(r.expected)}\n      actual   ${JSON.stringify(r.actual)}`);
				}
			}
			if (stuck >= MAX_STUCK) {
				console.log(`\n${stuck} suites did not finish: stopping here.`);
				failed++;
				break;
			}
		}
	} finally {
		await quit(session).catch(() => child?.kill());
		if (process.env.E2E_KEEP) console.log(`\nKept ${root}`);
		else rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
	}
	console.log(`\n${passed} passed, ${failed} failed`);
	process.exit(failed ? 1 : 0);
}

// Node quits by itself, with exit code 0, if it is left waiting on something
// that can no longer happen (say Obsidian stopped answering mid-suite). Never
// let that pass for success.
process.on("beforeExit", () => {
	console.error("\nThe test run stopped before it finished (Obsidian stopped responding).");
	child?.kill();
	process.exit(1);
});

main().catch((err) => {
	console.error(err);
	child?.kill();
	process.exit(1);
});
