import type { Editor, EditorChange } from 'obsidian';
import { computeEdits } from '../core/diff';

// The ONLY document write path: one Obsidian Editor transaction made of the
// minimal per-token / per-block changes between the old and new text (all in
// old-document coordinates, CodeMirror's multi-change convention). No explicit
// selection or scroll is set, so CodeMirror maps the caret, any secondary
// cursors, folds and the viewport through the changes itself — the caret stays
// on the same character even when text above it moves or a label changes
// width. Returns the number of changes dispatched (0 = nothing written). No
// vault.modify / editor.setValue writes exist anywhere in the plugin.
export function writeMinimalEdits(editor: Editor, oldText: string, newText: string): number {
	const edits = computeEdits(oldText, newText);
	if (edits.length === 0) return 0;
	const changes: EditorChange[] = edits.map((e) => ({
		from: editor.offsetToPos(e.from),
		to: editor.offsetToPos(e.to),
		text: e.insert,
	}));
	editor.transaction({ changes });
	return changes.length;
}
