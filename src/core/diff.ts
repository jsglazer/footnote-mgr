// Minimal-edit computation for the document write path. Instead of replacing
// the whole note in one change (which makes CodeMirror lose the caret, drop
// secondary cursors and folds, and break an IME composition), the shell turns
// old→new into a list of small, non-overlapping edits so CodeMirror can map
// every selection through them. A line-level Myers diff finds the changed
// hunks, and each hunk is then trimmed to its differing characters, so a
// re-indexed `[^10]`→`[^2]` becomes a one-token edit and a moved definition
// becomes a deletion plus an insertion.

export interface TextEdit {
	from: number; // offset in the OLD text
	to: number; // exclusive offset in the OLD text
	insert: string;
}

// Beyond this many changed lines the diff is not worth its cost; fall back to
// a single prefix/suffix-trimmed edit (still far narrower than the whole doc).
const MAX_EDIT_DISTANCE = 1000;

interface Hunk {
	a0: number;
	a1: number;
	b0: number;
	b1: number;
}

// Edits turning `oldText` into `newText`, sorted by `from`, non-overlapping,
// all expressed in old-text offsets (CodeMirror's multi-change convention).
export function computeEdits(oldText: string, newText: string): TextEdit[] {
	if (oldText === newText) return [];
	// Diff with a sentinel '\n' appended to both sides so the last line compares
	// equal to its moved copy whether or not the note ends with a newline.
	const oldS = oldText + '\n';
	const newS = newText + '\n';
	const a = splitKeepNewlines(oldS);
	const b = splitKeepNewlines(newS);
	const hunks = diffLines(a, b);
	if (hunks === null) {
		const e = trimEdit(oldText, 0, oldText.length, newText);
		return e ? [e] : [];
	}

	const aStarts = cumulativeStarts(a);
	const bStarts = cumulativeStarts(b);
	const raw: TextEdit[] = [];
	const push = (a0: number, a1: number, b0: number, b1: number): void => {
		const insert = newS.slice(bStarts[b0], bStarts[b1]);
		const e = trimEdit(oldS, aStarts[a0] as number, aStarts[a1] as number, insert);
		if (e) raw.push(e);
	};
	for (const h of hunks) {
		// A same-size hunk is a set of rewritten lines (e.g. several re-indexed
		// references on adjacent lines): trim each line on its own so the edits
		// stay token-sized and a caret between them is never swallowed.
		if (h.a1 - h.a0 === h.b1 - h.b0) {
			for (let k = 0; k < h.a1 - h.a0; k++) push(h.a0 + k, h.a0 + k + 1, h.b0 + k, h.b0 + k + 1);
		} else {
			push(h.a0, h.a1, h.b0, h.b1);
		}
	}

	// Map edits on oldS back onto oldText. Only an edit that reaches the
	// sentinel needs care; both sides end in '\n', so its insert does too.
	const end = oldText.length;
	const edits: TextEdit[] = [];
	for (const e of raw) {
		let fixed: TextEdit;
		if (e.from > end) {
			// Pure insertion after the sentinel ≡ insert '\n' + body before it.
			fixed = { from: end, to: end, insert: '\n' + e.insert.slice(0, -1) };
		} else if (e.to > end && e.insert === '') {
			// Deleting whole trailing lines incl. the sentinel: an untrimmed
			// deletion starts at a line start, so drop the preceding '\n' instead.
			fixed = { from: Math.max(0, e.from - 1), to: end, insert: '' };
		} else if (e.to > end) {
			fixed = { from: e.from, to: end, insert: e.insert.slice(0, -1) };
		} else {
			fixed = e;
		}
		if (fixed.from !== fixed.to || fixed.insert !== '') edits.push(fixed);
	}
	return edits;
}

// Apply edits (old-text offsets) to text. Used by tests and as a reference for
// what the editor transaction does.
export function applyEdits(text: string, edits: TextEdit[]): string {
	let out = '';
	let pos = 0;
	for (const e of [...edits].sort((x, y) => x.from - y.from)) {
		out += text.slice(pos, e.from) + e.insert;
		pos = e.to;
	}
	return out + text.slice(pos);
}

// Lines with their trailing '\n' kept, so concatenating them reproduces the
// text exactly and line offsets are simple running sums.
function splitKeepNewlines(text: string): string[] {
	const out: string[] = [];
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		if (text.charCodeAt(i) === 10) {
			out.push(text.slice(start, i + 1));
			start = i + 1;
		}
	}
	if (start < text.length) out.push(text.slice(start));
	return out;
}

function cumulativeStarts(lines: string[]): number[] {
	const starts = [0];
	let acc = 0;
	for (const l of lines) {
		acc += l.length;
		starts.push(acc);
	}
	return starts;
}

// Narrow [from, to) → insert to its differing middle by stripping the common
// prefix and suffix. Null when nothing actually changes.
function trimEdit(old: string, from: number, to: number, insert: string): TextEdit | null {
	const maxP = Math.min(to - from, insert.length);
	let p = 0;
	while (p < maxP && old.charCodeAt(from + p) === insert.charCodeAt(p)) p++;
	const maxS = maxP - p;
	let s = 0;
	while (s < maxS && old.charCodeAt(to - 1 - s) === insert.charCodeAt(insert.length - 1 - s)) s++;
	const f = from + p;
	const t = to - s;
	const ins = insert.slice(p, insert.length - s);
	if (f === t && ins === '') return null;
	return { from: f, to: t, insert: ins };
}

