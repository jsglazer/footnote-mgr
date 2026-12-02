/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MarkdownView } from 'obsidian';
import { FakeEditor, installDomGlobals } from './fakes';

installDomGlobals();
const { default: FootnoteMgrPlugin } = await import('../src/main');

const MESSY = 'a[^2] b[^1].\n\n[^1]: one\n[^2]: two';
const TIDY = 'a[^1] b[^2].\n\n[^1]: two\n\n[^2]: one\n';

function makeView(path: string, text: string, mode = 'source') {
	const editor = new FakeEditor(text, 0);
	const view = Object.assign(Object.create(MarkdownView.prototype), {
		file: { path, extension: 'md' },
		editor,
		getMode: () => mode,
		getViewData: () => editor.getValue(),
	});
	return { view, editor };
}

// A plugin wired to a fake workspace: `active` is what getActiveViewOfType
// returns (null = focus is on the sidebar); `open` are the markdown leaves.
function makePlugin(active: any, open: any[]) {
	const plugin: any = new FootnoteMgrPlugin();
	plugin.app = {
		workspace: {
			getActiveViewOfType: () => active,
			getLeavesOfType: (t: string) => (t === 'markdown' ? open.map((view) => ({ view })) : []),
			getActiveFile: () => null,
		},
	};
	return plugin;
}

// Update001 (Medium): the sidebar Refresh button used getActiveViewOfType,
// which is null while the sidebar has focus, so the tidy silently did nothing.
describe('manual tidy (sidebar Refresh)', () => {
	it('tidies the last active note when the sidebar has focus', async () => {
		const { view, editor } = makeView('n.md', MESSY);
		const plugin = makePlugin(null, [view]);
		plugin.lastActiveMarkdownFile = view.file;
		await plugin.runManualTidy();
		expect(editor.text).toBe(TIDY);
	});

	it('still prefers the active editor when one has focus', async () => {
		const a = makeView('a.md', MESSY);
		const b = makeView('b.md', MESSY);
		const plugin = makePlugin(a.view, [a.view, b.view]);
		plugin.lastActiveMarkdownFile = b.view.file;
		await plugin.runManualTidy();
		expect(a.editor.text).toBe(TIDY);
		expect(b.editor.text).toBe(MESSY);
	});

	it('never mutates a note shown in Reading mode', async () => {
		const { view, editor } = makeView('n.md', MESSY, 'preview');
		const plugin = makePlugin(null, [view]);
		plugin.lastActiveMarkdownFile = view.file;
		await plugin.runManualTidy();
		expect(editor.text).toBe(MESSY);
	});
});

describe('automatic passes (Update001)', () => {
	const autoOn = (plugin: any) => {
		plugin.settings.reindexAuto = true;
		plugin.settings.consolidateAuto = true;
	};

	it('do not touch a background note when the sidebar has focus', () => {
		const { view, editor } = makeView('n.md', MESSY);
		const plugin = makePlugin(null, [view]);
		autoOn(plugin);
		plugin.lastActiveMarkdownFile = view.file;
		plugin.tidyActiveEditor('interval');
		expect(editor.text).toBe(MESSY);
	});

	it('the recurring pass waits until typing has been quiet', () => {
		const { view, editor } = makeView('n.md', MESSY);
		const plugin = makePlugin(view, [view]);
		autoOn(plugin);
		plugin.lastEditAt = Date.now();
		plugin.tidyActiveEditor('interval');
		expect(editor.text).toBe(MESSY);
		plugin.lastEditAt = Date.now() - 10_000;
		plugin.tidyActiveEditor('interval');
		expect(editor.text).toBe(TIDY);
	});

	it('a save pass is not delayed by recent typing', () => {
		const { view, editor } = makeView('n.md', MESSY);
		const plugin = makePlugin(view, [view]);
		autoOn(plugin);
		plugin.lastEditAt = Date.now();
		plugin.tidyActiveEditor('save');
		expect(editor.text).toBe(TIDY);
	});

	it('no automatic pass runs during an IME composition', () => {
		const { view, editor } = makeView('n.md', MESSY);
		(editor as any).cm = { composing: true };
		const plugin = makePlugin(view, [view]);
		autoOn(plugin);
		plugin.tidyActiveEditor('save');
		plugin.tidyActiveEditor('open');
		expect(editor.text).toBe(MESSY);
	});
});

// Update001: the debounced refresh and the file-open pass timer used to
// outlive the plugin, so a pending pass could mutate the note after disable.
describe('onunload', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('cancels the pending file-open pass', () => {
		const { view, editor } = makeView('n.md', MESSY);
		const plugin = makePlugin(view, [view]);
		plugin.settings.reindexAuto = true;
		plugin.settings.consolidateAuto = true;
		plugin.scheduleOpenPass();
		plugin.onunload();
		vi.advanceTimersByTime(1000);
		expect(editor.text).toBe(MESSY);
	});

	it('the file-open pass still runs when the plugin stays loaded', () => {
		const { view, editor } = makeView('n.md', MESSY);
		const plugin = makePlugin(view, [view]);
		plugin.settings.reindexAuto = true;
		plugin.settings.consolidateAuto = true;
		plugin.scheduleOpenPass();
		vi.advanceTimersByTime(1000);
		expect(editor.text).toBe(TIDY);
	});

	it('cancels the debounced sidebar refresh', () => {
		const plugin = makePlugin(null, []);
		const cancel = vi.spyOn(plugin.debouncedRefresh, 'cancel');
		plugin.onunload();
		expect(cancel).toHaveBeenCalled();
	});
});
