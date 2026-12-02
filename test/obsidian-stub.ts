// Minimal runtime stub of the `obsidian` module for Vitest (from ~/Dev/devkit).
// Obsidian is provided by the app at runtime and has no usable Node build, so
// plugin modules that `extend Plugin` / `PluginSettingTab` etc. can't be
// imported in tests without this. It only needs to satisfy module evaluation.
/* eslint-disable @typescript-eslint/no-explicit-any */

export class Plugin {}
export class PluginSettingTab {}
export class ItemView {}
export class FileView {}
export class Modal {}
export class SuggestModal {}
export class FuzzySuggestModal {}
export class Component {}
export class Menu {}
export class MenuItem {}
export class TFile {}
export class TFolder {}
export class TAbstractFile {}
export class WorkspaceLeaf {}
export class MarkdownView {}
export class Editor {}
export class Notice {
	constructor(_message?: string | DocumentFragment, _timeout?: number) {}
}

export class Setting {
	setName() {
		return this;
	}
	setDesc() {
		return this;
	}
	setHeading() {
		return this;
	}
	setClass() {
		return this;
	}
	addText() {
		return this;
	}
	addTextArea() {
		return this;
	}
	addButton() {
		return this;
	}
	addToggle() {
		return this;
	}
	addDropdown() {
		return this;
	}
	addColorPicker() {
		return this;
	}
	addSlider() {
		return this;
	}
}

// Synchronous pass-through with the Debouncer's cancel()/run() so plugin code
// that tears its debouncers down on unload can be exercised.
export function debounce<T extends (...args: any[]) => any>(fn: T): T {
	const d: any = (...args: any[]) => fn(...args);
	d.cancel = () => d;
	d.run = () => undefined;
	return d as T;
}
export function setIcon(): void {}
export function normalizePath(path: string): string {
	return (
		path
			.replace(/\\/g, '/')
			.replace(/\/+/g, '/')
			.replace(/^\/+|\/+$/g, '') || '/'
	);
}
export function addIcon(): void {}
export function setTooltip(): void {}
