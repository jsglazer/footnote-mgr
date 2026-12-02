import { describe, it, expect } from 'vitest';
import { sidebarEntriesFor } from '../src/core/sidebarModel';
import { parseDelimiters } from '../src/core/delimiters';

const CODE = parseDelimiters('```');

describe('buildSidebarEntries', () => {
	it('lists footnotes in first-appearance order with ref and def offsets', () => {
		const text = 'a[^2] b[^1].\n\n[^1]: one\n[^2]: two';
		const entries = sidebarEntriesFor(text, CODE);
		expect(entries.map((e) => e.label)).toEqual(['2', '1']);
		expect(entries[0]!.content).toBe('two');
		expect(entries[0]!.firstRefOffset).toBe(text.indexOf('[^2]'));
		expect(entries[0]!.defOffset).toBe(text.indexOf('[^2]: two'));
	});

	it('still lists a reference with no definition (orphan tolerated)', () => {
		const text = 'a[^1] b[^2].\n\n[^1]: one';
		const entries = sidebarEntriesFor(text, CODE);
		const orphan = entries.find((e) => e.label === '2')!;
		expect(orphan.defOffset).toBeNull();
		expect(orphan.content).toBe('');
	});

	it('still lists an unreferenced definition', () => {
		const text = 'a[^1].\n\n[^1]: one\n[^2]: never cited';
		const entries = sidebarEntriesFor(text, CODE);
		const un = entries.find((e) => e.label === '2')!;
		expect(un.firstRefOffset).toBeNull();
		expect(un.content).toBe('never cited');
	});
});

import { refLabelAtClick, refLabelAtOffset, refLabelForRenderedId } from '../src/core/sidebarModel';

// Update001: clicks scan only the clicked line; the whole document is read
// only when a token is under the click and exclusions must be checked.
describe('refLabelAtClick', () => {
	const DEFAULTS = parseDelimiters('```\n~~~\n`');
	const lineOf = (text: string, offset: number) => {
		const from = text.lastIndexOf('\n', offset - 1) + 1;
		const nl = text.indexOf('\n', offset);
		return { from, line: text.slice(from, nl === -1 ? text.length : nl) };
	};
	const click = (text: string, offset: number, pairs = DEFAULTS) => {
		let docReads = 0;
		const { from, line } = lineOf(text, offset);
		const label = refLabelAtClick(line, from, offset, pairs, () => {
			docReads++;
			return text;
		});
		return { label, docReads };
	};

	it('agrees with the full-parse refLabelAtOffset at every offset', () => {
		const text = 'p[^a] q[^2]\n\n```\n[^x]\n```\n`[^y]` r[^3]\n[^2]: two [^a]\n[^a]: a\n[^3]: c';
		for (let o = 0; o <= text.length; o++) {
			expect(click(text, o).label).toBe(refLabelAtOffset(text, DEFAULTS, o));
		}
	});

	it('does not read the whole document when no token is under the click', () => {
		const text = 'plain words here[^1]\n\n[^1]: d';
		expect(click(text, 2)).toEqual({ label: null, docReads: 0 });
		expect(click(text, text.indexOf('[^1]') + 1).label).toBe('1');
	});

	it('ignores a definition head and masked tokens', () => {
		const text = 'x[^1]\n\n```\n[^1]\n```\n[^1]: d';
		expect(click(text, text.lastIndexOf('[^1]') + 1).label).toBeNull();
		expect(click(text, text.indexOf('```\n[^1]') + 5).label).toBeNull();
	});
});

// Update001: Reading-mode highlight resolves the rendered identifier rather
// than the element's position among (possibly lazily) rendered references.
describe('refLabelForRenderedId', () => {
	const text = 'a[^note] b[^7] c[^note] d[^2]\n\n[^note]: n\n[^7]: s\n[^2]: t';

	it('maps a numeric token to the Nth distinct footnote in first-reference order', () => {
		expect(refLabelForRenderedId(text, CODE, '1')).toBe('note');
		expect(refLabelForRenderedId(text, CODE, '2')).toBe('7');
		expect(refLabelForRenderedId(text, CODE, '3')).toBe('2');
	});

	it('maps a non-numeric token that is a label to itself', () => {
		expect(refLabelForRenderedId(text, CODE, 'note')).toBe('note');
	});

	it('returns null for an unknown token', () => {
		expect(refLabelForRenderedId(text, CODE, 'zzz')).toBeNull();
		expect(refLabelForRenderedId(text, CODE, '9')).toBeNull();
	});
});
