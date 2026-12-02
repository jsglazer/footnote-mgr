import { App } from 'obsidian';
import { EditorView } from '@codemirror/view';
import { Extension } from '@codemirror/state';

// ── Undocumented Obsidian internals — confined to this single module ─────────
// Targeted against Obsidian 1.12.7 (the installed version at build time). If a
// future Obsidian release changes any of these shapes, this is the only file to
// fix. Every access is guarded so a mismatch degrades gracefully instead of
// throwing. Core logic never imports from here.

type AnyCallback = (...args: unknown[]) => unknown;

// Obsidian commands may define any one of these; the built-in save command's
// shape is internal and has varied, so every one present is wrapped.
const CALLBACK_KEYS = [
	'callback',
	'checkCallback',
	'editorCallback',
	'editorCheckCallback',
] as const;
type CallbackKey = (typeof CALLBACK_KEYS)[number];

type InternalCommand = Partial<Record<CallbackKey, AnyCallback>>;

interface CommandsInternals {
	commands?: Record<string, InternalCommand | undefined>;
}

interface RibbonContainer {
	containerEl?: HTMLElement;
}

interface WorkspaceInternals {
	rightRibbon?: RibbonContainer;
	rightSplit?: RibbonContainer;
}

// Obsidian exposes no public "manual save" event. Cmd/Ctrl+S runs the built-in
// `editor:save-file` command, so we wrap whichever of its callbacks exist to run
// our auto tidy pass FIRST — the tidy is a synchronous editor transaction, so
// the save that follows writes the tidied text and the note is left clean.
// The original's return value (possibly a Promise) is passed straight through,
// and a check-callback probe (`checking === true`) never triggers a tidy. A
// tidy error is contained so it can never block the save. The returned unpatch
// restores each callback only if it is still our wrapper, so a later patch by
// another plugin is never clobbered.
export function patchManualSave(app: App, onSave: () => void): () => void {
	const commands = (app as unknown as { commands?: CommandsInternals }).commands;
	const cmd = commands?.commands?.['editor:save-file'];
	if (!cmd) return () => undefined;

	const runTidy = (): void => {
		try {
			onSave();
		} catch (err) {
			console.error('Footnote Manager: tidy on save failed', err);
		}
	};

	const restores: Array<() => void> = [];
	for (const key of CALLBACK_KEYS) {
		const original = cmd[key];
		if (typeof original !== 'function') continue;
		const isCheck = key === 'checkCallback' || key === 'editorCheckCallback';
		const wrapper: AnyCallback = function (this: unknown, ...args: unknown[]) {
			if (!(isCheck && args[0] === true)) runTidy();
			return original.apply(this, args);
		};
		cmd[key] = wrapper;
		restores.push(() => {
			if (cmd[key] === wrapper) cmd[key] = original;
		});
	}
	return () => {
		for (const restore of restores) restore();
	};
}

// True while the CodeMirror view behind an Obsidian editor is in the middle of
// an IME composition. `editor.cm` is internal; absent → false.
export function isEditorComposing(editor: unknown): boolean {
	const cm = (editor as { cm?: { composing?: boolean } } | null)?.cm;
	return cm?.composing === true;
}

// Inject an action button into Obsidian's right ribbon, mirroring the approach
// annotation-manager uses. Tries the internal rightRibbon, then a DOM query,
// then the right split container, and returns a remove function.
export function addRightRibbonButton(
	app: App,
	icon: string,
	label: string,
	onClick: () => void,
	setIcon: (el: HTMLElement, icon: string) => void,
): () => void {
	const internals = app.workspace as unknown as WorkspaceInternals;

	const make = (parent: HTMLElement, cls: string): HTMLElement => {
		const btn = parent.createEl('div', {
			cls,
			attr: { 'aria-label': label, title: label },
		});
		setIcon(btn, icon);
		btn.addEventListener('click', onClick);
		return btn;
	};

	try {
		const rightRibbon = internals.rightRibbon;
		if (rightRibbon?.containerEl) {
			const btn = make(rightRibbon.containerEl, 'side-dock-ribbon-action');
			return () => btn.remove();
		}
	} catch {
		/* fall through */
	}

	try {
		const ribbonEl = activeDocument.querySelector<HTMLElement>('.workspace-ribbon.mod-right');
		if (ribbonEl) {
			const btn = make(ribbonEl, 'side-dock-ribbon-action');
			return () => btn.remove();
		}
	} catch {
		/* fall through */
	}

	try {
		const containerEl = internals.rightSplit?.containerEl;
		if (containerEl) {
			const btn = make(containerEl, 'fm-right-panel-btn');
			return () => btn.remove();
		}
	} catch {
		/* give up */
	}

	return () => undefined;
}

