import {
	directoryFilterSchema,
	directoryDateIsValid,
	directoryDatePresets,
	isDirectoryDatePreset,
	directoryOptionCount,
	directoryRowMatches,
	readDirectoryFilters,
	writeDirectoryFilters,
	type DirectoryFacet,
	type DirectoryFilterData,
} from '../core/directory-filters.ts';
import { reportIssue } from '../core/issues.ts';
import { icon } from '../design-documents/document-markup.ts';
import { directoryDatePicker } from './directory-date-picker.ts';

type FilterChoice =
	| { readonly kind: 'facet'; readonly facet: DirectoryFacet }
	| {
			readonly kind: 'value';
			readonly facet: DirectoryFacet;
			readonly value: string;
			readonly label: string;
			readonly count: number;
	  }
	| { readonly kind: 'date' };

let nextDirectoryId = 0;

function filterCategoryLabel(iconName: string, text: string): HTMLSpanElement {
	const label = document.createElement('span');
	label.className = 'ex-directory-category-label';
	const title = document.createElement('span');
	title.textContent = text;
	label.innerHTML = icon(iconName);
	label.append(title);
	return label;
}

export class DirectoryFiltersIsland extends HTMLElement {
	private readonly listId = `ex-directory-options-${++nextDirectoryId}`;
	private events: AbortController | undefined;
	private data: DirectoryFilterData | undefined;
	private selected = new Map<string, string[]>();
	private rows: HTMLTableRowElement[] = [];
	private input: HTMLInputElement | undefined;
	private tokens: HTMLElement | undefined;
	private panel: HTMLElement | undefined;
	private list: HTMLElement | undefined;
	private count: HTMLElement | undefined;
	private clear: HTMLButtonElement | undefined;
	private empty: HTMLElement | undefined;
	private choices: FilterChoice[] = [];
	private activeIndex = -1;
	private facet: DirectoryFacet | undefined;
	private previewFacet: DirectoryFacet | 'date' | undefined;
	private datesOpen = false;
	private split = false;

	connectedCallback(): void {
		this.events?.abort();
		this.events = new AbortController();
		const { signal } = this.events;
		try {
			const source = this.querySelector<HTMLScriptElement>(
				':scope > script[type="application/json"]',
			);
			this.data = directoryFilterSchema.parse(JSON.parse(source?.textContent ?? 'null'));
			this.rows = [...this.querySelectorAll<HTMLTableRowElement>('tbody > tr')];
			if (this.rows.length !== this.data.rows.length)
				throw new Error('Directory rows and filter records must match.');
		} catch (error) {
			reportIssue(this, error instanceof Error ? error.message : 'Invalid directory filter data.');
			return;
		}
		this.selected = readDirectoryFilters(this.data, new URL(location.href).searchParams);
		this.mountControls();
		this.refresh();
		this.input?.addEventListener(
			'input',
			(): void => {
				this.resetDatePanel();
				this.open();
			},
			{ signal },
		);
		this.input?.addEventListener('focus', (): void => this.open(), { signal });
		this.input?.addEventListener('click', (): void => this.open(), { signal });
		this.input?.addEventListener('keydown', (event): void => this.onInputKey(event), { signal });
		this.panel?.addEventListener(
			'keydown',
			(event): void => {
				if (event.key !== 'Escape' || !this.datesOpen) return;
				event.preventDefault();
				this.input?.focus({ preventScroll: true });
			},
			{ signal },
		);
		this.clear?.addEventListener(
			'click',
			(): void => {
				this.selected.clear();
				this.close();
				this.refresh();
			},
			{ signal },
		);
		this.addEventListener(
			'focusout',
			(event): void => {
				if (event.relatedTarget instanceof Node && !this.contains(event.relatedTarget))
					this.close();
			},
			{ signal },
		);
		document.addEventListener(
			'pointerdown',
			(event): void => {
				if (event.target instanceof Node && !this.contains(event.target)) this.close();
			},
			{ signal },
		);
		document.addEventListener(
			'keydown',
			(event): void => {
				if (
					event.key !== '/' ||
					event.defaultPrevented ||
					event.ctrlKey ||
					event.metaKey ||
					event.altKey
				)
					return;
				if (
					event.target instanceof Element &&
					event.target.closest('input,textarea,select,button,[contenteditable],ex-comments')
				)
					return;
				if (document.querySelector('ex-directory-filters') !== this) return;
				event.preventDefault();
				this.input?.focus();
			},
			{ signal },
		);
		const resize = new ResizeObserver((): void => {
			if (!this.panel || this.panel.hidden) return;
			if (this.canSplit() !== this.split && !this.datesOpen) this.renderChoices();
			else this.alignPanel();
		});
		if (this.panel?.parentElement) resize.observe(this.panel.parentElement);
		signal.addEventListener('abort', (): void => resize.disconnect(), { once: true });
		window.addEventListener('scroll', (): void => this.alignPanel(), { signal });
		window.addEventListener(
			'popstate',
			(): void => {
				if (!this.data) return;
				this.selected = readDirectoryFilters(this.data, new URL(location.href).searchParams);
				this.close();
				this.refresh();
			},
			{ signal },
		);
	}

