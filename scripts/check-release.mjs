// Release checks: the automated checks the Obsidian community directory runs on a
// new version (manifest, release files, CSS, network, behavior, obfuscation), run
// locally on the built files before a version is made.
//
//   npm run check:release                 check the files as they are (run npm run build first)
//   node scripts/check-release.mjs --tag 0.4.1   also check that the tag matches
//   node scripts/check-release.mjs --audit       also run npm audit (needs network)
//
// Errors make the script exit with 1. Warnings are printed and do not fail it.

import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const tag = args.includes("--tag") ? args[args.indexOf("--tag") + 1] : null;

const errors = [];
const warnings = [];
const notes = [];
const error = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);

const read = (file) => readFileSync(join(repo, file), "utf8");
const readJson = (file) => {
	try {
		return JSON.parse(read(file));
	} catch (e) {
		error(`${file}: ${e.message}`);
		return {};
	}
};
const SEMVER = /^\d+\.\d+\.\d+$/;
let manifest = {};

// ---------------------------------------------------------------- release files

const RELEASE_FILES = ["main.js", "manifest.json", "styles.css"];
for (const f of [...RELEASE_FILES, "versions.json", "README.md", "LICENSE", "CHANGELOG.md"]) {
	if (!existsSync(join(repo, f))) error(`${f} is missing${f === "main.js" ? " (run npm run build)" : ""}`);
}
if (errors.length) finish();

// ---------------------------------------------------------------- manifest

manifest = readJson("manifest.json");
const pkg = readJson("package.json");
const versions = readJson("versions.json");
const { id, name, version, minAppVersion, description, author } = manifest;

for (const key of ["id", "name", "version", "minAppVersion", "description", "author"]) {
	if (typeof manifest[key] !== "string" || !manifest[key].trim()) error(`manifest.json: "${key}" is missing or empty`);
}
if (typeof id === "string") {
	if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) error(`manifest.json: id "${id}" must be lowercase letters, digits and single hyphens`);
	if (/obsidian/i.test(id)) error(`manifest.json: id "${id}" may not contain "obsidian"`);
	if (id.endsWith("plugin")) error(`manifest.json: id "${id}" may not end with "plugin"`);
}
if (typeof name === "string") {
	if (/obsidian/i.test(name)) error(`manifest.json: name "${name}" may not contain "Obsidian"`);
	if (/plugin$/i.test(name)) warn(`manifest.json: name "${name}" should not end with "Plugin"`);
}
if (typeof description === "string") {
	if (description.length > 250) error(`manifest.json: description is ${description.length} characters (at most 250)`);
	if (!/[.?!)]$/.test(description)) error("manifest.json: description must end with a period");
	if (/obsidian/i.test(description)) warn('manifest.json: description should not mention "Obsidian"');
	if (/^this (is a )?plugin/i.test(description)) warn('manifest.json: description should not start with "This plugin"');
}
if (typeof version === "string" && !SEMVER.test(version)) error(`manifest.json: version "${version}" must be x.y.z`);
if (typeof minAppVersion === "string" && !SEMVER.test(minAppVersion)) error(`manifest.json: minAppVersion "${minAppVersion}" must be x.y.z`);
if ("isDesktopOnly" in manifest && typeof manifest.isDesktopOnly !== "boolean") error("manifest.json: isDesktopOnly must be true or false");
if ("fundingUrl" in manifest) {
	const urls = typeof manifest.fundingUrl === "string" ? [manifest.fundingUrl] : Object.values(manifest.fundingUrl ?? {});
	if (!urls.length || urls.some((u) => typeof u !== "string" || !/^https:\/\/\S+$/.test(u))) error("manifest.json: fundingUrl must be a non-empty https URL (or leave it out)");
}
if ("authorUrl" in manifest && !/^https?:\/\/\S+$/.test(manifest.authorUrl)) error("manifest.json: authorUrl must be a URL");
if (pkg.version !== version) error(`package.json version ${pkg.version} does not match manifest.json ${version}`);
if (versions[version] === undefined) error(`versions.json has no entry for ${version}`);
else if (versions[version] !== minAppVersion) error(`versions.json says ${version} needs ${versions[version]}, manifest.json says ${minAppVersion}`);
if (tag !== null && tag !== version) error(`tag "${tag}" does not match manifest.json version ${version} (tags have no "v" prefix)`);

// ---------------------------------------------------------------- changelog