// Reading Mode markup: Obsidian renders each footnote reference as an anchor
// carrying the `footnote-ref` class. The class is the only internal detail, so
// it lives here.
const FOOTNOTE_REF_SELECTOR = 'a.footnote-ref, sup.footnote-ref, .footnote-ref';

// Closest footnote-reference element to a clicked node, or null.
export function closestFootnoteRef(target: EventTarget | null): HTMLElement | null {
	if (!(target instanceof HTMLElement)) return null;
	return target.closest<HTMLElement>(FOOTNOTE_REF_SELECTOR);
}

// The footnote identifier Obsidian rendered onto a reference element, taken
// from (in order) its `data-footnote-id`, its `id`, its link's `href`, or the
// link text — e.g. `fnref-3-1a2b3c4d` / `#fn-3-1a2b3c4d` / `[3]` → `3`. The
// `fn`/`fnref` prefix, a trailing hex hash and a `:N` / `-N` repeat suffix are
// stripped. Null when nothing usable is present (caller falls back to
// position). The exact markup is internal to Obsidian, hence confined here.
export function footnoteRefIdentifier(el: HTMLElement): string | null {
	const link = el.matches('a') ? el : el.querySelector('a');
	const href = link?.getAttribute('href') ?? null;
	const candidates = [
		el.getAttribute('data-footnote-id'),
		el.id || null,
		href && href.startsWith('#') ? href.slice(1) : null,
	];
	for (const c of candidates) {
		const token = parseFootnoteIdToken(c);
		if (token) return token;
	}
	const text = (link ?? el).textContent?.replace(/[[\]\s]/g, '') ?? '';
	return text || null;
}

export function parseFootnoteIdToken(raw: string | null): string | null {
	if (!raw) return null;
	const m = /^fn(?:ref)?[-:]?(.+)$/i.exec(raw);
	if (!m) return null;
	let token = m[1] as string;
	token = token.replace(/:\d+$/, '');
	token = token.replace(/-[0-9a-f]{6,}(?:-\d+)?$/i, '');
	return token || null;
}

// 0-based index of `el` among all footnote-reference anchors inside `root`
// (document order), or -1. Fallback only: lazy section rendering means the
// rendered set can be partial, so the id-based lookup above is preferred.
export function footnoteRefIndexInRoot(el: HTMLElement, root: HTMLElement): number {
	const all = Array.from(root.querySelectorAll<HTMLElement>(FOOTNOTE_REF_SELECTOR));
	return all.indexOf(el);
}

// A Live Preview / Source click: its document offset, the clicked line, and a
// lazy accessor for the whole document (serialised only if actually needed).
export interface EditorClick {
	offset: number;
	lineText: string;
	lineFrom: number;
	docText: () => string;
}

// A CodeMirror 6 extension that reports Live Preview / Source mousedown clicks
// as document offsets. The handler returns true to consume the click (used to
// suppress the native footnote jump when highlighting the sidebar instead).
export function createEditorClickExtension(
	handler: (click: EditorClick, event: MouseEvent) => boolean,
): Extension {
	return EditorView.domEventHandlers({
		mousedown: (event, view) => {
			const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
			if (pos == null) return false;
			const line = view.state.doc.lineAt(pos);
			const consumed = handler(
				{
					offset: pos,
					lineText: line.text,
					lineFrom: line.from,
					docText: () => view.state.doc.toString(),
				},
				event,
			);
			if (consumed) {
				event.preventDefault();
				return true;
			}
			return false;
		},
	});
}
