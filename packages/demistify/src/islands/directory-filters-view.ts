import {
	directoryDateIsValid,
	directoryDatePresets,
	isDirectoryDatePreset,
	type DirectoryFacet,
	type DirectoryFilterData,
} from '../core/directory-filters.ts';
import { createIconButton, phosphorIconMarkup as icon } from '../core/icons.ts';

export type FilterChoice =
	| { readonly kind: 'facet'; readonly facet: DirectoryFacet }
	| {
			readonly kind: 'value';
			readonly facet: DirectoryFacet;
			readonly value: string;
			readonly label: string;
			readonly count: number;
	  }
	| { readonly kind: 'date' };

export interface DirectoryControlElements {
	readonly controls: HTMLElement;
	readonly tokens: HTMLElement;
	readonly input: HTMLInputElement;
	readonly panel: HTMLElement;
	readonly list: HTMLElement;
	readonly count: HTMLElement;
	readonly clear: HTMLButtonElement;
	readonly empty: HTMLElement;
}

export function filterCategoryLabel(iconName: string, text: string): HTMLSpanElement {
	const label = document.createElement('span');
	label.className = 'ex-directory-category-label';
	const title = document.createElement('span');
	title.textContent = text;
	label.innerHTML = icon(iconName);
	label.append(title);
	return label;
}

export function createDirectoryControls(
	listId: string,
	onClear: () => void,
): DirectoryControlElements {
	const controls = document.createElement('div');
	controls.className = 'ex-directory-controls';
	const bar = document.createElement('div');
	bar.className = 'ex-directory-filter-bar';
	const tokens = document.createElement('div');
	tokens.className = 'ex-directory-tokens';
	const input = document.createElement('input');
	input.type = 'text';
	input.autocomplete = 'off';
	input.setAttribute('role', 'combobox');
	input.setAttribute('aria-label', 'Filter records');
	input.setAttribute('aria-keyshortcuts', '/');
	input.setAttribute('aria-autocomplete', 'list');
	input.setAttribute('aria-controls', listId);
	input.setAttribute('aria-expanded', 'false');
	const shortcut = document.createElement('kbd');
	shortcut.textContent = '/';
	shortcut.className = 'ex-directory-shortcut';
	shortcut.title = 'Press / to focus filters';
	const search = document.createElement('div');
	search.className = 'ex-directory-search';
	search.innerHTML = icon('magnifying-glass');
	search.append(input, shortcut);
	bar.append(tokens, search);
	const panel = document.createElement('div');
	panel.className = 'ex-directory-panel';
	panel.hidden = true;
	const list = document.createElement('div');
	list.id = listId;
	list.className = 'ex-directory-options';
	list.setAttribute('role', 'listbox');
	list.setAttribute('aria-label', 'Filter options');
	list.setAttribute('aria-multiselectable', 'true');
	panel.append(list);
	const footer = document.createElement('div');
	footer.className = 'ex-directory-filter-footer';
	const count = document.createElement('p');
	count.className = 'ex-directory-count';
	count.setAttribute('role', 'status');
	const clear = createIconButton('funnel-simple-x', 'Clear all', onClear);
	clear.classList.add('ex-directory-clear');
	footer.append(count, clear);
	const anchor = document.createElement('div');
	anchor.className = 'ex-directory-filter-anchor';
	anchor.append(bar, panel);
	controls.append(footer, anchor);
	const empty = document.createElement('p');
	empty.className = 'ex-directory-empty';
	return { controls, tokens, input, panel, list, count, clear, empty };
}

export interface RenderTokensInput {
	readonly container: HTMLElement;
	readonly data: DirectoryFilterData;
	readonly selected: ReadonlyMap<string, readonly string[]>;
	readonly input: HTMLInputElement | undefined;
	readonly onRemove: (key: string, value: string) => void;
}

