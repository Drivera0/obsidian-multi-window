# Contributing

Needs Node.js 22 or newer, and Obsidian installed for the end-to-end tests.

```bash
npm install
npm run dev            # rebuild main.js on save
npm run build          # type-check and build a production main.js
npm run check          # type-check and lint (eslint-plugin-obsidianmd)
npm test               # unit tests, no Obsidian needed
npm run test:e2e       # end-to-end tests in a real Obsidian
npm run check:release  # the community directory's release checks
```

To try a build, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/multi-window/` and reload the plugin.

## How the code is laid out

[ARCHITECTURE.md](ARCHITECTURE.md) explains the layers and the reasons behind them. This table says where things are.

| Area | Files |
| --- | --- |
| Entry point: builds the core, then loads every feature | `main.ts` |
| The list of features, in load order; what a feature is | `features.ts`, `feature.ts` |
| Opening windows, and files opened from a window's sidebars | `windowOpening.ts` |
| Which windows are ours and what is in them (reads the layout only) | `windowRegistry.ts`, `layout.ts`, `windows.ts` |
| Opening pop-outs and building, sizing and collapsing their sidebars | `windowManager.ts`, `layout.ts` |
| Ribbon, status bar, vault bar, number badge, title | `windowChrome.ts`, `statusBarMirror.ts`, `vaultProfile.ts`, `windowIndicator.ts` |
| One folder per window and its file explorer | `folderScope.ts`, `fileTreeView.ts` |
| Panels that follow the window's folder | `scopedViews.ts` (shared bar), `scopedSearch.ts`, `scopedGraph.ts`, `scopedPanels.ts` (Tags, Bookmarks, Backlinks, Bases), `scopedSwitcher.ts` |
| New notes in the window's folder, templates, home notes | `newNotes.ts`, `homeNotes.ts` |
| Outline, backlinks and similar follow their window | `windowContext.ts` |
| Combined windows | `windowGroups.ts`, `groupModel.ts` |
| Restoring windows after a restart | `persistence.ts` |
| What the user saved or chose (layouts, sessions, templates, choices) | `saved.ts`; commands in `layouts.ts`, `sessions.ts` |
| The page in Obsidian's settings | `settingsTab.ts` |
| Colors, zoom, arrange, reading window, linked scrolling | `windowColors.ts`, `colors.ts`, `windowZoom.ts`, `windowArrange.ts`, `arrange.ts`, `readingWindow.ts`, `linkedScroll.ts` |
| Go to / move to window N | `windowHotkeys.ts` |
| Other plugins | `folderFocus.ts` (Folder Focus Mode), `smartPlugins.ts` (Smart Connections, Smart Lookup) |
| The shape of `data.json`, read back safely; reading and writing it | `savedData.ts`, `store.ts` |
| Every use of undocumented Obsidian internals | `internals/`, one file per part of Obsidian (listed in `internals/shared.ts`) |

All files are in `src/`. Two rules keep it maintainable:

- **Internals stay in `internals/`.** Anything that isn't public Obsidian API goes there, in the file for the part of Obsidian it touches. Each use checks its shape at runtime, warns once and returns a no-op instead of throwing, so an Obsidian update turns a feature off rather than breaking the plugin.
- **Pure logic stays out of Obsidian.** Logic that can be tested without Obsidian (`savedData.ts`, `store.ts`, `saved.ts`, `feature.ts`, `internals/patch.ts`, `paths.ts`, `layout.ts`, `groupModel.ts`, `colors.ts`, `arrange.ts`) must not import `obsidian` at runtime, so the unit tests can run it.

## Tests

**Unit tests** (`npm test`) cover that pure logic. They live in `test/unit/*.test.ts` and run with Node's test runner.

**End-to-end tests** (`npm run test:e2e`) build the plugin and start a separate Obsidian, with its own profile, on a throwaway vault in your temp folder. They check every feature over Chrome's DevTools protocol, including four restarts:

- Your own Obsidian, vaults and settings are not touched, and it can run while your Obsidian is open.
- Its windows are invisible (no showing, focus or taskbar), so you can keep working. It also closes the "trust the author" dialog its fresh vault gets.
- Suites are in `test/e2e/suites.mjs`, in the order listed in `PLAN` in `test/e2e/run.mjs`. Each records checks with `check(name, actual, expected)`.

| Setting | Effect |
| --- | --- |
| `E2E_ONLY=suiteA,suiteB` | run only those suites |
| `E2E_APP=installer` | test the Obsidian version bundled with the installer, instead of the newest version your own Obsidian downloaded (early access included) |
| `E2E_SHOW=1` | show the test windows |
| `E2E_KEEP=1` | keep the test vault afterwards |
| `E2E_PORT` | DevTools port (default 9333) |
| `OBSIDIAN_PATH` | the Obsidian executable, if it isn't in the default place |

Run one end-to-end test at a time: they share the port.

**Release checks** (`npm run check:release`, `scripts/check-release.mjs`) run the same kinds of checks the Obsidian community directory runs on each version:

- **Manifest:** required fields, the id, the description, versions, and that `package.json` and `versions.json` agree.
- **Release files:** they exist, and the changelog has a section for the version.
- **CSS:** no `!important` and no `:has()`.
- **main.js:** no network use, `eval`, `innerHTML`, Node `fs` or `child_process`, raw adapter writes, obfuscation or dev build.
- **Behavior the review flags:** Electron IPC fails the check. Clipboard, listing vault files and writing to the vault are allowed only with a reason written in the script.

Errors fail it; warnings don't.

**CI** runs on every push to `main` and every pull request: type-check, build, unit tests, the obsidianmd lint, the release checks, and the end-to-end tests on Windows, macOS and Linux runners with Obsidian installed from its public release, plus on two older versions of Obsidian, the oldest being the oldest the plugin supports (the systems and versions are the `matrix` of the `e2e` job in `.github/workflows/ci.yml`). They still run locally before each release, on the newest Obsidian.

## Releasing

One feature or fix per release, on its own branch:

1. **Build the change.** Write it with its unit tests and an end-to-end suite added to `PLAN`, and put an entry under `## [Unreleased]` in `CHANGELOG.md`.
2. **Test on the older Obsidian.** Run the full end-to-end tests on it: `E2E_APP=installer npm run test:e2e`.
3. **Merge.** Open a pull request and merge it.
4. **Date the changelog.** On `main`, move the entries under `## [x.y.z] - YYYY-MM-DD`, add its compare link, and commit "Date the x.y.z changelog".
5. **Bump the version.** Run `npm version minor --tag-version-prefix="" -m "Release %s"` (or `patch` for fixes). It runs:
   1. type-check, lint, unit tests and the full end-to-end tests on the newest Obsidian;
   2. then the version bump in `manifest.json` and `versions.json`, a build and the release checks;
   3. then it commits and tags.

   Keep unfinished files out of `src/` while it runs, since the build compiles everything there.
6. **Push.** Run `git push origin main x.y.z`. Tags have no `v` prefix, as Obsidian requires.

The release workflow builds the tag, runs the release checks, attests `main.js`, `manifest.json` and `styles.css`, and publishes a GitHub release with that version's changelog notes. Check the attestations with `gh attestation verify <file> -R Drivera0/obsidian-multi-window`.
