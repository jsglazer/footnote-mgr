import { splitLinesWithOffsets, isBlank } from './lines';

// An inclusive range of 0-based line indices.
export interface LineBlock {
	first: number;
	last: number;
}

// Remove whole-line blocks (footnote definitions) from text and tidy ONLY the
// blank lines that border a removed block: each run of blank and removed lines
// that contains at least one removed line collapses to a single blank line, or
// disappears entirely at the start or end of the document. Every other line —
// including runs of blank lines in prose or inside fenced code — is kept
// byte-for-byte, so consolidation never rewrites content it does not own.
// Deterministic, which keeps consolidation idempotent.
export function removeLineBlocks(text: string, blocks: LineBlock[]): string {
	const lines = splitLinesWithOffsets(text).map((l) => l.text);
	const removed: boolean[] = new Array<boolean>(lines.length).fill(false);
	for (const b of blocks) {
		for (let i = b.first; i <= b.last && i < lines.length; i++) removed[i] = true;
	}

	const out: string[] = [];
	let i = 0;
	while (i < lines.length) {
		const line = lines[i] as string;
		if (!removed[i] && !isBlank(line)) {
			out.push(line);
			i++;
			continue;
		}
		// A run of blank and/or removed lines.
		let j = i;
		let touchesRemoved = false;
		while (j < lines.length && (removed[j] || isBlank(lines[j] as string))) {
			if (removed[j]) touchesRemoved = true;
			j++;
		}
		if (!touchesRemoved) {
			for (let k = i; k < j; k++) out.push(lines[k] as string);
		} else if (i > 0 && j < lines.length) {
			out.push('');
		}
		i = j;
	}
	return out.join('\n');
}
