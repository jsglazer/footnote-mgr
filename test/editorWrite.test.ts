import { describe, it, expect } from 'vitest';
import type { Editor } from 'obsidian';
import { writeMinimalEdits } from '../src/obsidian/editorWrite';
import { tidyDocument, TidyConfig } from '../src/core/tidy';
import { FakeEditor } from './fakes';

const CONFIG: TidyConfig = {
	delimiters: '```\n~~~\n`',
	consolidate: { target: 'end', headingText: 'Footnotes', headingLevel: 2 },
};
const BOTH = { reindex: true, consolidate: true };

// Update001: the write path used to replace the whole document and restore the
// caret by raw offset, so it landed on the wrong character whenever text above
// it moved or a label changed width.
describe('writeMinimalEdits', () => {
	const run = (text: string, marker: string) => {
		const ed = new FakeEditor(text, text.indexOf(marker));
		const out = tidyDocument(text, CONFIG, BOTH).text;
		const n = writeMinimalEdits(ed as unknown as Editor, text, out);
		return { ed, out, n };
	};

	it('produces the tidied text through a single transaction without forcing the selection', () => {
		const text = 'a[^2] b[^1].\n\n[^1]: one\n[^2]: two\n\nTail ^here.';
		const { ed, out, n } = run(text, '^here');
		expect(ed.text).toBe(out);
		expect(n).toBeGreaterThan(0);
		expect(ed.transactions).toHaveLength(1);
		expect(ed.transactions[0]!.selection).toBeUndefined();
	});

	it('keeps the caret on the same character when a definition above it moves away', () => {
		const text = 'Intro[^1].\n\n[^1]: one\n\nI am typing ^here now.';
		const { ed } = run(text, '^here');
		expect(ed.text.slice(ed.caret, ed.caret + 5)).toBe('^here');
	});

	it('keeps the caret on the same character when a label above it shrinks', () => {
		const labels = Array.from({ length: 10 }, (_, i) => 10 - i);
		const text =
			labels.map((n) => `x[^${n}]`).join(' ') +
			' ^here\n\n' +
			labels.map((n) => `[^${n}]: d${n}`).join('\n');
		const { ed } = run(text, '^here');
		expect(ed.text.slice(ed.caret, ed.caret + 5)).toBe('^here');
	});

	it('writes nothing when the text is unchanged', () => {
		const ed = new FakeEditor('same', 2);
		expect(writeMinimalEdits(ed as unknown as Editor, 'same', 'same')).toBe(0);
		expect(ed.transactions).toHaveLength(0);
	});
});
