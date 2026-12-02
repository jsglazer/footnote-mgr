import { MarkdownView, Notice, Plugin, TFile, WorkspaceLeaf, debounce, setIcon } from 'obsidian';
import {
	FootnoteMgrSettings,
	FootnoteMgrSettingTab,
	defaultSettings,
	migrateSettings,
	toTidyConfig,
} from './settings';
import { FootnoteSidebarView, SIDEBAR_VIEW_TYPE } from './sidebar';
import { parseDelimiters } from './core/delimiters';
import { tidyDocument } from './core/tidy';
import { describeIssues } from './core/validate';
import {
	SidebarEntry,
	sidebarEntriesFor,
	refLabelAtClick,
	refLabelByIndex,
	refLabelForRenderedId,
} from './core/sidebarModel';
import {
	addRightRibbonButton,
	closestFootnoteRef,
	createEditorClickExtension,
	footnoteRefIdentifier,
	footnoteRefIndexInRoot,
	isEditorComposing,
	patchManualSave,
	EditorClick,
} from './obsidian/adapter';
import { writeMinimalEdits } from './obsidian/editorWrite';

const AUTO_INTERVAL_MS = 2 * 60 * 1000; // recurring 2-minute auto pass
const STATUS_CLEAR_MS = 4000;
const OPEN_PASS_DELAY_MS = 50;
// The recurring auto pass waits until the user has stopped typing this long.
const TYPING_QUIET_MS = 3000;

// What started a tidy pass. Everything but 'manual' is an automatic pass that
// only runs the capabilities whose Automatic switch is on.
export type TidyTrigger = 'manual' | 'open' | 'save' | 'interval';

export default class FootnoteMgrPlugin extends Plugin {
	settings: FootnoteMgrSettings = defaultSettings();

	// Runtime mirrors of the two sidebar toggle buttons (persisted to settings).
	showFull = false;
	idxHighlight = true;

	private statusBarEl: HTMLElement | null = null;
	private statusTimer = 0;
	private openPassTimer = 0;
	private lastEditAt = 0;
	private lastActiveMarkdownFile: TFile | null = null;
	private cleanups: Array<() => void> = [];
	private debouncedRefresh = debounce(() => this._refreshSidebar(), 200, true);

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addSettingTab(new FootnoteMgrSettingTab(this.app, this));
		this.registerView(SIDEBAR_VIEW_TYPE, (leaf) => new FootnoteSidebarView(leaf, this));

		this.statusBarEl = this.addStatusBarItem();
		this.statusBarEl.addClass('fm-status');

		this.addCommand({
			id: 'tidy-footnotes',
			name: 'Tidy footnotes in current note',
			callback: () => void this.runManualTidy(),
		});

		this.addCommand({
			id: 'show-footnote-sidebar',
			name: 'Show footnote sidebar',
			callback: () => void this.revealSidebar(),
		});

		this.addRibbonIcon('list-ordered', 'Footnote Manager: show footnotes', () => {
			void this.revealSidebar();
		});

		// Live Preview / Source clicks → sidebar highlight (never mutates the doc).
		this.registerEditorExtension(
			createEditorClickExtension((click, event) => this.onEditorClick(click, event)),
		);

		// Reading Mode clicks on a footnote reference → sidebar highlight.
		this.registerDomEvent(activeDocument, 'click', (evt) => this.onReadingClick(evt));

		// Keep the sidebar in sync with edits and file switches.
		this.registerEvent(
			this.app.workspace.on('editor-change', () => {
				this.lastEditAt = Date.now();
				this.debouncedRefresh();
			}),
		);
		this.registerEvent(
			this.app.workspace.on('file-open', (file) => {
				this.updateLastActiveMarkdownFile(file);
				this._refreshSidebar();
				this.scheduleOpenPass();
			}),
		);

		// Manual save (Cmd/Ctrl+S) → auto pass. Uses an internal-command wrap
		// confined to the adapter; unpatched on unload.
		const unpatch = patchManualSave(this.app, () => this.tidyActiveEditor('save'));
		this.cleanups.push(unpatch);

		// Recurring 2-minute auto pass while a note is active.
		this.registerInterval(
			window.setInterval(() => this.tidyActiveEditor('interval'), AUTO_INTERVAL_MS),
		);