	disconnectedCallback(): void {
		this.events?.abort();
	}

	private mountControls(): void {
		this.querySelector(':scope > .ex-directory-controls')?.remove();
		this.querySelector(':scope > .ex-directory-empty')?.remove();
		const controls = document.createElement('div');
		controls.className = 'ex-directory-controls';
		const bar = document.createElement('div');
		bar.className = 'ex-directory-filter-bar';
		this.tokens = document.createElement('div');
		this.tokens.className = 'ex-directory-tokens';
		this.input = document.createElement('input');
		this.input.type = 'text';
		this.input.autocomplete = 'off';
		this.input.setAttribute('role', 'combobox');
		this.input.setAttribute('aria-label', 'Filter records');
		this.input.setAttribute('aria-keyshortcuts', '/');
		this.input.setAttribute('aria-autocomplete', 'list');
		this.input.setAttribute('aria-controls', this.listId);
		this.input.setAttribute('aria-expanded', 'false');
		const shortcut = document.createElement('kbd');
		shortcut.textContent = '/';
		shortcut.className = 'ex-directory-shortcut';
		shortcut.title = 'Press / to focus filters';
		const search = document.createElement('div');
		search.className = 'ex-directory-search';
		search.innerHTML = icon('magnifying-glass');
		search.append(this.input, shortcut);
		bar.append(this.tokens, search);
		this.panel = document.createElement('div');
		this.panel.className = 'ex-directory-panel';
		this.panel.hidden = true;
		this.list = document.createElement('div');
		this.list.id = this.listId;
		this.list.className = 'ex-directory-options';
		this.list.setAttribute('role', 'listbox');
		this.list.setAttribute('aria-label', 'Filter options');
		this.list.setAttribute('aria-multiselectable', 'true');
		this.panel.append(this.list);
		const footer = document.createElement('div');
		footer.className = 'ex-directory-filter-footer';
		this.count = document.createElement('p');
		this.count.className = 'ex-directory-count';
		this.count.setAttribute('role', 'status');
		this.clear = document.createElement('button');
		this.clear.type = 'button';
		this.clear.className = 'ex-directory-clear';
		this.clear.textContent = 'Clear all';
		footer.append(this.count, this.clear);
		const anchor = document.createElement('div');
		anchor.className = 'ex-directory-filter-anchor';
		anchor.append(bar, this.panel);
		controls.append(footer, anchor);
		this.empty = document.createElement('p');
		this.empty.className = 'ex-directory-empty';
		this.prepend(controls);
		this.append(this.empty);
	}

	private open(): void {
		if (!this.panel || !this.input) return;
		if (this.datesOpen) this.resetDatePanel();
		this.panel.hidden = false;
		this.input.setAttribute('aria-expanded', 'true');
		this.renderChoices();
		this.alignPanel();
	}

	private close(): void {
		if (!this.panel || !this.input) return;
		this.panel.hidden = true;
		this.input.setAttribute('aria-expanded', 'false');
		this.input.removeAttribute('aria-activedescendant');
		this.input.value = '';
		this.facet = undefined;
		this.previewFacet = undefined;
		this.resetDatePanel();
	}

