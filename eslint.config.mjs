// @ts-check
import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

// The same rules Obsidian's community plugin review runs, plus typescript-eslint's
// type-checked rules (both come with obsidianmd's recommended config).
export default defineConfig([
	globalIgnores(["node_modules", "main.js", "esbuild.config.mjs", "version-bump.mjs", "scripts", "test/e2e", "test/unit"]),
	...obsidianmd.configs.recommended,
	{
		languageOptions: {
			parserOptions: {
				projectService: {
					allowDefaultProject: ["eslint.config.mjs"],
				},
			},
		},
	},
]);
