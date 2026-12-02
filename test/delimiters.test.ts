import { describe, it, expect } from 'vitest';
import { parseDelimiters, buildMasks, isMasked } from '../src/core/delimiters';

describe('parseDelimiters', () => {
	it('reads symmetric single-token lines and asymmetric two-token lines', () => {
		const pairs = parseDelimiters('```\n$$\n$\n<!-- -->\n');
		expect(pairs).toEqual([
			{ open: '```', close: '```' },
			{ open: '$$', close: '$$' },
			{ open: '$', close: '$' },
			{ open: '<!--', close: '-->' },
		]);
	});

	it('ignores blank lines and surrounding whitespace', () => {
		expect(parseDelimiters('\n  ```  \n\n')).toEqual([{ open: '```', close: '```' }]);
	});
});

describe('buildMasks / isMasked', () => {
	it('masks a fenced code block so its content is excluded', () => {
		const text = 'a\n```\n[^1]\n```\nb';
		const masks = buildMasks(text, parseDelimiters('```'));
		expect(masks).toHaveLength(1);
		const fnIdx = text.indexOf('[^1]');
		expect(isMasked(fnIdx, masks)).toBe(true);
		expect(isMasked(0, masks)).toBe(false);
	});

	it('lets the longest opener win ($$ before $)', () => {
		const text = '$$ x^2 $$ and $y$';
		const masks = buildMasks(text, parseDelimiters('$$\n$'));
		// The $$…$$ block and the $…$ inline span are both masked, separately.
		expect(masks).toHaveLength(2);
		expect(isMasked(text.indexOf('x^2'), masks)).toBe(true);
		expect(isMasked(text.indexOf('y'), masks)).toBe(true);
	});

	it('masks to end of document for an unterminated opener', () => {
		const text = 'ok\n```\nunclosed [^1]';
		const masks = buildMasks(text, parseDelimiters('```'));
		expect(masks).toHaveLength(1);
		expect(masks[0]!.end).toBe(text.length);
	});

	it('returns nothing when no delimiters are configured', () => {
		expect(buildMasks('```[^1]```', [])).toEqual([]);
	});
});

describe('buildMasks — fences and code spans (Update001)', () => {
	const DEFAULTS = parseDelimiters('```\n~~~\n`');

	it('only opens a ``` fence at the start of a line', () => {
		// The inline ``` in prose must not swallow the real footnote after it.
		const text = 'Type ``` to start a fence. Real[^1].\n\nMore.';
		const masks = buildMasks(text, parseDelimiters('```'));
		expect(isMasked(text.indexOf('[^1]'), masks)).toBe(false);
	});

	it('allows up to three spaces before a fence and closes only at a line-start fence', () => {
		const text = '   ```\ncode ``` still code [^1]\n```\nafter[^2]';
		const masks = buildMasks(text, parseDelimiters('```'));
		expect(isMasked(text.indexOf('[^1]'), masks)).toBe(true);
		expect(isMasked(text.indexOf('[^2]'), masks)).toBe(false);
	});

	it('masks ~~~ fences', () => {
		const text = '~~~\n[^3]: fake\n~~~\nok';
		const masks = buildMasks(text, DEFAULTS);
		expect(isMasked(text.indexOf('[^3]'), masks)).toBe(true);
		expect(isMasked(text.indexOf('ok'), masks)).toBe(false);
	});

	it('masks inline code spans, matching backtick runs of equal length', () => {
		const text = 'a `[^1]` b ``x ` [^2]`` c [^3]';
		const masks = buildMasks(text, DEFAULTS);
		expect(isMasked(text.indexOf('[^1]'), masks)).toBe(true);
		expect(isMasked(text.indexOf('[^2]'), masks)).toBe(true);
		expect(isMasked(text.indexOf('[^3]'), masks)).toBe(false);
	});

	it('treats an unmatched backtick as literal (no mask to end of document)', () => {
		const text = "it's a ` tick [^1]\n\nnext para `x`";
		const masks = buildMasks(text, DEFAULTS);
		expect(isMasked(text.indexOf('[^1]'), masks)).toBe(false);
	});

	it('does not let a code span cross a blank line', () => {
		const text = 'open ` [^1]\n\nclose ` [^2]';
		const masks = buildMasks(text, DEFAULTS);
		expect(isMasked(text.indexOf('[^1]'), masks)).toBe(false);
		expect(isMasked(text.indexOf('[^2]'), masks)).toBe(false);
	});

	it('mid-line ``` with inline code configured is a 3-backtick code span', () => {
		const text = 'x ```[^1]``` y [^2]';
		const masks = buildMasks(text, DEFAULTS);
		expect(isMasked(text.indexOf('[^1]'), masks)).toBe(true);
		expect(isMasked(text.indexOf('[^2]'), masks)).toBe(false);
	});
});

describe('isMasked — binary search agrees with a linear scan', () => {
	it('matches for every offset across many masks', () => {
		const text = Array.from({ length: 40 }, (_, i) => `w${i} \`c${i}\``).join(' ');
		const masks = buildMasks(text, parseDelimiters('`'));
		expect(masks.length).toBe(40);
		for (let o = 0; o <= text.length; o++) {
			const linear = masks.some((m) => o >= m.start && o < m.end);
			expect(isMasked(o, masks)).toBe(linear);
		}
	});
});
