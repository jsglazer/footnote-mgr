/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from 'vitest';
import { FakeEl, installDomGlobals } from './fakes';
import { defaultSettings } from '../src/settings';
import { sidebarEntriesFor } from '../src/core/sidebarModel';
import { parseDelimiters } from '../src/core/delimiters';

installDomGlobals();
const { FootnoteSidebarView } = await import('../src/sidebar');

function makeSidebar(initialText: string) {
	const state = { path: 'a.md', text: initialText };
	const plugin: any = {
		settings: defaultSettings(),
		showFull: false,
		idxHighlight: true,
		getActiveMarkdownFile: () => ({ path: state.path }),
		getSidebarEntries: () => sidebarEntriesFor(state.text, parseDelimiters('```')),
		runManualTidy: async () => undefined,
		toggleShowFull: () => undefined,
		toggleIdx: () => undefined,
		jumpToOffset: async () => undefined,
	};
	const view: any = new FootnoteSidebarView({} as any, plugin);
	view.contentEl = new FakeEl();
	const rows = () => (view.contentEl as FakeEl).findAll((e) => e.hasClass('fm-row'));
	const row = (label: string) => rows().find((r) => r.dataset.label === label);
	return { view, state, row };
}

// Update001: render() cleared the rows but not `highlighted`, so an Idx
// highlight vanished on the next debounced refresh (any keystroke).
describe('FootnoteSidebarView highlight', () => {
	const TEXT = 'a[^1] b[^2].\n\n[^1]: one\n[^2]: two';

	it('renders into contentEl', () => {
		const { view } = makeSidebar(TEXT);
		view.render();
		expect((view.contentEl as FakeEl).hasClass('fm-sidebar')).toBe(true);
	});

	it('keeps the highlight across a re-render of the same note, without re-scrolling', () => {
		const { view, row } = makeSidebar(TEXT);
		view.render();
		view.highlight('2');
		expect(row('2')!.hasClass('fm-row-highlight')).toBe(true);
		expect(row('2')!.scrolled).toBe(1);

		view.render(); // e.g. after a keystroke
		expect(row('2')!.hasClass('fm-row-highlight')).toBe(true);
		expect(row('2')!.scrolled).toBe(0); // fresh row, not scrolled again
		expect(view.highlightedLabel).toBe('2');
	});

	it('drops the highlight when the row no longer exists', () => {
		const { view, state } = makeSidebar(TEXT);
		view.render();
		view.highlight('2');
		state.text = 'a[^1].\n\n[^1]: one';
		view.render();
		expect(view.highlightedLabel).toBeNull();
	});

	it('drops the highlight when switching to another note', () => {
		const { view, state, row } = makeSidebar(TEXT);
		view.render();
		view.highlight('1');
		state.path = 'b.md';
		view.render();
		expect(row('1')!.hasClass('fm-row-highlight')).toBe(false);
		expect(view.highlightedLabel).toBeNull();
	});
});
