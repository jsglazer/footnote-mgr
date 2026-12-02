import { describe, it, expect } from 'vitest';
import { consolidateDocument, ConsolidateConfig } from '../src/core/consolidate';
import { parseDelimiters } from '../src/core/delimiters';

const CODE = parseDelimiters('```');
const END: ConsolidateConfig = { target: 'end', headingText: 'Footnotes', headingLevel: 2 };
const HEADING: ConsolidateConfig = { target: 'heading', headingText: 'Footnotes', headingLevel: 2 };

describe('consolidateDocument — end of document', () => {
	it('gathers scattered definitions at the end, ordered by first reference', () => {
		const text = 'Para one.[^1]\n\n[^1]: def one\n\nPara two.[^2]\n\n[^2]: def two';
		const { text: out, changed } = consolidateDocument(text, CODE, END);
		expect(changed).toBe(true);
		expect(out).toBe('Para one.[^1]\n\nPara two.[^2]\n\n[^1]: def one\n\n[^2]: def two\n');
	});

	it('orders by first reference appearance, not definition order', () => {
		const text = 'a[^2] b[^1].\n\n[^1]: one\n[^2]: two';
		const { text: out } = consolidateDocument(text, CODE, END);
		expect(out).toBe('a[^2] b[^1].\n\n[^2]: two\n\n[^1]: one\n');
	});

	it('relocates multi-paragraph definitions verbatim', () => {
		const text = 'x[^1]\n\n[^1]: first\n    continued\n\ny[^2]\n\n[^2]: second';
		const { text: out } = consolidateDocument(text, CODE, END);
		expect(out).toBe('x[^1]\n\ny[^2]\n\n[^1]: first\n    continued\n\n[^2]: second\n');
	});

	it('is idempotent (running twice yields the same document)', () => {
		const text = 'a[^2] b[^1].\n\n[^1]: one\n[^2]: two';
		const once = consolidateDocument(text, CODE, END).text;
		const twice = consolidateDocument(once, CODE, END);
		expect(twice.text).toBe(once);
		expect(twice.changed).toBe(false);
	});
});

describe('consolidateDocument — under a heading', () => {
	it('places definitions under an existing heading section', () => {
		const text = 'Body[^1] more[^2].\n\n## Footnotes\n\n[^2]: two\n[^1]: one';
		const { text: out } = consolidateDocument(text, CODE, HEADING);
		expect(out).toBe('Body[^1] more[^2].\n\n## Footnotes\n\n[^1]: one\n\n[^2]: two\n');
	});

	it('creates the heading at the end when it is absent', () => {
		const text = 'Body[^1].\n\n[^1]: one';
		const { text: out } = consolidateDocument(text, CODE, HEADING);
		expect(out).toBe('Body[^1].\n\n## Footnotes\n\n[^1]: one\n');
	});

	it('is idempotent under a heading', () => {
		const text = 'Body[^1] more[^2].\n\n## Footnotes\n\n[^2]: two\n[^1]: one';
		const once = consolidateDocument(text, CODE, HEADING).text;
		const twice = consolidateDocument(once, CODE, HEADING);
		expect(twice.text).toBe(once);
		expect(twice.changed).toBe(false);
	});

	it('stops the heading section at the next same-or-higher heading', () => {
		const text = 'B[^1].\n\n## Footnotes\n\n[^1]: one\n\n## After\n\ntail';
		const { text: out } = consolidateDocument(text, CODE, HEADING);
		expect(out).toBe('B[^1].\n\n## Footnotes\n\n[^1]: one\n\n## After\n\ntail\n');
	});
});

describe('consolidateDocument — safety', () => {
	it('refuses to consolidate an invalid footnote set', () => {
		const text = 'a[^1] b[^2].\n\n[^1]: one'; // [^2] orphaned
		expect(consolidateDocument(text, CODE, END).changed).toBe(false);
	});

	it('does nothing when there are no definitions', () => {
		expect(consolidateDocument('plain text', CODE, END).changed).toBe(false);
	});
});

// Update001 regression: consolidation used to collapse every blank-line run in
// the whole note (normalizeBlankLines), silently rewriting fenced code.
describe('consolidateDocument — preserves non-footnote content (Update001)', () => {
	const DEFAULTS = parseDelimiters('```\n~~~\n`');

	it('keeps consecutive blank lines inside a fenced code block byte-for-byte', () => {
		const code = '```python\na = 1\n\n\nb = 2\n```';
		const text = `Intro[^1].\n\n[^1]: one\n\n${code}\n\nMore[^2].\n\n[^2]: two`;
		const { text: out } = consolidateDocument(text, CODE, END);
		expect(out).toContain(code);
		expect(out).toBe(`Intro[^1].\n\n${code}\n\nMore[^2].\n\n[^1]: one\n\n[^2]: two\n`);
	});

	it('keeps blank lines inside a ~~~ fence with the default exclusions', () => {
		const code = '~~~\nx\n\n\n\ny\n~~~';
		const text = `A[^1].\n\n${code}\n\n[^1]: one\n\nB.`;
		const { text: out } = consolidateDocument(text, DEFAULTS, END);
		expect(out).toContain(code);
	});

	it('leaves double blank lines in prose alone when they do not border a definition', () => {
		const text = 'Para one[^1].\n\n\nPara two.\n\n[^1]: one\n';
		const { text: out, changed } = consolidateDocument(text, CODE, END);
		expect(out).toBe(text);
		expect(changed).toBe(false);
	});

	it('does not touch leading blank lines or whitespace-only lines away from definitions', () => {
		const text = '\n\nTitle\n   \nBody[^1].\n\n[^1]: one\n';
		const { text: out } = consolidateDocument(text, CODE, END);
		expect(out).toBe(text);
	});

	it('only collapses the blank lines that border a removed definition', () => {
		const text = 'a[^1]\n\n\n[^1]: one\n\n\nb\n\n\nc';
		const { text: out } = consolidateDocument(text, CODE, END);
		expect(out).toBe('a[^1]\n\nb\n\n\nc\n\n[^1]: one\n');
	});

	it('is still idempotent after preserving content', () => {
		const text = '```\nq\n\n\nr\n```\n\nx[^2] y[^1]\n\n\n\n[^1]: one\n[^2]: two\n\n\nz';
		const once = consolidateDocument(text, CODE, END).text;
		expect(consolidateDocument(once, CODE, END).changed).toBe(false);
		const h = consolidateDocument(text, CODE, HEADING).text;
		expect(consolidateDocument(h, CODE, HEADING).changed).toBe(false);
	});
});