	private resetDatePanel(): void {
		this.panel?.querySelector('.ex-directory-date-panel')?.remove();
		if (this.list) {
			this.list.hidden = false;
			this.list.setAttribute('role', 'listbox');
			this.list.setAttribute('aria-multiselectable', 'true');
		}
		this.panel?.classList.remove('ex-directory-date-split');
		this.datesOpen = false;
		if (this.panel && !this.panel.hidden) this.input?.setAttribute('aria-expanded', 'true');
	}

	private refresh(enterValues = false): void {
		if (!this.data || !this.count || !this.empty || !this.clear || !this.input) return;
		this.renderTokens();
		let visible = 0;
		const now = Date.now();
		for (const [index, row] of this.rows.entries()) {
			const record = this.data.rows[index];
			row.hidden = !record || !directoryRowMatches(record, this.selected, now);
			if (!row.hidden) visible++;
		}
		this.count.textContent = `${visible} of ${this.rows.length} records`;
		this.clear.disabled = this.selected.size === 0;
		this.empty.textContent =
			this.selected.get('range')?.[0] === 'last-hour'
				? 'No timestamped records match these filters in the last hour.'
				: this.selected.size
					? 'No records match these filters. Remove a filter or clear all.'
					: 'No records are registered.';
		this.empty.hidden = visible !== 0;
		const [firstFacet] = this.data.facets;
		this.input.placeholder = this.selected.size
			? 'Add a filter…'
			: this.data.facets.length === 1 && firstFacet && !this.data.date
				? `Filter by ${firstFacet.label.toLocaleLowerCase()}…`
				: 'Filter by project, milestone, date…';
		const url = new URL(location.href);
		url.search = writeDirectoryFilters(this.data, url.searchParams, this.selected).toString();
		if (url.href !== location.href) history.replaceState(history.state, '', url);
		if (this.panel && !this.panel.hidden && !this.datesOpen) this.renderChoices(enterValues);
	}

	private removeFilter(key: string, value: string): void {
		const remaining = (this.selected.get(key) ?? []).filter((item) => item !== value);
		if (remaining.length) this.selected.set(key, remaining);
		else this.selected.delete(key);
		this.refresh();
		this.input?.focus();
	}

	private renderTokens(): void {
		if (!this.tokens || !this.data) return;
		this.tokens.replaceChildren();
		for (const [key, values] of this.selected)
			for (const value of values) {
				const facet = this.data.facets.find((item) => item.key === key);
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
				button.addEventListener('click', (): void => this.removeFilter(key, value));
				button.addEventListener('keydown', (event): void => {
					if (event.key === 'Backspace' || event.key === 'Delete') {
						event.preventDefault();
						this.removeFilter(key, value);
					} else if (event.key === 'ArrowLeft') {
						event.preventDefault();
						if (button.previousElementSibling instanceof HTMLElement)
							button.previousElementSibling.focus();
					} else if (event.key === 'ArrowRight') {
						event.preventDefault();
						if (button.nextElementSibling instanceof HTMLElement) button.nextElementSibling.focus();
						else this.input?.focus();
					}
				});
				this.tokens.append(button);
			}
	}

	private optionsFor(facet: DirectoryFacet, query: string): FilterChoice[] {
		if (!this.data) return [];
		const data = this.data;
		return facet.options
			.filter(
				(option) =>
					!query ||
					`${facet.label} ${option.label} ${option.value}`.toLocaleLowerCase().includes(query),
			)
			.map((option): Extract<FilterChoice, { kind: 'value' }> => ({
				kind: 'value',
				facet,
				value: option.value,
				label: option.label,
				count: directoryOptionCount(data, this.selected, facet.key, option.value),
			}))
			.toSorted((left, right) => Number(left.count === 0) - Number(right.count === 0));
	}

	private canSplit(): boolean {
		return (this.panel?.parentElement?.clientWidth ?? 0) >= 624;
	}

