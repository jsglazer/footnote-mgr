// Minimal fakes for shell tests (Node environment, no DOM). Only what the
// plugin's shell code touches is implemented.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { EditorChange, EditorPosition } from 'obsidian';

// A fake Obsidian Editor over a string with a single caret. transaction()
// applies changes in old-document coordinates and maps the caret through them
// the way CodeMirror does when no selection is given; a transaction that sets
// `selection` explicitly overrides the mapping (the old behaviour).
export class FakeEditor {
	transactions: Array<{ changes?: EditorChange[]; selection?: unknown }> = [];
	constructor(
		public text: string,
		public caret = 0,
	) {}

	getValue(): string {
		return this.text;
	}
	offsetToPos(offset: number): EditorPosition {
		const before = this.text.slice(0, offset);
		const line = before.split('\n').length - 1;
		return { line, ch: offset - (before.lastIndexOf('\n') + 1) };
	}
	posToOffset(pos: EditorPosition): number {
		const lines = this.text.split('\n');
		let o = 0;
		for (let i = 0; i < pos.line; i++) o += (lines[i] as string).length + 1;
		return o + pos.ch;
	}
	getCursor(): EditorPosition {
		return this.offsetToPos(this.caret);
	}
	transaction(tx: { changes?: EditorChange[]; selection?: { from: EditorPosition } }): void {
		this.transactions.push(tx);
		const changes = (tx.changes ?? [])
			.map((c) => ({
				from: this.posToOffset(c.from),
				to: this.posToOffset(c.to ?? c.from),
				text: c.text,
			}))
			.sort((x, y) => x.from - y.from);
		let out = '';
		let pos = 0;
		let delta = 0;
		let mapped: number | null = null;
		for (const c of changes) {
			out += this.text.slice(pos, c.from) + c.text;
			pos = c.to;
			if (mapped !== null) continue;
			const insertionAtCaret = c.from === c.to && c.from === this.caret;
			if (c.to <= this.caret && !insertionAtCaret) {
				delta += c.text.length - (c.to - c.from);
			} else if (c.from < this.caret) {
				mapped = c.from + delta + c.text.length; // caret inside a replaced range
			}
		}
		this.text = out + this.text.slice(pos);
		this.caret = mapped ?? this.caret + delta;
		if (tx.selection) this.caret = this.posToOffset(tx.selection.from);
	}
	getScrollInfo() {
		return { left: 0, top: 0 };
	}
	scrollTo(): void {}
}

// A fake HTMLElement supporting Obsidian's DOM helpers used by the sidebar.
export class FakeEl {
	children: FakeEl[] = [];
	classes = new Set<string>();
	attrs: Record<string, string> = {};
	dataset: Record<string, string> = {};
	style: Record<string, string> = {};
	text = '';
	scrolled = 0;
	listeners: Record<string, Array<() => void>> = {};
	constructor(public tag = 'div') {}

	empty(): void {
		this.children = [];
		this.text = '';
	}
	addClass(c: string): void {
		for (const x of c.split(/\s+/).filter(Boolean)) this.classes.add(x);
	}
	removeClass(c: string): void {
		this.classes.delete(c);
	}
	hasClass(c: string): boolean {
		return this.classes.has(c);
	}
	createEl(tag: string, o?: { text?: string; cls?: string } | string): FakeEl {
		const el = new FakeEl(tag);
		const opts = typeof o === 'string' ? { cls: o } : (o ?? {});
		if (opts.cls) el.addClass(opts.cls);
		if (opts.text) el.text = opts.text;
		this.children.push(el);
		return el;
	}
	createDiv(o?: { text?: string; cls?: string } | string): FakeEl {
		return this.createEl('div', o);
	}
	setAttr(k: string, v: string): void {
		this.attrs[k] = v;
	}
	setText(t: string): void {
		this.text = t;
	}
	addEventListener(type: string, fn: () => void): void {
		(this.listeners[type] ??= []).push(fn);
	}
	setCssStyles(s: Record<string, string>): void {
		Object.assign(this.style, s);
	}
	scrollIntoView(): void {
		this.scrolled++;
	}
	findAll(pred: (e: FakeEl) => boolean): FakeEl[] {
		const out: FakeEl[] = [];
		const walk = (e: FakeEl) => {
			if (pred(e)) out.push(e);
			e.children.forEach(walk);
		};
		walk(this);
		return out;
	}
}

export function installDomGlobals(): void {
	(globalThis as any).window ??= globalThis;
	(globalThis as any).activeDocument ??= { body: { classList: { contains: () => false } } };
}
