import { DelimiterPair, MaskRange } from './types';

// Parse the user-configured exclusion list into delimiter pairs. One pair per
// non-blank line. A line with a single whitespace-delimited token is a
// symmetric delimiter (open === close, e.g. ``` or $$ or $); a line with two
// tokens is an asymmetric pair (open then close, e.g. `<!-- -->`). Extra
// tokens on a line are ignored. This keeps exclusions fully user-configurable
// rather than hard-coding any block type.
export function parseDelimiters(config: string): DelimiterPair[] {
	const pairs: DelimiterPair[] = [];
	for (const rawLine of config.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line) continue;
		const tokens = line.split(/\s+/);
		const open = tokens[0];
		if (!open) continue;
		const close = tokens.length >= 2 ? (tokens[1] as string) : open;
		pairs.push({ open, close });
	}
	return pairs;
}

// A code-fence delimiter: three or more backticks or tildes (``` / ~~~). Fences
// only open and close at the start of a line (after up to three spaces), as in
// CommonMark, so an inline ``` in prose never opens a region that swallows the
// rest of the note.
const FENCE = /^(`{3,}|~{3,})$/;

export function isFenceDelimiter(p: DelimiterPair): boolean {
	return FENCE.test(p.open) && FENCE.test(p.close);
}

// The single-backtick pair is treated as a CommonMark code span: a run of N
// backticks closes at the next run of exactly N backticks in the same
// paragraph; with no closer the backticks are literal and nothing is masked.
function isCodeSpanDelimiter(p: DelimiterPair): boolean {
	return p.open === '`' && p.close === '`';
}

// True when only 0-3 spaces separate `i` from the start of its line.
function atLineStart(text: string, i: number): boolean {
	let spaces = 0;
	for (let j = i - 1; j >= 0; j--) {
		const c = text[j];
		if (c === '\n') return true;
		if (c === ' ' && ++spaces <= 3) continue;
		return false;
	}
	return true;
}

// Offset of the next line-start occurrence of `close` at or after `from`, or -1.
function findFenceClose(text: string, close: string, from: number): number {
	let idx = text.indexOf(close, from);
	while (idx !== -1) {
		if (atLineStart(text, idx)) return idx;
		idx = text.indexOf(close, idx + 1);
	}
	return -1;
}

// Length of the backtick run starting at `i`.
function backtickRun(text: string, i: number): number {
	let n = 0;
	while (text[i + n] === '`') n++;
	return n;
}

// End offset (exclusive) of the code span opened by the `runLen` backticks at
// `i`, or -1 when no matching run exists before the paragraph ends.
function codeSpanEnd(text: string, i: number, runLen: number): number {
	let j = i + runLen;
	while (j < text.length) {
		const c = text[j];
		if (c === '`') {
			const r = backtickRun(text, j);
			if (r === runLen) return j + r;
			j += r;
			continue;
		}
		if (c === '\n') {
			// A blank (whitespace-only) next line ends the paragraph.
			let k = j + 1;
			while (k < text.length && (text[k] === ' ' || text[k] === '\t')) k++;
			if (k >= text.length || text[k] === '\n') return -1;
		}
		j++;
	}
	return -1;
}

// Build the list of excluded (masked) ranges in a single left-to-right scan.
// At each position the longest matching opener wins (so ``` beats `, and $$
// beats $); once a region opens, everything through its matching closer is
// masked and the scan resumes after the closer. Fence delimiters (```, ~~~)
// match only at line starts; the single backtick follows code-span rules.
// Any other unterminated opener masks to end of document. Returned ranges are
// ordered and non-overlapping.
export function buildMasks(text: string, pairs: DelimiterPair[]): MaskRange[] {
	const masks: MaskRange[] = [];
	if (pairs.length === 0) return masks;

	// Longest opener first so multi-char delimiters take precedence at a shared
	// starting position.
	const sorted = [...pairs].sort((a, b) => b.open.length - a.open.length);
	const n = text.length;
	let i = 0;

	scan: while (i < n) {
		for (const p of sorted) {
			if (p.open.length === 0 || !text.startsWith(p.open, i)) continue;

			if (isCodeSpanDelimiter(p)) {
				const run = backtickRun(text, i);
				const end = codeSpanEnd(text, i, run);
				if (end === -1) {
					i += run; // literal backticks
				} else {
					masks.push({ start: i, end });
					i = end;
				}
				continue scan;
			}

			const fence = isFenceDelimiter(p);
			if (fence && !atLineStart(text, i)) continue;

			const contentStart = i + p.open.length;
			const closeIdx = fence
				? findFenceClose(text, p.close, contentStart)
				: text.indexOf(p.close, contentStart);
			if (closeIdx === -1) {
				masks.push({ start: i, end: n });
				break scan;
			}
			const end = closeIdx + p.close.length;
			masks.push({ start: i, end });
			i = end;
			continue scan;
		}
		i++;
	}
	return masks;
}

// True when `offset` falls inside any masked range. Ranges are half-open,
// ordered and non-overlapping (as buildMasks returns them), so binary search.
export function isMasked(offset: number, masks: MaskRange[]): boolean {
	let lo = 0;
	let hi = masks.length - 1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		const m = masks[mid] as MaskRange;
		if (offset < m.start) hi = mid - 1;
		else if (offset >= m.end) lo = mid + 1;
		else return true;
	}
	return false;
}