// Line diff → changed hunks (gaps between matched lines), or null when the
// edit distance exceeds the cap. Patience-style: lines that occur exactly once
// on each side and are not blank are anchors, and the increasing set of
// anchors with the most characters is matched first, so long prose stays in
// place and short footnote definitions are what "move" (a plain LCS may
// instead keep a definition and move the paragraph the caret is in, because
// blank lines tie the scores). Myers fills each gap between anchors.
function diffLines(a: string[], b: string[]): Hunk[] | null {
	const anchors = weightedAnchors(a, b);
	const matches: Array<[number, number]> = [];
	let pa = 0;
	let pb = 0;
	let budget = MAX_EDIT_DISTANCE;
	for (const [i, j] of [...anchors, [a.length, b.length] as [number, number]]) {
		const sub = myersMatches(a.slice(pa, i), b.slice(pb, j), budget);
		if (sub === null) return null;
		budget -= sub.d;
		for (const [x, y] of sub.matches) matches.push([pa + x, pb + y]);
		if (i < a.length) matches.push([i, j]);
		pa = i + 1;
		pb = j + 1;
	}

	const hunks: Hunk[] = [];
	let qa = 0;
	let qb = 0;
	for (const [i, j] of matches) {
		if (i > qa || j > qb) hunks.push({ a0: qa, a1: i, b0: qb, b1: j });
		qa = i + 1;
		qb = j + 1;
	}
	if (qa < a.length || qb < b.length) hunks.push({ a0: qa, a1: a.length, b0: qb, b1: b.length });
	return hunks;
}

// Above this many candidate anchors the O(k²) selection is skipped (plain
// Myers over the whole document is used instead).
const MAX_ANCHORS = 2000;

// Unique, non-blank lines common to both sides, reduced to the
// maximum-total-length subsequence that is increasing on both sides.
function weightedAnchors(a: string[], b: string[]): Array<[number, number]> {
	const countA = new Map<string, number>();
	const countB = new Map<string, number>();
	const posB = new Map<string, number>();
	for (const l of a) countA.set(l, (countA.get(l) ?? 0) + 1);
	b.forEach((l, j) => {
		countB.set(l, (countB.get(l) ?? 0) + 1);
		posB.set(l, j);
	});
	const cand: Array<[number, number, number]> = []; // [i, j, weight]
	a.forEach((l, i) => {
		if (l.trim() === '' || countA.get(l) !== 1 || countB.get(l) !== 1) return;
		cand.push([i, posB.get(l) as number, l.length]);
	});
	if (cand.length === 0 || cand.length > MAX_ANCHORS) return [];

	// Max-weight increasing subsequence in j (cand is already sorted by i).
	const best = new Array<number>(cand.length).fill(0);
	const prev = new Array<number>(cand.length).fill(-1);
	let top = 0;
	for (let x = 0; x < cand.length; x++) {
		const [, jx, wx] = cand[x] as [number, number, number];
		best[x] = wx;
		for (let y = 0; y < x; y++) {
			const [, jy] = cand[y] as [number, number, number];
			if (jy < jx && (best[y] as number) + wx > (best[x] as number)) {
				best[x] = (best[y] as number) + wx;
				prev[x] = y;
			}
		}
		if ((best[x] as number) > (best[top] as number)) top = x;
	}
	const out: Array<[number, number]> = [];
	for (let x = top; x !== -1; x = prev[x] as number) {
		const [i, j] = cand[x] as [number, number, number];
		out.push([i, j]);
	}
	return out.reverse();
}

// Myers O((N+M)·D) shortest edit script over lines: the matched (equal) line
// pairs and the edit distance, or null when it exceeds `budget`.
function myersMatches(
	a: string[],
	b: string[],
	budget: number,
): { matches: Array<[number, number]>; d: number } | null {
	const n = a.length;
	const m = b.length;
	const limit = Math.min(n + m, Math.max(0, budget));
	const off = limit + 1;
	const v = new Int32Array(2 * limit + 3);
	// trace[d] = snapshot of v for k ∈ [-d, d] at the START of round d (i.e.
	// the furthest-reaching paths after d-1 edits), indexed k + d.
	const trace: Int32Array[] = [];
	let found = -1;

	outer: for (let d = 0; d <= limit; d++) {
		trace.push(v.slice(off - d, off + d + 1));
		for (let k = -d; k <= d; k += 2) {
			let x: number;
			if (k === -d || (k !== d && (v[off + k - 1] as number) < (v[off + k + 1] as number))) {
				x = v[off + k + 1] as number; // step down (insertion)
			} else {
				x = (v[off + k - 1] as number) + 1; // step right (deletion)
			}
			let y = x - k;
			while (x < n && y < m && a[x] === b[y]) {
				x++;
				y++;
			}
			v[off + k] = x;
			if (x >= n && y >= m) {
				found = d;
				break outer;
			}
		}
	}
	if (found === -1) return null;

	// Backtrack, collecting matched (equal) line pairs.
	const matches: Array<[number, number]> = [];
	let x = n;
	let y = m;
	for (let d = found; d > 0; d--) {
		const snap = trace[d] as Int32Array;
		const get = (k: number): number => snap[k + d] as number;
		const k = x - y;
		const down = k === -d || (k !== d && get(k - 1) < get(k + 1));
		const prevK = down ? k + 1 : k - 1;
		const prevX = get(prevK);
		const prevY = prevX - prevK;
		const xStart = down ? prevX : prevX + 1;
		const yStart = xStart - k;
		while (x > xStart && y > yStart) {
			x--;
			y--;
			matches.push([x, y]);
		}
		x = prevX;
		y = prevY;
	}
	while (x > 0 && y > 0) {
		x--;
		y--;
		matches.push([x, y]);
	}
	matches.reverse();
	return { matches, d: found };
}
