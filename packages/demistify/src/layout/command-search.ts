import {
	searchDocumentDestinations,
	type SearchDestination,
	type SearchScope,
} from '../core/document-search.ts';
import { createIconButton, createPhosphorIcon } from '../core/icons.ts';
import type { MapKind } from '../core/map-kind.ts';
import { registerReaderControl } from './reader-controls.ts';
import { resolveTarget } from './target-resolution.ts';

const flatSearchGroups = ['Pages and headings', 'Walkthroughs', 'Map'] as const;
const hierarchicalSearchGroups = [
	'Pages',
	'Headings',
	'Walkthroughs',
	'Milestones',
	'Projects',
	'Deliverables',
	'Needs',
	'Rules',
	'Realizations',
	'Checks',
	'Decisions',
	'Work',
	'Assumptions',
	'Initiative',
	'Groups',
	'Guides',
	'Map',
] as const;
type SearchGroup = (typeof flatSearchGroups)[number] | (typeof hierarchicalSearchGroups)[number];
const mapGroups = {
	milestone: 'Milestones',
	project: 'Projects',
	deliverable: 'Deliverables',
	need: 'Needs',
	rule: 'Rules',
	realization: 'Realizations',
	check: 'Checks',
	decision: 'Decisions',
	issue: 'Work',
	assumption: 'Assumptions',
	initiative: 'Initiative',
	group: 'Groups',
	guide: 'Guides',
} satisfies Record<MapKind, SearchGroup>;
const destinationGroups = {
	page: 'Pages and headings',
	heading: 'Pages and headings',
	walkthrough: 'Walkthroughs',
	journey: 'Walkthroughs',
	map: 'Map',
} satisfies Record<SearchDestination['kind'], SearchGroup>;
const destinationIcons = {
	page: 'files',
	heading: 'article',
	walkthrough: 'compass',
	journey: 'images',
	map: 'map-trifold',
} satisfies Record<SearchDestination['kind'], string>;

function pageAddress(href: string): string {
	const url = new URL(href, document.baseURI);
	return url.origin + url.pathname.replace(/\/index\.html$/, '/');
}

/** One native dialog owns search interaction; existing document targets own navigation. */
export class DocumentSearch {
	readonly dialog = document.createElement('dialog');
	readonly trigger = createIconButton('magnifying-glass', 'Search documents', (): void =>
		this.open('all', this.trigger),
	);
	private readonly input = document.createElement('input');
	private readonly results = document.createElement('div');
	private readonly status = document.createElement('span');
	private events = new AbortController();
	private destinations: readonly SearchDestination[] = [];
	private matches: readonly SearchDestination[] = [];
	private browsePages: readonly SearchDestination[] = [];
	private pagesByAddress: ReadonlyMap<string, SearchDestination> = new Map();
	private scope: SearchScope = 'all';
	private selected = 0;
	private restoreFocus: HTMLElement | undefined;
	private unregisterControl: (() => void) | undefined;

	constructor(
		private readonly entries: () => readonly SearchDestination[],
		private readonly hierarchy?: readonly SearchDestination[],
	) {
		this.trigger.classList.add('ex-search-trigger');
		const shortcut = document.createElement('kbd');
		shortcut.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl-K';
		shortcut.setAttribute('aria-hidden', 'true');
		this.trigger.append(shortcut);
		this.dialog.className = 'ex-command-dialog';
		this.dialog.setAttribute('aria-label', 'Search documents');
		this.input.type = 'search';
		this.input.autocomplete = 'off';
		this.input.setAttribute('role', 'combobox');
		this.input.setAttribute('aria-label', 'Search documents');
		this.input.setAttribute('aria-autocomplete', 'list');
		this.input.setAttribute('aria-controls', 'ex-command-results');
		this.input.setAttribute('aria-expanded', 'true');
		this.results.id = 'ex-command-results';
		this.results.className = 'ex-command-results';
		this.results.setAttribute('role', 'listbox');
		this.results.setAttribute('aria-label', 'Destinations');
		const header = document.createElement('header');
		header.append(
			createPhosphorIcon('magnifying-glass'),
			this.input,
			createIconButton('x', 'Close search', (): void => this.dialog.close()),
		);
		const footer = document.createElement('footer');
		footer.append('↑ ↓ to move · ↵ to open', this.status);
		this.status.setAttribute('role', 'status');
		this.dialog.append(header, this.results, footer);
		this.input.addEventListener('input', (): void => this.render());
		this.dialog.addEventListener('click', (event): void => {
			if (event.target === this.dialog) this.dialog.close();
		});
		this.dialog.addEventListener('close', (): void =>
			this.restoreFocus?.focus({ preventScroll: true }),
		);
		this.dialog.addEventListener('keydown', (event): void => this.handleDialogKey(event));
	}

