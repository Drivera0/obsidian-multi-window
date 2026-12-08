# Changelog

All notable changes to this plugin are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html): `MAJOR.MINOR.PATCH`.

- **MAJOR**: incompatible changes (for example, saved window layouts from an older version stop working).
- **MINOR**: new features that keep existing setups working.
- **PATCH**: bug fixes only.

While the version is `0.x`, the plugin is in initial development and anything may still change.
Version tags match `manifest.json` exactly, with no `v` prefix, as Obsidian requires.

## [Unreleased]

## [0.2.0] - 2026-12-08

### Added

- New windows are laid out like the main window: a left sidebar with Obsidian's core file explorer
  plus the main window's other left-sidebar tabs, and a right sidebar mirroring the main window's
  right sidebar.
- A ribbon in each new window that mirrors the main window's ribbon buttons, plus a settings button.
- Collapse/expand buttons for each sidebar in the top-left and top-right tab headers, and the
  commands "Toggle left sidebar in this window" and "Toggle right sidebar in this window".
- A numbered badge on the ribbon and a "Window N ·" title prefix so extra windows are easy to tell
  apart from the main window.

### Changed

- New windows use Obsidian's core file explorer instead of the plugin's own tree, so plugin
  decorations, drag and drop and the full file menu work there. The plugin's tree is now only a
  fallback for when the core file explorer is turned off. Windows opened with 0.1.0 switch over
  automatically.

### Fixed

- Iconize icons inside folders now show up in new windows' file explorers.

## [0.1.0] - 2026-12-07

### Added

- "Open new window" command: a pop-out window with its own file explorer, where clicking a file
  opens it in that same window.
- Right-click a file or folder for new note, new folder, rename and delete.

[Unreleased]: https://github.com/Drivera0/obsidian-multi-window/compare/0.2.0...HEAD
[0.2.0]: https://github.com/Drivera0/obsidian-multi-window/compare/0.1.0...0.2.0
[0.1.0]: https://github.com/Drivera0/obsidian-multi-window/releases/tag/0.1.0
