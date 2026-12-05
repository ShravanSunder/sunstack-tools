import {
	directoryFilterSchema,
	directoryDateIsValid,
	directoryOptionCount,
	directoryRowMatches,
	readDirectoryFilters,
	writeDirectoryFilters,
	type DirectoryFacet,
	type DirectoryFilterData,
} from '../core/directory-filters.ts';
import { reportIssue } from '../core/issues.ts';
import { icon } from '../design-documents/document-markup.ts';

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
	private datesOpen = false;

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
		window.addEventListener('resize', (): void => this.alignPanel(), { signal });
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
		this.input.setAttribute('aria-autocomplete', 'list');
		this.input.setAttribute('aria-controls', this.listId);
		this.input.setAttribute('aria-expanded', 'false');
		const shortcut = document.createElement('kbd');
		shortcut.textContent = '/';
		shortcut.className = 'ex-directory-shortcut';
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
		controls.append(bar, footer, this.panel);
		this.empty = document.createElement('p');
		this.empty.className = 'ex-directory-empty';
		this.prepend(controls);
		this.append(this.empty);
	}

	private open(): void {
		if (!this.panel || !this.input) return;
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
		this.resetDatePanel();
	}

	private resetDatePanel(): void {
		this.panel?.querySelector('.ex-directory-date-panel')?.remove();
		if (this.list) this.list.hidden = false;
		this.datesOpen = false;
		if (this.panel && !this.panel.hidden) this.input?.setAttribute('aria-expanded', 'true');
	}

	private refresh(): void {
		if (!this.data || !this.count || !this.empty || !this.clear || !this.input) return;
		this.renderTokens();
		let visible = 0;
		for (const [index, row] of this.rows.entries()) {
			const record = this.data.rows[index];
			row.hidden = !record || !directoryRowMatches(record, this.selected);
			if (!row.hidden) visible++;
		}
		this.count.textContent = `${visible} of ${this.rows.length} records`;
		this.clear.disabled = this.selected.size === 0;
		this.empty.textContent = this.selected.size
			? 'No records match these filters. Remove a filter or clear all.'
			: 'No records are registered.';
		this.empty.hidden = visible !== 0;
		this.input.placeholder = this.selected.size
			? 'Add a filter…'
			: 'Filter by project, milestone, date…';
		const url = new URL(location.href);
		url.search = writeDirectoryFilters(this.data, url.searchParams, this.selected).toString();
		if (url.href !== location.href) history.replaceState(history.state, '', url);
		if (this.panel && !this.panel.hidden && !this.datesOpen) this.renderChoices();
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
				const label = `${facet?.label ?? (key === 'from' ? 'From' : 'To')}: ${option?.label ?? value}`;
				const unknown = date ? !directoryDateIsValid(value) : !option;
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

	private renderChoices(): void {
		if (!this.data || !this.list || !this.input || !this.panel || this.datesOpen) return;
		const query = this.input.value.trim().toLocaleLowerCase();
		this.list.replaceChildren();
		this.panel.querySelector(':scope > .ex-directory-back')?.remove();
		this.choices = this.facet
			? this.optionsFor(this.facet, query)
			: query
				? this.data.facets.flatMap((facet) => this.optionsFor(facet, query))
				: this.data.facets.map((facet) => ({ kind: 'facet', facet }));
		if (!this.facet && this.data.date && (!query || 'date range'.includes(query)))
			this.choices.push({ kind: 'date' });
		if (this.facet) {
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
			const key = choice.kind === 'value' && !this.facet ? choice.facet.key : '';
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
			const label = document.createElement('span');
			label.textContent =
				choice.kind === 'date'
					? 'Date range'
					: choice.kind === 'facet'
						? choice.facet.label
						: choice.label;
			button.append(label);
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
				'ex-directory-zero',
				choice.kind === 'value' && choice.count === 0 && !selected,
			);
			if (selected || choice.kind !== 'value')
				button.insertAdjacentHTML('beforeend', icon(selected ? 'check-circle' : 'caret-right'));
			button.addEventListener('mousedown', (event): void => event.preventDefault());
			button.addEventListener('click', (): void => this.choose(choice));
			(key ? (group ?? this.list) : this.list).append(button);
		}
		if (!this.choices.length) {
			const empty = document.createElement('p');
			empty.className = 'ex-directory-no-options';
			empty.textContent = 'No matching filters.';
			this.list.append(empty);
		}
		this.setActive(this.choices.length ? 0 : -1, false);
		this.alignPanel();
	}

	private alignPanel(): void {
		if (!this.panel || this.panel.hidden) return;
		const controls = this.panel.parentElement;
		if (!controls) return;
		const bounds = controls.getBoundingClientRect();
		const below = Math.max(0, window.innerHeight - bounds.bottom - 12);
		const above = Math.max(0, bounds.top - 12);
		const maximum = Math.min(352, window.innerHeight * 0.55);
		const openAbove = below < maximum && above > below;
		const available = openAbove ? above : below;
		this.panel.style.insetBlockStart = openAbove ? 'auto' : 'calc(100% + 6px)';
		this.panel.style.insetBlockEnd = openAbove ? 'calc(100% + 6px)' : 'auto';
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
			this.input.value = '';
			this.renderChoices();
			this.input.focus({ preventScroll: true });
		} else if (choice.kind === 'date') {
			this.showDates();
		} else {
			const values = new Set(this.selected.get(choice.facet.key) ?? []);
			if (values.has(choice.value)) values.delete(choice.value);
			else values.add(choice.value);
			if (values.size) this.selected.set(choice.facet.key, [...values]);
			else this.selected.delete(choice.facet.key);
			this.facet = undefined;
			this.input.value = '';
			this.refresh();
			this.input.focus({ preventScroll: true });
		}
	}

	private showDates(): void {
		if (!this.panel || !this.input || !this.list) return;
		this.datesOpen = true;
		this.input.setAttribute('aria-expanded', 'false');
		this.input.removeAttribute('aria-activedescendant');
		this.list.hidden = true;
		const datePanel = document.createElement('div');
		datePanel.className = 'ex-directory-date-panel';
		const back = document.createElement('button');
		back.type = 'button';
		back.textContent = '‹ Date range';
		back.className = 'ex-directory-back';
		const returnToFilters = (): void => {
			this.resetDatePanel();
			this.renderChoices();
			this.input?.focus();
		};
		back.addEventListener('click', returnToFilters);
		datePanel.append(back);
		for (const [key, labelText] of [
			['from', 'From'],
			['to', 'To'],
		] as const) {
			const label = document.createElement('label');
			label.textContent = labelText;
			const input = document.createElement('input');
			input.type = 'date';
			input.value = this.selected.get(key)?.[0] ?? '';
			input.addEventListener('change', (): void => {
				if (input.value) this.selected.set(key, [input.value]);
				else this.selected.delete(key);
				this.refresh();
			});
			label.append(input);
			datePanel.append(label);
		}
		const done = document.createElement('button');
		done.type = 'button';
		done.textContent = 'Done';
		done.addEventListener('click', returnToFilters);
		datePanel.append(done);
		datePanel.addEventListener('keydown', (event): void => {
			if (event.key === 'Escape') {
				event.preventDefault();
				returnToFilters();
			}
		});
		this.panel.append(datePanel);
		this.alignPanel();
		datePanel.querySelector<HTMLInputElement>('input')?.focus();
	}

	private onInputKey(event: KeyboardEvent): void {
		if (!this.input || !this.panel) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (this.panel.hidden) this.open();
			else if (this.choices.length)
				this.setActive(
					(this.activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + this.choices.length) %
						this.choices.length,
					true,
				);
		} else if (event.key === 'Enter' && !this.panel.hidden) {
			event.preventDefault();
			const choice = this.choices[this.activeIndex];
			if (choice) this.choose(choice);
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