	private renderChoices(enterValues = false): void {
		if (!this.data || !this.list || !this.input || !this.panel || this.datesOpen) return;
		const query = this.input.value.trim().toLocaleLowerCase();
		this.list.replaceChildren();
		this.panel.querySelector(':scope > .ex-directory-back')?.remove();
		this.split = this.canSplit();
		const showPanes = this.split && !query;
		this.panel.classList.remove('ex-directory-date-split');
		this.list.classList.toggle('ex-directory-options-split', showPanes);
		const facets: FilterChoice[] = this.data.facets.map((facet) => ({ kind: 'facet', facet }));
		if (this.data.date) facets.push({ kind: 'date' });
		const previewDate = showPanes && this.previewFacet === 'date';
		const currentFacet = previewDate
			? undefined
			: (this.facet ??
				(this.previewFacet === 'date' ? undefined : this.previewFacet) ??
				this.data.facets[0]);
		this.choices = showPanes
			? [...facets, ...(currentFacet ? this.optionsFor(currentFacet, '') : [])]
			: this.facet
				? this.optionsFor(this.facet, query)
				: query
					? this.data.facets.flatMap((facet) => this.optionsFor(facet, query))
					: facets;
		if (!showPanes && !this.facet && this.data.date && query && 'date range'.includes(query))
			this.choices.push({ kind: 'date' });
		const categories = document.createElement('div');
		const values = document.createElement('div');
		if (showPanes) {
			categories.className = 'ex-directory-categories';
			categories.setAttribute('role', 'group');
			categories.setAttribute('aria-label', 'Filter categories');
			values.className = 'ex-directory-values';
			values.setAttribute('role', 'group');
			values.setAttribute(
				'aria-label',
				previewDate ? 'Date range' : (currentFacet?.label ?? 'Values'),
			);
			const heading = document.createElement('div');
			heading.className = 'ex-directory-option-heading';
			heading.textContent = previewDate ? 'Date range' : (currentFacet?.label ?? 'Values');
			values.append(heading);
			if (previewDate) {
				const note = document.createElement('p');
				note.className = 'ex-directory-no-options';
				note.textContent = 'Choose Date range to set dates.';
				values.append(note);
			}
			this.list.append(categories, values);
		}
		if (this.facet && !showPanes) {
			const back = document.createElement('button');
			back.type = 'button';
			back.className = 'ex-directory-back';
			back.textContent = `‹ ${this.facet.label}`;
			back.addEventListener('click', (): void => {
				this.facet = undefined;
				if (this.input) {
					this.input.value = '';
					this.input.focus();
				}
				this.renderChoices();
			});
			this.panel.prepend(back);
		}
		let group: HTMLElement | undefined;
		let previous = '';
		for (const [index, choice] of this.choices.entries()) {
			const key = choice.kind === 'value' && !this.facet && !showPanes ? choice.facet.key : '';
			if (key && key !== previous) {
				group = document.createElement('div');
				group.className = 'ex-directory-option-group';
				group.setAttribute('role', 'group');
				const heading = document.createElement('div');
				heading.className = 'ex-directory-option-heading';
				if (choice.kind === 'value') {
					group.setAttribute('aria-label', choice.facet.label);
					heading.textContent = choice.facet.label;
				}
				group.append(heading);
				this.list.append(group);
				previous = key;
			}
			const button = document.createElement('button');
			button.type = 'button';
			button.tabIndex = -1;
			button.id = `${this.listId}-${index}`;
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
			const selected =
				choice.kind === 'value' &&
				(this.selected.get(choice.facet.key) ?? []).includes(choice.value);
			button.setAttribute('aria-selected', String(selected));
			button.classList.toggle(
				'ex-directory-current-facet',
				showPanes &&
					((choice.kind === 'facet' && choice.facet === currentFacet) ||
						(choice.kind === 'date' && previewDate)),
			);
			button.classList.toggle(
				'ex-directory-zero',
				choice.kind === 'value' && choice.count === 0 && !selected,
			);
			if (selected || choice.kind !== 'value')
				button.insertAdjacentHTML('beforeend', icon(selected ? 'check-circle' : 'caret-right'));
			button.addEventListener('mousedown', (event): void => event.preventDefault());
			button.addEventListener('click', (): void => this.choose(choice));
			const container = showPanes
				? choice.kind === 'value'
					? values
					: categories
				: key
					? (group ?? this.list)
					: this.list;
			container.append(button);
		}
		if (!this.choices.length) {
			const empty = document.createElement('p');
			empty.className = 'ex-directory-no-options';
			empty.textContent = 'No matching filters.';
			this.list.append(empty);
		}
		const start =
			showPanes && enterValues && this.choices.length > facets.length
				? facets.length
				: showPanes
					? Math.max(
							0,
							facets.findIndex(
								(choice) =>
									(choice.kind === 'facet' && choice.facet === currentFacet) ||
									(choice.kind === 'date' && previewDate),
							),
						)
					: 0;
		this.setActive(this.choices.length ? start : -1, false);
		this.alignPanel();
	}

