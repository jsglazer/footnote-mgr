import { describe, it, expect } from 'vitest';
import { applyEdits, computeEdits, TextEdit } from '../src/core/diff';
import { tidyDocument } from '../src/core/tidy';

// Map a caret offset through edits the way CodeMirror does (assoc -1: a caret
// at an insertion point stays before the inserted text).
function mapOffset(pos: number, edits: TextEdit[]): number {
	let delta = 0;
	for (const e of edits) {
		if (e.to <= pos && !(e.from === e.to && e.from === pos))
			delta += e.insert.length - (e.to - e.from);
		else if (e.from < pos) return e.from + delta + e.insert.length; // inside a replaced range
	}
	return pos + delta;
}

describe('computeEdits', () => {
	const cases: Array<[string, string]> = [
		['', ''],
		['', 'abc'],
		['abc', ''],
		['same\ntext', 'same\ntext'],
		['a\nb\nc', 'a\nB\nc'],
		['a\nb\nc\n', 'c\na\nb\n'],
		['x[^10] y[^2]\n\n[^2]: two\n[^10]: ten', 'x[^1] y[^2]\n\n[^1]: ten\n\n[^2]: two\n'],
		['no newline at end', 'no newline at end\n'],
		['a\nb', 'a'],
		['a\nb\nc', 'a'],
		['a', 'a\nb'],
		['a\n', 'a'],
		['x\ny', 'y\nx'],
		['\n\n\n', '\n'],
		['p\n\n[^1]: d\n\nq', 'p\n\nq\n\n[^1]: d\n'],
	];

	it.each(cases)('round-trips %j → %j', (a, b) => {
		const edits = computeEdits(a, b);
		expect(applyEdits(a, edits)).toBe(b);
		for (let i = 1; i < edits.length; i++) {
			expect(edits[i]!.from).toBeGreaterThanOrEqual(edits[i - 1]!.to);
		}
	});

	it('returns no edits for identical text', () => {
		expect(computeEdits('abc', 'abc')).toEqual([]);
	});

	it('turns a re-index into token-sized edits, not a whole-document replace', () => {
		const text =
			'Long prose line one[^3].\nAnother line of text[^1] here.\n\n[^1]: one\n[^3]: three';
		const out = tidyDocument(
			text,
			{ delimiters: '```', consolidate: { target: 'end', headingText: '', headingLevel: 2 } },
			{ reindex: true, consolidate: false },
		).text;
		const edits = computeEdits(text, out);
		expect(applyEdits(text, edits)).toBe(out);
		for (const e of edits) expect(e.to - e.from).toBeLessThanOrEqual(1);
	});

	it('keeps a caret on the same character when a definition above it moves away', () => {
		const text = 'a[^1]\n\n[^1]: one\n\nThe caret is in THIS word.';
		const out = tidyDocument(
			text,
			{ delimiters: '```', consolidate: { target: 'end', headingText: '', headingLevel: 2 } },
			{ reindex: true, consolidate: true },
		).text;
		const caret = text.indexOf('THIS') + 2;
		const mapped = mapOffset(caret, computeEdits(text, out));
		expect(out.slice(mapped - 2, mapped + 2)).toBe('THIS');
	});

	it('keeps a caret after a label that shrinks ([^10] → [^1]) on the same character', () => {
		const labels = Array.from({ length: 10 }, (_, i) => i + 1);
		const refs = labels.map((n) => `[^${11 - n}]`).join(' ');
		const defs = labels.map((n) => `[^${n}]: d${n}`).join('\n');
		const text = `${refs} caretHERE end\n\n${defs}`;
		const out = tidyDocument(
			text,
			{ delimiters: '```', consolidate: { target: 'end', headingText: '', headingLevel: 2 } },
			{ reindex: true, consolidate: false },
		).text;
		const caret = text.indexOf('HERE');
		const mapped = mapOffset(caret, computeEdits(text, out));
		expect(out.slice(mapped, mapped + 4)).toBe('HERE');
	});

	it('falls back to a single trimmed edit for very large rewrites and still round-trips', () => {
		const a = Array.from({ length: 1500 }, (_, i) => `a${i}`).join('\n');
		const b = Array.from({ length: 1500 }, (_, i) => `b${i}`).join('\n');
		const edits = computeEdits(a, b);
		expect(applyEdits(a, edits)).toBe(b);
	});
});

describe('computeEdits — randomized round-trip', () => {
	it('round-trips 500 random line shuffles/edits', () => {
		let seed = 42;
		const rnd = (n: number) => {
			seed = (seed * 1103515245 + 12345) & 0x7fffffff;
			return seed % n;
		};
		const pool = ['', 'a', 'b', '[^1]', '[^1]: x', '   ', 'long line of prose[^2]'];
		for (let t = 0; t < 500; t++) {
			const mk = () =>
				Array.from({ length: rnd(8) }, () => pool[rnd(pool.length)]).join('\n') +
				(rnd(2) ? '\n' : '');
			const a = mk();
			const b = mk();
			expect(applyEdits(a, computeEdits(a, b))).toBe(b);
		}
	});
});