export function renderDirectoryTokens({
	container,
	data,
	selected,
	input,
	onRemove,
}: RenderTokensInput): void {
	container.replaceChildren();
	for (const [key, values] of selected)
		for (const value of values) {
			const facet = data.facets.find((item) => item.key === key);
			const option = facet?.options.find((item) => item.value === value);
			const date = key === 'from' || key === 'to';
			const preset =
				key === 'range' && isDirectoryDatePreset(value) ? directoryDatePresets[value] : undefined;
			const label = `${facet?.label ?? (key === 'range' ? 'Date' : key === 'from' ? 'From' : 'To')}: ${preset?.label ?? option?.label ?? value}`;
			const unknown = date ? !directoryDateIsValid(value) : !option && !preset;
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'ex-directory-token';
			button.tabIndex = -1;
			button.classList.toggle('ex-directory-token-unknown', unknown);
			button.title = unknown ? `${label} (${date ? 'invalid date' : 'not found'})` : label;
			button.setAttribute('aria-label', `Remove filter: ${button.title}`);
			const text = document.createElement('span');
			text.textContent =
				key === 'milestone' && option ? `${facet?.label ?? 'Milestone'}: ${value}` : button.title;
			button.append(text);
			button.insertAdjacentHTML('beforeend', icon('x'));
			button.addEventListener('click', (): void => onRemove(key, value));
			button.addEventListener('keydown', (event): void => {
				if (event.key === 'Backspace' || event.key === 'Delete') {
					event.preventDefault();
					onRemove(key, value);
				} else if (event.key === 'ArrowLeft') {
					event.preventDefault();
					if (button.previousElementSibling instanceof HTMLElement)
						button.previousElementSibling.focus();
				} else if (event.key === 'ArrowRight') {
					event.preventDefault();
					if (button.nextElementSibling instanceof HTMLElement) button.nextElementSibling.focus();
					else input?.focus();
				}
			});
			container.append(button);
		}
}

export interface RenderChoiceButtonInput {
	readonly choice: FilterChoice;
	readonly index: number;
	readonly listId: string;
	readonly selected: ReadonlyMap<string, readonly string[]>;
	readonly showPanes: boolean;
	readonly currentFacet: DirectoryFacet | undefined;
	readonly previewDate: boolean;
	readonly onChoose: (choice: FilterChoice) => void;
}

export function createDirectoryChoiceButton({
	choice,
	index,
	listId,
	selected,
	showPanes,
	currentFacet,
	previewDate,
	onChoose,
}: RenderChoiceButtonInput): HTMLButtonElement {
	const button = document.createElement('button');
	button.type = 'button';
	button.tabIndex = -1;
	button.id = `${listId}-${index}`;
	button.className = 'ex-directory-option';
	button.setAttribute('role', 'option');
	if (choice.kind === 'value') {
		const label = document.createElement('span');
		label.textContent = choice.label;
		button.append(label);
	} else {
		button.append(
			choice.kind === 'date'
				? filterCategoryLabel('clock', 'Date range')
				: filterCategoryLabel(choice.facet.icon, choice.facet.label),
		);
	}
	const count = document.createElement('small');
	count.textContent =
		choice.kind === 'value'
			? String(choice.count)
			: choice.kind === 'facet'
				? String(choice.facet.options.length)
				: '';
	button.append(count);
	const isSelected =
		choice.kind === 'value' && (selected.get(choice.facet.key) ?? []).includes(choice.value);
	button.setAttribute('aria-selected', String(isSelected));
	button.classList.toggle(
		'ex-directory-current-facet',
		showPanes &&
			((choice.kind === 'facet' && choice.facet === currentFacet) ||
				(choice.kind === 'date' && previewDate)),
	);
	button.classList.toggle(
		'ex-directory-zero',
		choice.kind === 'value' && choice.count === 0 && !isSelected,
	);
	if (isSelected || choice.kind !== 'value')
		button.insertAdjacentHTML('beforeend', icon(isSelected ? 'check-circle' : 'caret-right'));
	button.addEventListener('mousedown', (event): void => event.preventDefault());
	button.addEventListener('click', (): void => onChoose(choice));
	return button;
}

export interface AlignPanelInput {
	readonly panel: HTMLElement;
	readonly list: HTMLElement | undefined;
	readonly twoPanes: boolean;
	readonly datesOpen: boolean;
}

export function alignDirectoryPanel({ panel, list, twoPanes, datesOpen }: AlignPanelInput): void {
	const anchor = panel.parentElement;
	if (!anchor) return;
	panel.classList.toggle('ex-directory-panel-wide', twoPanes);
	if (datesOpen && list) {
		panel.classList.toggle('ex-directory-date-split', twoPanes);
		list.hidden = !twoPanes;
	}
	const bounds = anchor.getBoundingClientRect();
	const controlsTop = anchor.parentElement?.getBoundingClientRect().top ?? bounds.top;
	const below = Math.max(0, window.innerHeight - bounds.bottom - 12);
	const above = Math.max(0, controlsTop - 12);
	const maximum = Math.min(352, window.innerHeight * 0.55);
	const openAbove = below < maximum && above > below;
	const available = openAbove ? above : below;
	panel.style.insetBlockStart = openAbove ? 'auto' : 'calc(100% + 6px)';
	panel.style.insetBlockEnd = openAbove ? `calc(100% + ${bounds.top - controlsTop + 6}px)` : 'auto';
	panel.style.maxBlockSize = `${Math.min(available, maximum + 32)}px`;
	if (list) list.style.maxBlockSize = `${Math.max(0, Math.min(available - 28, maximum))}px`;
}