	private alignPanel(): void {
		if (!this.panel || this.panel.hidden) return;
		const anchor = this.panel.parentElement;
		if (!anchor) return;
		const twoPanes = this.canSplit();
		this.panel.classList.toggle('ex-directory-panel-wide', twoPanes);
		if (this.datesOpen && this.list) {
			this.panel.classList.toggle('ex-directory-date-split', twoPanes);
			this.list.hidden = !twoPanes;
		}
		const bounds = anchor.getBoundingClientRect();
		const controlsTop = anchor.parentElement?.getBoundingClientRect().top ?? bounds.top;
		const below = Math.max(0, window.innerHeight - bounds.bottom - 12);
		const above = Math.max(0, controlsTop - 12);
		const maximum = Math.min(352, window.innerHeight * 0.55);
		const openAbove = below < maximum && above > below;
		const available = openAbove ? above : below;
		this.panel.style.insetBlockStart = openAbove ? 'auto' : 'calc(100% + 6px)';
		this.panel.style.insetBlockEnd = openAbove
			? `calc(100% + ${bounds.top - controlsTop + 6}px)`
			: 'auto';
		this.panel.style.maxBlockSize = `${Math.min(available, maximum + 32)}px`;
		if (this.list)
			this.list.style.maxBlockSize = `${Math.max(0, Math.min(available - 28, maximum))}px`;
	}

	private setActive(index: number, scroll: boolean): void {
		if (!this.input || !this.list) return;
		this.activeIndex = index;
		for (const option of this.list.querySelectorAll('[role="option"]'))
			option.classList.toggle('ex-directory-active', option.id === `${this.listId}-${index}`);
		const active =
			index < 0
				? undefined
				: this.list.querySelector<HTMLElement>(`[id="${this.listId}-${index}"]`);
		if (!active) {
			this.input.removeAttribute('aria-activedescendant');
			return;
		}
		this.input.setAttribute('aria-activedescendant', active.id);
		if (scroll) active.scrollIntoView({ block: 'nearest' });
	}

	private choose(choice: FilterChoice): void {
		if (!this.input) return;
		if (choice.kind === 'facet') {
			this.facet = choice.facet;
			this.previewFacet = choice.facet;
			this.input.value = '';
			this.renderChoices(true);
			this.input.focus({ preventScroll: true });
		} else if (choice.kind === 'date') {
			this.showDates();
		} else {
			const values = new Set(this.selected.get(choice.facet.key) ?? []);
			if (values.has(choice.value)) values.delete(choice.value);
			else values.add(choice.value);
			if (values.size) this.selected.set(choice.facet.key, [...values]);
			else this.selected.delete(choice.facet.key);
			if (!this.split || this.input.value) this.facet = undefined;
			else {
				this.facet = choice.facet;
				this.previewFacet = choice.facet;
			}
			this.input.value = '';
			this.refresh(this.split && this.facet !== undefined);
			if (this.split && this.facet) {
				const index = this.choices.findIndex(
					(candidate) =>
						candidate.kind === 'value' &&
						candidate.facet.key === choice.facet.key &&
						candidate.value === choice.value,
				);
				if (index >= 0) this.setActive(index, true);
			}
			this.input.focus({ preventScroll: true });
		}
	}

