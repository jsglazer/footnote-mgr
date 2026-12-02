import { describe, it, expect, vi } from 'vitest';
import type { App } from 'obsidian';
import { isEditorComposing, parseFootnoteIdToken, patchManualSave } from '../src/obsidian/adapter';

type Cmd = Record<string, ((...a: unknown[]) => unknown) | undefined>;
const appWith = (cmd: Cmd) =>
	({ commands: { commands: { 'editor:save-file': cmd } } }) as unknown as App;

// Update001: the save hook wraps whichever callback the command defines, runs
// the tidy BEFORE the save (so the saved file includes it), passes the
// original's (possibly async) result through, and unpatches safely.
describe('patchManualSave', () => {
	it.each(['callback', 'checkCallback', 'editorCallback', 'editorCheckCallback'])(
		'wraps %s and tidies before the original save runs',
		(key) => {
			const order: string[] = [];
			const cmd: Cmd = { [key]: () => order.push('save') };
			patchManualSave(appWith(cmd), () => order.push('tidy'));
			cmd[key]!(key.includes('Check') ? false : {});
			expect(order).toEqual(['tidy', 'save']);
		},
	);

	it('does not tidy on a check-callback availability probe', () => {
		const onSave = vi.fn();
		const original = vi.fn(() => true);
		const cmd: Cmd = { checkCallback: original };
		patchManualSave(appWith(cmd), onSave);
		expect(cmd.checkCallback!(true)).toBe(true);
		expect(onSave).not.toHaveBeenCalled();
		expect(original).toHaveBeenCalledWith(true);
	});

	it('returns the async original promise unchanged', async () => {
		const p = Promise.resolve('saved');
		const cmd: Cmd = { callback: () => p };
		patchManualSave(appWith(cmd), () => undefined);
		const r = cmd.callback!();
		expect(r).toBe(p);
		await expect(r).resolves.toBe('saved');
	});

	it('still saves when the tidy throws', () => {
		const save = vi.fn();
		const cmd: Cmd = { callback: save };
		const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		patchManualSave(appWith(cmd), () => {
			throw new Error('boom');
		});
		cmd.callback!();
		expect(save).toHaveBeenCalled();
		err.mockRestore();
	});

	it('restores the original on unpatch', () => {
		const original = vi.fn();
		const cmd: Cmd = { callback: original };
		const unpatch = patchManualSave(appWith(cmd), () => undefined);
		expect(cmd.callback).not.toBe(original);
		unpatch();
		expect(cmd.callback).toBe(original);
	});

	it('does not clobber a later patch by another plugin', () => {
		const original = vi.fn();
		const cmd: Cmd = { callback: original };
		const unpatch = patchManualSave(appWith(cmd), () => undefined);
		const other = vi.fn();
		cmd.callback = other;
		unpatch();
		expect(cmd.callback).toBe(other);
	});

	it('is a no-op when the save command is missing', () => {
		const unpatch = patchManualSave({} as App, () => undefined);
		expect(() => unpatch()).not.toThrow();
	});
});

describe('parseFootnoteIdToken', () => {
	it('extracts the footnote number from Obsidian-style ids and hrefs', () => {
		expect(parseFootnoteIdToken('fnref-3-1a2b3c4d5e6f')).toBe('3');
		expect(parseFootnoteIdToken('fn-3-1a2b3c4d5e6f')).toBe('3');
		expect(parseFootnoteIdToken('fnref-3-1a2b3c4d5e6f-1')).toBe('3');
		expect(parseFootnoteIdToken('fnref3:1')).toBe('3');
		expect(parseFootnoteIdToken('fnref-note-abcdef12')).toBe('note');
	});

	it('rejects unrelated ids', () => {
		expect(parseFootnoteIdToken(null)).toBeNull();
		expect(parseFootnoteIdToken('heading-1')).toBeNull();
	});
});

describe('isEditorComposing', () => {
	it('reads the CodeMirror composing flag defensively', () => {
		expect(isEditorComposing({ cm: { composing: true } })).toBe(true);
		expect(isEditorComposing({ cm: { composing: false } })).toBe(false);
		expect(isEditorComposing({})).toBe(false);
		expect(isEditorComposing(null)).toBe(false);
	});
});
