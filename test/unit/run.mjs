// Unit tests: the plugin's pure logic (no Obsidian), run with Node's test runner.
//
//   npm test
//
// Each test/unit/*.test.ts is bundled with esbuild into a temp folder and run
// with `node --test`. Code under test must not import "obsidian" at runtime
// (type-only imports are fine): those modules can only run inside Obsidian.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const tests = readdirSync(here).filter((f) => f.endsWith(".test.ts")).map((f) => join(here, f));
const out = mkdtempSync(join(tmpdir(), "mw-unit-"));

try {
	await esbuild.build({
		entryPoints: tests,
		outdir: out,
		outExtension: { ".js": ".mjs" },
		bundle: true,
		platform: "node",
		format: "esm",
		packages: "external",
		logLevel: "warning",
	});
	const files = readdirSync(out).map((f) => join(out, f));
	const { status } = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
	process.exitCode = status ?? 1;
} finally {
	rmSync(out, { recursive: true, force: true });
}