	connect(): void {
		this.events.abort();
		this.events = new AbortController();
		this.unregisterControl?.();
		this.unregisterControl = registerReaderControl('search', this.trigger);
		document.body.append(this.dialog);
		const { signal } = this.events;
		document.addEventListener('keydown', (event): void => this.handleShortcut(event), { signal });
		document.addEventListener(
			'keyup',
			(event): void => {
				if (event.key === 'Alt') this.showHints(false);
			},
			{ signal },
		);
		window.addEventListener('blur', (): void => this.showHints(false), { signal });
	}

	disconnect(): void {
		this.events.abort();
		this.unregisterControl?.();
		this.unregisterControl = undefined;
		this.dialog.remove();
	}

	open(scope: SearchScope, trigger?: HTMLElement): void {
		this.scope = scope;
		this.restoreFocus =
			trigger ??
			(document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
		this.destinations = this.withHierarchy(this.entries());
		this.input.value = '';
		this.input.placeholder =
			scope === 'walkthroughs'
				? 'Find a walkthrough'
				: scope === 'pages'
					? 'Find a page'
					: 'Search collection';
		this.render();
		if (!this.dialog.open) this.dialog.showModal();
		this.input.focus();
	}

	private showHints(visible: boolean): void {
		document.documentElement.toggleAttribute('data-shortcut-hints', visible);
	}

	private withHierarchy(entries: readonly SearchDestination[]): readonly SearchDestination[] {
		if (!this.hierarchy) return entries;
		const current = new URL(location.href);
		current.hash = '';
		const currentAddress = pageAddress(current.href);
		this.browsePages = this.hierarchy.map((page) =>
			pageAddress(page.href) === currentAddress ? { ...page, href: current.href } : page,
		);
		const pages = new Map(this.browsePages.map((page) => [pageAddress(page.href), page]));
		this.pagesByAddress = pages;
		return [
			...this.browsePages,
			...entries.flatMap((entry): SearchDestination[] => {
				if (entry.kind === 'page') return pages.has(pageAddress(entry.href)) ? [] : [entry];
				if (entry.kind === 'heading') {
					const page = pages.get(pageAddress(entry.href));
					if (!page?.ancestors.length) return [entry];
					return [
						{
							...entry,
							searchContext: [...page.ancestors.slice(1), page.title, entry.searchContext].join(
								' ',
							),
						},
					];
				}
				if (entry.kind !== 'map') return [entry];
				const destination = new URL(entry.href, document.baseURI);
				if (pageAddress(destination.href) !== currentAddress || destination.search) return [entry];
				return [{ ...entry, href: `${current.href}${destination.hash}` }];
			}),
		];
	}

	private groupFor(entry: SearchDestination): SearchGroup {
		if (!this.hierarchy) return destinationGroups[entry.kind];
		if (entry.kind === 'page') return 'Pages';
		if (entry.kind === 'heading') return 'Headings';
		return entry.kind === 'map' && entry.mapKind
			? mapGroups[entry.mapKind]
			: destinationGroups[entry.kind];
	}

	private handleShortcut(event: KeyboardEvent): void {
		if (event.key === 'Alt') this.showHints(true);
		if (event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey) return;
		const target = event.target instanceof Element ? event.target : null;
		const command = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
		if (
			target?.closest(
				'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
			) &&
			!(command && target.closest('.ex-navigation-map'))
		)
			return;
		if (!command && target?.closest('.ex-drawer, .ex-inspect-dialog')) return;
		if (
			this.dialog.open ||
			document.querySelector('dialog[open], :popover-open:not(.ex-drawer[data-presentation="map"])')
		)
			return;
		const key = !event.metaKey && !event.ctrlKey ? event.key.toLowerCase() : '';
		if (!command && key !== 'p' && key !== 'w') return;
		event.preventDefault();
		if (key === 'p') {
			const pages = document.querySelector('.ex-pages-trigger');
			if (pages instanceof HTMLButtonElement) {
				pages.focus({ preventScroll: true });
				pages.click();
			}
			return;
		}
		const scope = command ? 'all' : 'walkthroughs';
		this.open(scope);
	}

	private handleDialogKey(event: KeyboardEvent): void {
		if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			this.dialog.close();
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			this.select(this.selected + (event.key === 'ArrowDown' ? 1 : -1));
		} else if (event.key === 'Enter') {
			event.preventDefault();
			this.activate(this.matches[this.selected]);
		} else if (this.scope !== 'all' && !this.input.value && /^[1-9]$/.test(event.key)) {
			const entry = this.matches[Number(event.key) - 1];
			if (entry) {
				event.preventDefault();
				this.activate(entry);
			}
		}
	}

