# Footnote Manager

[![GitHub release](https://img.shields.io/github/v/release/jsglazer/footnote-mgr?logo=github)](https://github.com/jsglazer/footnote-mgr/releases)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/jsglazer/footnote-mgr/blob/main/LICENSE)
[![Made with Claude](https://img.shields.io/badge/Made_with-Claude-D97756?logo=anthropic)](https://claude.ai)
[![Gemini Flash Antigravity](https://img.shields.io/badge/Gemini%20Flash-Antigravity-4f86f7?logo=google-gemini&logoColor=white)](https://github.com/google-gemini)
[![CI](https://github.com/jsglazer/footnote-mgr/actions/workflows/ci.yml/badge.svg)](https://github.com/jsglazer/footnote-mgr/actions/workflows/ci.yml)
[![CodeQL](https://github.com/jsglazer/footnote-mgr/actions/workflows/codeql.yml/badge.svg)](https://github.com/jsglazer/footnote-mgr/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/jsglazer/footnote-mgr/badge)](https://securityscorecards.dev/viewer/?uri=github.com/jsglazer/footnote-mgr)

An Obsidian plugin that **consolidates**, **re-indexes**, and **navigates** Markdown footnotes — combining the sidebar navigation of _Better Footnote_ with the tidy-up capabilities of _Tidy Footnotes_ in one clean, type-safe plugin.

## Features

### Tidy your footnotes

- **Consolidation** — gather every footnote definition into one place, ordered by first reference. Write them at the **end of the document** or under a **heading you choose** (text + level, e.g. `## Footnotes`). Definitions are relocated **verbatim** — never reformatted or reworded — and only the blank lines around a moved definition are tidied: code blocks, extra blank lines in prose, and every other line of the note are left exactly as written.
- **Re-indexing** — renumber numeric footnotes so they run `1, 2, 3, …` in order of first appearance (e.g. `[^1][^4][^2]` → `[^1][^2][^3]`). Named footnotes (`[^note]`) are left completely untouched.
- Each capability has its **own on/off switch** and its own **manual-vs-automatic** setting, so you can run either one without the other.

### Runs when you want it to

- **Command palette:** _Tidy footnotes in current note_ runs consolidation and re-indexing together.
- **Sidebar Refresh button** does the same, on the note you were last editing (clicking the sidebar doesn't lose your place).
- **Automatic passes** (for capabilities you mark _Automatic_) run on **file open**, on **manual save** (Cmd/Ctrl+S — the tidy runs just before the save, so the saved file includes it), and on a **recurring 2-minute timer** while a note is active. The timer pass waits until you've stopped typing for a few seconds, and no automatic pass runs mid-composition when you're typing with an input method (IME). Obsidian's continuous background autosave never triggers a pass.
- A brief **status-bar indicator** appears only when a pass actually changes the note.

### Safe by design

- Notes with **orphaned references**, **unreferenced definitions**, or **duplicate labels** are **skipped** with a notice, rather than risk silent data loss.
- Every edit goes through a single **Obsidian editor transaction** that changes only the pieces that actually differ (a relabelled reference, a moved definition), so your **cursor stays on the same character** and your **selection, scroll position, and undo history** are preserved.
- All footnote parsing, re-indexing, and consolidation logic lives in a **pure, dependency-free core** (`src/core/`) with **zero Obsidian imports** and no external Markdown parser — and is covered by headless unit tests.

### Configurable exclusions

Footnotes inside excluded regions are ignored, so example syntax in code is never renumbered or moved. The exclusion list is **fully user-configurable** — one delimiter pair per line:

````
```          ← backtick code fences (default)
~~~          ← tilde code fences (default)
`            ← inline code (default)
$$           ← display math
$            ← inline math
<!-- -->     ← HTML comments (an open/close pair)
````

A single token is a symmetric delimiter; two tokens are an open/close pair. Code fences (```` ``` ````, `~~~`) only count at the **start of a line**, so a stray ```` ``` ```` in prose can't hide the rest of the note, and a single `` ` `` follows standard Markdown inline-code rules. If you were using the original ```` ``` ````-only default, it is upgraded to the new default automatically; a customised list is left alone.

### Footnote sidebar

A right-panel list of the current note's footnotes:

- **Click the number** to jump to the reference (index entry) in the document — the caret is placed at the reference, without selecting the surrounding text.
- **Click the body** to jump to the definition, placing the caret at the start of the definition text.
- **Full** — expand every footnote to its complete text (otherwise each is truncated to a configurable number of lines).
- **Idx** — clicking a footnote reference in the document (Live Preview, Source, or Reading mode) highlights the matching footnote in the sidebar, and the highlight stays put while you keep editing. Highlight colors are configurable for **light and dark themes** independently.

## Settings

| Group | Options |
| --- | --- |
| **Re-indexing** | Enable · Automatic |
| **Consolidation** | Enable · Automatic · Destination (end of document / heading) · Heading text · Heading level |
| **Parser exclusions** | Delimiter-pair list |
| **Sidebar** | Max lines per footnote · Show full by default · Highlight on index click |
| **Highlight colors** | Light/Dark × Fr/Bg color pickers |

## Installation

Until the plugin is in the Community Plugins directory, install manually:

1. Copy `main.js`, `manifest.json`, and `styles.css` into your vault's `.obsidian/plugins/footnote-mgr/` folder.
2. Reload Obsidian and enable **Footnote Manager** in **Settings → Community plugins**.

## Development

```bash
npm install
npm run build      # type-check + bundle to main.js
npm test           # headless Vitest tests (pure core + shell, with an Obsidian stub)
npm run lint       # ESLint (typescript-eslint + obsidianmd)
```

The pure engine under `src/core/` imports nothing from Obsidian and is exercised entirely by `test/`; the shell's critical paths (tidy targeting, the save hook, the write path, the sidebar) are tested against a small Obsidian stub and fakes. The Obsidian shell (`src/main.ts`, `src/sidebar.ts`, `src/settings.ts`) wires it to the app, and every use of an undocumented Obsidian internal is confined to `src/obsidian/adapter.ts`.

## License

[MIT](LICENSE) © Josh Glazer