		this.app.workspace.onLayoutReady(() => {
			this.updateLastActiveMarkdownFile(this.app.workspace.getActiveFile());

			const button = addRightRibbonButton(
				this.app,
				'list-ordered',
				'Footnote Manager: show footnotes',
				() => void this.revealSidebar(),
				setIcon,
			);
			this.cleanups.push(button);

			if (this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE).length === 0) {
				const leaf = this.app.workspace.getRightLeaf(false);
				if (leaf) void leaf.setViewState({ type: SIDEBAR_VIEW_TYPE });
			}
			this._refreshSidebar();
		});
	}

	onunload(): void {
		for (const fn of this.cleanups) {
			try {
				fn();
			} catch {
				/* best-effort teardown */
			}
		}
		this.cleanups = [];
		// No timer may fire into a disabled plugin (a pending open pass could
		// otherwise still mutate the note).
		this.debouncedRefresh.cancel();
		window.clearTimeout(this.openPassTimer);
		window.clearTimeout(this.statusTimer);
	}

	// Auto pass shortly after a file opens (only capabilities set to Automatic).
	// A newer open supersedes a pending one; onunload cancels it.
	private scheduleOpenPass(): void {
		window.clearTimeout(this.openPassTimer);
		this.openPassTimer = window.setTimeout(() => this.tidyActiveEditor('open'), OPEN_PASS_DELAY_MS);
	}

	async loadSettings(): Promise<void> {
		this.settings = migrateSettings(await this.loadData());
		this.showFull = this.settings.showFullByDefault;
		this.idxHighlight = this.settings.idxHighlightEnabled;
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	// ── Active-file helpers ────────────────────────────────────────────────────

	private updateLastActiveMarkdownFile(file: TFile | null): void {
		if (file && file.extension === 'md') this.lastActiveMarkdownFile = file;
	}

	getActiveMarkdownFile(): TFile | null {
		const active = this.app.workspace.getActiveFile();
		return active && active.extension === 'md' ? active : this.lastActiveMarkdownFile;
	}

	// Current text of the active markdown note, or the last active one when focus
	// is on the sidebar. Read from the live editor buffer so the sidebar reflects
	// unsaved edits.
	private activeDocText(): string | null {
		return this.targetMarkdownView()?.getViewData() ?? null;
	}

	// The active MarkdownView, or — when focus is elsewhere (e.g. the sidebar,
	// whose Refresh button takes focus when clicked) — the open view of the last
	// active markdown note. Shared by the sidebar and manual tidy so both act on
	// the same note.
	private targetMarkdownView(): MarkdownView | null {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (view) return view;

		const file = this.lastActiveMarkdownFile;
		if (!file) return null;
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path) {
				return leaf.view;
			}
		}
		return null;
	}

	getSidebarEntries(): SidebarEntry[] {
		const text = this.activeDocText();
		if (text === null) return [];
		return sidebarEntriesFor(text, parseDelimiters(this.settings.excludedDelimiters));
	}

	// ── Sidebar plumbing ───────────────────────────────────────────────────────

	private getSidebarView(): FootnoteSidebarView | null {
		for (const leaf of this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)) {
			if (leaf.view instanceof FootnoteSidebarView) return leaf.view;
		}
		return null;
	}

	refreshSidebar(): void {
		this.debouncedRefresh();
	}

	private _refreshSidebar(): void {
		this.getSidebarView()?.render();
	}

	private async revealSidebar(): Promise<void> {
		const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
		if (existing.length && existing[0]) {
			await this.app.workspace.revealLeaf(existing[0]);
			return;
		}
		const leaf = this.app.workspace.getRightLeaf(false);
		if (leaf) {
			await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE });
			await this.app.workspace.revealLeaf(leaf);
		}
	}

	toggleShowFull(): void {
		this.showFull = !this.showFull;
		this.settings.showFullByDefault = this.showFull;
		void this.saveSettings();
		this._refreshSidebar();
	}

	toggleIdx(): void {
		this.idxHighlight = !this.idxHighlight;
		this.settings.idxHighlightEnabled = this.idxHighlight;
		void this.saveSettings();
		this._refreshSidebar();
	}

	// ── Navigation ─────────────────────────────────────────────────────────────

	async jumpToOffset(offset: number): Promise<void> {
		const file = this.getActiveMarkdownFile();
		if (!file) return;

		const existing = this.app.workspace
			.getLeavesOfType('markdown')
			.find((l) => l.view instanceof MarkdownView && l.view.file?.path === file.path);

		let leaf: WorkspaceLeaf;
		if (existing) {
			leaf = existing;
			await this.app.workspace.revealLeaf(leaf);
		} else {
			leaf = this.app.workspace.getLeaf(false);
			await leaf.openFile(file);
		}

		await new Promise<void>((r) => window.setTimeout(r, 50));

		const view = leaf.view;
		if (view instanceof MarkdownView) {
			const editor = view.editor;
			const pos = editor.offsetToPos(offset);
			// Place the caret at the exact target (the reference ID, or the start of
			// the definition text) without selecting or line-highlighting anything.
			// setEphemeralState({ line }) would flash-highlight the whole line, which
			// reads as selecting the subject text — so we scroll manually instead.
			editor.setCursor(pos);
			editor.scrollIntoView({ from: pos, to: pos }, true);
			editor.focus();
		}
	}

	// ── Index-click → sidebar highlight ────────────────────────────────────────

	private onEditorClick(click: EditorClick, _event: MouseEvent): boolean {
		if (!this.idxHighlight) return false;
		const label = refLabelAtClick(
			click.lineText,
			click.lineFrom,
			click.offset,
			parseDelimiters(this.settings.excludedDelimiters),
			click.docText,
		);
		if (label) this.getSidebarView()?.highlight(label);
		// Additive: never consume the click, so normal editor behavior is intact.
		return false;
	}

	private onReadingClick(evt: MouseEvent): void {
		if (!this.idxHighlight) return;
		const el = closestFootnoteRef(evt.target);
		if (!el) return;

		const text = this.activeDocText();
		if (text === null) return;
		const pairs = parseDelimiters(this.settings.excludedDelimiters);

		// Prefer the identifier Obsidian rendered onto the element; fall back to
		// the element's position among the rendered references.
		const token = footnoteRefIdentifier(el);
		let label = token ? refLabelForRenderedId(text, pairs, token) : null;
		if (!label) {
			const root = el.closest<HTMLElement>('.markdown-preview-view') ?? activeDocument.body;
			const index = footnoteRefIndexInRoot(el, root);
			if (index >= 0) label = refLabelByIndex(text, pairs, index);
		}
		if (label) this.getSidebarView()?.highlight(label);
	}

	// ── Tidy execution ─────────────────────────────────────────────────────────

	// Manual invocation (command palette / sidebar refresh button): runs every
	// enabled capability regardless of its manual-vs-automatic setting.
	async runManualTidy(): Promise<void> {
		this.tidyActiveEditor('manual');
		this._refreshSidebar();
	}

	// Runs a tidy pass. A manual pass targets the active markdown editor or, when
	// the sidebar has focus, the last active note (targetMarkdownView); automatic
	// passes only ever touch the active editor. Automatic passes never run during
	// an IME composition, and the recurring pass also waits until typing has been
	// quiet for TYPING_QUIET_MS. Reading Mode is never mutated; edits go through
	// one editor transaction of minimal changes so the caret and undo survive.
	private tidyActiveEditor(trigger: TidyTrigger): void {
		const auto = trigger !== 'manual';
		const view = auto
			? this.app.workspace.getActiveViewOfType(MarkdownView)
			: this.targetMarkdownView();
		if (!view || view.getMode() === 'preview') return;
		if (auto && isEditorComposing(view.editor)) return;
		if (trigger === 'interval' && Date.now() - this.lastEditAt < TYPING_QUIET_MS) return;

		const options = auto
			? {
					reindex: this.settings.reindexEnabled && this.settings.reindexAuto,
					consolidate: this.settings.consolidateEnabled && this.settings.consolidateAuto,
				}
			: {
					reindex: this.settings.reindexEnabled,
					consolidate: this.settings.consolidateEnabled,
				};
		if (!options.reindex && !options.consolidate) return;

		const editor = view.editor;
		const oldText = editor.getValue();
		const result = tidyDocument(oldText, toTidyConfig(this.settings), options);

		if (result.skipped) {
			// Only surface the skip Notice for explicit/manual runs to avoid noise
			// on every automatic pass.
			if (!auto) new Notice(`Footnote Manager: skipped — ${describeIssues(result.issues)}`);
			return;
		}
		if (!result.changed) {
			this.debouncedRefresh();
			return;
		}

		writeMinimalEdits(editor, oldText, result.text);
		this.flashStatus();
		this.debouncedRefresh();
	}

	private flashStatus(message = 'Footnotes tidied'): void {
		if (!this.statusBarEl) return;
		this.statusBarEl.setText(message);
		window.clearTimeout(this.statusTimer);
		this.statusTimer = window.setTimeout(() => this.statusBarEl?.setText(''), STATUS_CLEAR_MS);
	}
}
