import { DelimiterPair, ParsedFootnotes } from './types';
import { REF_PATTERN_SOURCE, isDefinitionHead, parseFootnotes } from './tokenizer';
import { buildMasks, isMasked } from './delimiters';

// One row in the footnote sidebar. Display-only and tolerant of imperfect
// notes (orphans / unreferenced defs are still listed), so the sidebar keeps
// working even when a tidy pass would be skipped.
export interface SidebarEntry {
	label: string;
	firstRefOffset: number | null; // jump target for the label button (index entry)
	defOffset: number | null; // jump target for the body (definition)
	defLine: number | null;
	content: string; // definition text ('' when there is no definition)
}

// Build sidebar rows in order of first appearance (whichever comes first, a
// reference or the definition). Every distinct label that appears as a
// reference or a definition gets exactly one row.
export function buildSidebarEntries(parsed: ParsedFootnotes): SidebarEntry[] {
	const firstAppearance = new Map<string, number>();
	const consider = (label: string, offset: number) => {
		const prev = firstAppearance.get(label);
		if (prev === undefined || offset < prev) firstAppearance.set(label, offset);
	};

	const firstRef = new Map<string, number>();
	for (const r of parsed.refs) {
		if (!firstRef.has(r.label)) firstRef.set(r.label, r.start);
		consider(r.label, r.start);
	}

	const def = new Map<string, { offset: number; line: number; content: string }>();
	for (const d of parsed.defs) {
		if (!def.has(d.label)) def.set(d.label, { offset: d.start, line: d.line, content: d.content });
		consider(d.label, d.start);
	}

	const labels = [...firstAppearance.keys()].sort(
		(a, b) => (firstAppearance.get(a) as number) - (firstAppearance.get(b) as number),
	);

	return labels.map((label) => {
		const d = def.get(label);
		return {
			label,
			firstRefOffset: firstRef.has(label) ? (firstRef.get(label) as number) : null,
			defOffset: d ? d.offset : null,
			defLine: d ? d.line : null,
			content: d ? d.content : '',
		};
	});
}

// Convenience wrapper for the shell: parse then build rows.
export function sidebarEntriesFor(text: string, pairs: DelimiterPair[]): SidebarEntry[] {
	return buildSidebarEntries(parseFootnotes(text, pairs));
}

// The footnote reference whose token spans `offset`, or null. Used by the shell
// to map a click in the editor to a footnote label without any DOM knowledge.
export function refLabelAtOffset(
	text: string,
	pairs: DelimiterPair[],
	offset: number,
): string | null {
	const { refs } = parseFootnotes(text, pairs);
	for (const r of refs) {
		if (offset >= r.start && offset < r.end) return r.label;
	}
	return null;
}

// Fast path for editor clicks: find the `[^label]` token under the click by
// scanning only the clicked line, and touch the whole document (via the lazy
// `getDocText`) only when a token is actually there and exclusions must be
// checked. Same result as refLabelAtOffset, without a full parse per click.
export function refLabelAtClick(
	lineText: string,
	lineFrom: number,
	offset: number,
	pairs: DelimiterPair[],
	getDocText: () => string,
): string | null {
	const col = offset - lineFrom;
	const re = new RegExp(REF_PATTERN_SOURCE, 'g');
	let m: RegExpExecArray | null;
	while ((m = re.exec(lineText)) !== null) {
		const s = m.index;
		const e = s + m[0].length;
		if (col < s) return null;
		if (col >= e) continue;
		if (isDefinitionHead(lineText, s, e)) return null;
		if (pairs.length && isMasked(lineFrom + s, buildMasks(getDocText(), pairs))) return null;
		return m[1] as string;
	}
	return null;
}

// Map a Reading-mode footnote identifier (taken from the rendered element's
// id / href / data-footnote-id, see the adapter) to a source label. A token
// that is itself a label in the note wins when non-numeric; a numeric token is
// Obsidian's sequential footnote number, i.e. the 1-based position of the
// label in first-reference order. Unlike counting rendered elements, this is
// unaffected by lazy section rendering. Null when it cannot be resolved.
export function refLabelForRenderedId(
	text: string,
	pairs: DelimiterPair[],
	token: string,
): string | null {
	const { refs } = parseFootnotes(text, pairs);
	const ordered: string[] = [];
	const seen = new Set<string>();
	for (const r of refs) {
		if (!seen.has(r.label)) {
			seen.add(r.label);
			ordered.push(r.label);
		}
	}
	if (/^\d+$/.test(token)) {
		const n = Number(token);
		if (n >= 1 && n <= ordered.length) return ordered[n - 1] as string;
	}
	return seen.has(token) ? token : null;
}

// The label of the Nth reference in document order (N = 0-based). Fallback for
// Reading Mode when the rendered element carries no usable identifier: maps the
// Nth rendered `.footnote-ref` element to the Nth parsed reference.
export function refLabelByIndex(
	text: string,
	pairs: DelimiterPair[],
	index: number,
): string | null {
	const { refs } = parseFootnotes(text, pairs);
	const r = refs[index];
	return r ? r.label : null;
}