	private render(): void {
		const browsingHierarchy = Boolean(
			this.hierarchy && this.scope === 'all' && !this.input.value.trim(),
		);
		this.matches = browsingHierarchy
			? this.browsePages
			: searchDocumentDestinations(this.destinations, this.input.value, this.scope);
		this.results.replaceChildren();
		const searchGroups = this.hierarchy ? hierarchicalSearchGroups : flatSearchGroups;
		this.matches = searchGroups.flatMap((group): SearchDestination[] =>
			this.matches.filter((entry): boolean => this.groupFor(entry) === group),
		);
		const sections = new Map<SearchGroup, HTMLElement>();
		for (const [index, group] of searchGroups.entries()) {
			if (!this.matches.some((entry): boolean => this.groupFor(entry) === group)) continue;
			const section = document.createElement('div');
			section.setAttribute('role', 'group');
			const label = document.createElement('div');
			label.className = 'ex-command-group-title';
			label.id = `ex-command-group-${index}`;
			label.textContent = group;
			section.setAttribute('aria-labelledby', label.id);
			section.append(label);
			this.results.append(section);
			sections.set(group, section);
		}
		const home = this.destinations.find((entry): boolean => entry.kind === 'page');
		const currentAddress = pageAddress(location.href);
		for (const [index, entry] of this.matches.entries()) {
			const row = document.createElement('a');
			row.href = new URL(entry.href, document.baseURI).href;
			row.id = `ex-command-result-${index}`;
			row.setAttribute('role', 'option');
			const headingPage =
				entry.kind === 'heading' ? this.pagesByAddress.get(pageAddress(row.href)) : undefined;
			const path = headingPage
				? [...headingPage.ancestors, headingPage.title, ...entry.ancestors]
				: entry.kind === 'page' || (entry.kind === 'map' && entry.mapKind)
					? entry.ancestors
					: [entry.pageTitle, ...entry.ancestors];
			row.setAttribute(
				'aria-label',
				[[...path, entry.title].join(' › '), entry.description].filter(Boolean).join(' '),
			);
			row.tabIndex = -1;
			if (entry.kind === 'page' && pageAddress(row.href) === currentAddress)
				row.setAttribute('aria-current', 'page');
			row.append(
				createPhosphorIcon(entry.icon ?? (entry === home ? 'house' : destinationIcons[entry.kind])),
			);
			const copy = document.createElement('div');
			const title = document.createElement('strong');
			title.textContent = entry.title;
			copy.append(title);
			if (browsingHierarchy) {
				row.style.setProperty('--ex-search-page-depth', String(entry.ancestors.length));
				row.classList.add('ex-command-tree-row');
			}
			if (path.length) {
				const context = document.createElement('span');
				context.className = 'ex-command-context';
				context.textContent = path.join(' › ');
				copy.append(context);
			}
			if (entry.description) {
				const description = document.createElement('span');
				description.textContent = entry.description;
				copy.append(description);
			}
			row.append(copy);
			if (this.scope !== 'all' && !this.input.value && index < 9) {
				const hint = document.createElement('kbd');
				hint.textContent = String(index + 1);
				row.append(hint);
			}
			row.addEventListener('click', (event): void => {
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				event.preventDefault();
				this.activate(entry);
			});
			sections.get(this.groupFor(entry))?.append(row);
		}
		if (!this.matches.length) {
			const empty = document.createElement('p');
			empty.textContent = 'No matching destinations.';
			this.results.append(empty);
		}
		this.status.textContent = `${this.matches.length} results`;
		this.select(0);
	}

	private select(index: number): void {
		this.selected = Math.max(0, Math.min(this.matches.length - 1, index));
		const rows = [...this.results.querySelectorAll<HTMLElement>('[role="option"]')];
		for (const [rowIndex, row] of rows.entries())
			row.setAttribute('aria-selected', String(rowIndex === this.selected));
		const selected = rows[this.selected];
		if (selected) {
			this.input.setAttribute('aria-activedescendant', selected.id);
			selected.scrollIntoView({ block: 'nearest' });
		} else this.input.removeAttribute('aria-activedescendant');
	}

	private activate(entry: SearchDestination | undefined): void {
		if (!entry) return;
		const destination = new URL(entry.href, document.baseURI);
		this.restoreFocus = undefined;
		this.dialog.close();
		const current = new URL(location.href);
		if (
			destination.origin !== current.origin ||
			destination.pathname !== current.pathname ||
			destination.search !== current.search
		) {
			location.assign(destination.href);
			return;
		}
		const fragment = decodeURIComponent(destination.hash.slice(1));
		const presentation = document.getElementById(fragment);
		if (presentation?.localName === 'ex-presentation') {
			presentation.dispatchEvent(new Event('presentation-start'));
			return;
		}
		if (!fragment) {
			history.pushState(null, '', destination.href);
			window.scrollTo({ top: 0, behavior: 'instant' });
			return;
		}
		void resolveTarget(fragment).then((target): void => {
			if (!target) return;
			history.pushState(null, '', destination.href);
			target.scrollIntoView({ block: 'start', behavior: 'instant' });
			if (target instanceof HTMLElement) {
				target.tabIndex = -1;
				target.focus({ preventScroll: true });
			}
		});
	}
}