	private showDates(): void {
		if (!this.panel || !this.input || !this.list) return;
		this.datesOpen = true;
		this.input.setAttribute('aria-expanded', 'false');
		this.input.removeAttribute('aria-activedescendant');
		this.list.classList.remove('ex-directory-options-split');
		this.list.replaceChildren();
		for (const facet of this.data?.facets ?? []) {
			const category = document.createElement('button');
			category.type = 'button';
			category.className = 'ex-directory-option';
			category.append(filterCategoryLabel(facet.icon, facet.label));
			category.addEventListener('click', (): void => {
				this.resetDatePanel();
				this.choose({ kind: 'facet', facet });
			});
			this.list.append(category);
		}
		const current = document.createElement('span');
		current.className = 'ex-directory-option ex-directory-current-facet';
		current.append(filterCategoryLabel('clock', 'Date range'));
		this.list.append(current);
		this.list.removeAttribute('role');
		this.list.removeAttribute('aria-multiselectable');
		const returnToFilters = (): void => {
			this.resetDatePanel();
			if (this.input) this.input.value = '';
			this.refresh();
			this.input?.focus({ preventScroll: true });
		};
		const clearBounds = (): void => {
			for (const key of ['range', 'from', 'to']) this.selected.delete(key);
		};
		const datePanel = directoryDatePicker(this.selected, {
			choosePreset: (preset): void => {
				clearBounds();
				this.selected.set('range', [preset]);
				returnToFilters();
			},
			applyCustom: (from, to): void => {
				clearBounds();
				if (from) this.selected.set('from', [from]);
				if (to) this.selected.set('to', [to]);
				returnToFilters();
			},
			back: returnToFilters,
		});
		this.panel.append(datePanel);
		this.alignPanel();
		datePanel
			.querySelector<HTMLElement>(
				'.ex-directory-date-presets:not([hidden]) button, .ex-directory-date-fields:not([hidden]) input',
			)
			?.focus({ preventScroll: true });
	}

	private onInputKey(event: KeyboardEvent): void {
		if (!this.input || !this.panel) return;
		const split = this.list?.classList.contains('ex-directory-options-split') && !this.panel.hidden;
		const active = this.choices[this.activeIndex];
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (this.panel.hidden) this.open();
			else {
				const indexes = this.choices.flatMap((choice, index) =>
					!split || (choice.kind === 'value') === (active?.kind === 'value') ? [index] : [],
				);
				const next =
					indexes[
						(indexes.indexOf(this.activeIndex) +
							(event.key === 'ArrowDown' ? 1 : -1) +
							indexes.length) %
							indexes.length
					];
				if (next !== undefined) {
					const choice = this.choices[next];
					if (split && choice && choice.kind !== 'value') {
						this.facet = undefined;
						this.previewFacet = choice.kind === 'date' ? 'date' : choice.facet;
						this.renderChoices();
					} else this.setActive(next, true);
				}
			}
		} else if (
			split &&
			!this.input.value &&
			event.key === 'ArrowRight' &&
			active?.kind !== 'value'
		) {
			event.preventDefault();
			if (active) this.choose(active);
		} else if (
			split &&
			!this.input.value &&
			event.key === 'ArrowLeft' &&
			active?.kind === 'value'
		) {
			event.preventDefault();
			this.facet = undefined;
			this.renderChoices();
		} else if (event.key === 'Enter' && !this.panel.hidden) {
			event.preventDefault();
			if (active) this.choose(active);
		} else if (event.key === 'Escape' && !this.panel.hidden) {
			event.preventDefault();
			if (this.input.value) {
				this.input.value = '';
				this.renderChoices();
			} else this.close();
		} else if (event.key === 'Backspace' && !this.input.value) {
			if (this.facet) {
				event.preventDefault();
				this.facet = undefined;
				this.renderChoices();
			} else {
				const token = this.tokens?.lastElementChild;
				if (token instanceof HTMLElement) {
					event.preventDefault();
					token.focus();
				}
			}
		} else if (
			event.key === 'ArrowLeft' &&
			!this.input.value &&
			this.tokens?.lastElementChild instanceof HTMLElement
		) {
			event.preventDefault();
			this.tokens.lastElementChild.focus();
		} else if (event.key === 'Tab') this.close();
	}
}