const changelog = read("CHANGELOG.md");
const section = changelog.split(/^## /m).find((s) => s.startsWith(`[${version}]`) || s.startsWith(`${version} `) || s.startsWith(`${version}\n`));
if (!section) error(`CHANGELOG.md has no "## [${version}]" section`);
else if (!section.split("\n").slice(1).join("\n").trim()) error(`CHANGELOG.md section for ${version} is empty`);

// ---------------------------------------------------------------- styles.css

const css = read("styles.css").replace(/\/\*[\s\S]*?\*\//g, "");
const cssLines = (re) => css.split("\n").flatMap((line, i) => (re.test(line) ? [i + 1] : []));
const important = cssLines(/!important/);
if (important.length) error(`styles.css uses !important (lines ${important.join(", ")}): use a more specific selector`);
const has = cssLines(/:has\(/);
if (has.length) error(`styles.css uses :has() (lines ${has.join(", ")}): it slows down the whole app`);

// ---------------------------------------------------------------- main.js

const js = read("main.js");
const count = (re) => (js.match(new RegExp(re, "g")) ?? []).length;

if (/sourceMappingURL=data:/.test(js)) error("main.js has an inline source map: release a production build (npm run build)");
if (count(String.raw`\b_0x[0-9a-f]{4,}`) > 5) error("main.js looks obfuscated (_0x… names)");
if (/\batob\(|String\.fromCharCode\(\s*\d+\s*,\s*\d+\s*,/.test(js)) warn("main.js decodes strings at runtime (atob / fromCharCode): reviewers read that as obfuscation");

// Not allowed at all: the plugin promises no network use and no dynamic code.
const FORBIDDEN = {
	"network: fetch()": String.raw`\bfetch\(`,
	"network: requestUrl()": String.raw`\brequestUrl\b`,
	"network: XMLHttpRequest": String.raw`\bXMLHttpRequest\b`,
	"network: WebSocket": String.raw`\bWebSocket\b`,
	"network: EventSource / sendBeacon": String.raw`\bEventSource\b|\bsendBeacon\b`,
	"network: URL in the code": String.raw`\bhttps?://(?!github\.com/Drivera0/)`,
	"Node: http/https/net modules": String.raw`require\(\s*["'](?:node:)?(?:https?|net|tls|dgram|dns)["']`,
	"Node: child_process": String.raw`require\(\s*["'](?:node:)?child_process["']`,
	"Node: fs (use the Vault API)": String.raw`require\(\s*["'](?:node:)?fs(?:/promises)?["']`,
	"dynamic code: eval()": String.raw`\beval\(`,
	"dynamic code: new Function()": String.raw`\bnew Function\(`,
	"unsafe HTML: innerHTML / outerHTML / insertAdjacentHTML": String.raw`\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\(`,
	"raw file writes: vault.adapter": String.raw`adapter\.(?:write|writeBinary|append|remove|rmdir|mkdir|rename|copy|trashSystem|trashLocal)\(`,
};
for (const [what, re] of Object.entries(FORBIDDEN)) {
	const n = count(re);
	if (n) error(`main.js: ${what} (${n}×)`);
}

// Allowed, but the directory review flags them: each needs a reason, written here
// and in the README's Privacy section. A behavior that shows up and is not listed
// here fails the check, so a new one is never shipped by accident.
const BEHAVIORS = {
	"Electron IPC (ipcRenderer)": {
		re: String.raw`\bipcRenderer\b`,
		allowed: "the vault menu in a window's ribbon lists and opens vaults through Obsidian's own IPC",
	},
	"clipboard": {
		re: String.raw`\bclipboard\.(?:write|writeText|read|readText)\b`,
		allowed: "the vault menu copies the vault's folder path when you click Copy",
	},
	"vault enumeration": {
		re: String.raw`\.(?:getFiles|getMarkdownFiles|getAllLoadedFiles|getAllFolders)\(`,
		allowed: "the folder picker lists the vault's folders",
	},
	"vault writes": {
		re: String.raw`vault\.(?:create|createBinary|createFolder|modify|modifyBinary|append|process|delete|trash|rename|copy)\(|fileManager\.(?:renameFile|trashFile|processFrontMatter)\(`,
		allowed: "the fallback file tree creates, renames and trashes notes when you ask it to",
	},
	"other vaults' config (obsidian.json)": {
		re: String.raw`obsidian\.json`,
		allowed: null,
	},
	"remote code (loadScript / import())": {
		re: String.raw`\bimport\(\s*["'\x60]https?:|\bloadScript\(`,
		allowed: null,
	},
};
for (const [what, { re, allowed }] of Object.entries(BEHAVIORS)) {
	const n = count(re);
	if (!n) continue;
	if (allowed === null) error(`main.js: ${what} (${n}×) is not allowed`);
	else notes.push(`${what} (${n}×): ${allowed}`);
}

// ---------------------------------------------------------------- dependencies

const runtimeDeps = Object.keys(pkg.dependencies ?? {});
if (runtimeDeps.length) warn(`package.json has runtime dependencies (${runtimeDeps.join(", ")}): they are bundled into main.js and reviewed with it`);
if (args.includes("--audit")) {
	try {
		execSync("npm audit --audit-level=high", { cwd: repo, stdio: "pipe" });
	} catch (e) {
		const out = String(e.stdout ?? "").trim().split("\n").slice(-3).join(" ");
		warn(`npm audit: ${out || e.message}`);
	}
}

finish();

function finish() {
	const label = `${manifest.id ?? "plugin"} ${manifest.version ?? ""}`.trim();
	console.log(`Release checks for ${label}${tag ? ` (tag ${tag})` : ""}`);
	if (notes.length) console.log(`\nFlagged by the directory review, allowed here:\n${notes.map((n) => `  · ${n}`).join("\n")}`);
	if (warnings.length) console.log(`\nWarnings:\n${warnings.map((w) => `  ! ${w}`).join("\n")}`);
	if (errors.length) console.log(`\nErrors:\n${errors.map((e) => `  ✗ ${e}`).join("\n")}`);
	console.log(`\n${errors.length} errors, ${warnings.length} warnings`);
	process.exit(errors.length ? 1 : 0);
}
