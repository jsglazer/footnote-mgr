import { describe, it, expect } from 'vitest';
import { lineStartOffsets, offsetToLine } from '../src/core/lines';

// Update001: offsetToLine became a binary search; it must agree with the
// straightforward definition at every offset, including line boundaries.
describe('offsetToLine', () => {
	it('returns the line containing each offset', () => {
		const text = 'ab\n\ncde\nf\n\n';
		const starts = lineStartOffsets(text);
		const expected = (o: number) => text.slice(0, o).split('\n').length - 1;
		for (let o = 0; o <= text.length; o++) expect(offsetToLine(o, starts)).toBe(expected(o));
	});

	it('handles a single-line document', () => {
		expect(offsetToLine(0, [0])).toBe(0);
		expect(offsetToLine(5, [0])).toBe(0);
	});
});
