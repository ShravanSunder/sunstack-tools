import { createIconButton, createPhosphorIcon } from '../core/icons.ts';
import {
	navigationTargetHref,
	sharedMapReference,
	type SharedMapNode,
	type SharedNavigation,
} from '../core/shared-navigation.ts';
import { MapIsland } from '../islands/map.ts';

function focusMapRow(row: HTMLElement | undefined): void {
	row?.focus();
	row?.scrollIntoView({ block: 'nearest' });
}

function mapPageAddress(address: URL): string {
	return address.origin + address.pathname.replace(/\/index\.html$/, '/');
}

function placeMilestoneItem(node: SharedMapNode, placement: string): SharedMapNode {
	return {
		...node,
		id: node.id && `${placement}:${node.id}`,
		children: node.children.map((child) => placeMilestoneItem(child, placement)),
	};
}

// Milestone and project placements use the same deliverable items, with independent row IDs.
function mapFacets(nodes: readonly SharedMapNode[]): readonly SharedMapNode[] {
	const deliverables = new Map<string, SharedMapNode>();
	function collect(node: SharedMapNode): void {
		if (node.kind === 'deliverable' && node.id && !node.ref) deliverables.set(node.id, node);
		node.children.forEach(collect);
	}
	nodes.forEach(collect);

	function project(node: SharedMapNode): SharedMapNode {
		if (node.kind !== 'milestone') return { ...node, children: node.children.map(project) };
		// Previously generated registries grouped milestone entries by project.
		const entries = node.children.flatMap((child) =>
			child.kind === 'group' && child.id?.startsWith(`group:${node.id}:`)
				? child.children
				: [child],
		);
		return {
			...node,
			children: entries.map((entry) => {
				const full = entry.ref ? deliverables.get(entry.ref) : undefined;
				if (!full || !entry.id) return entry;
				const placement = entry.id;
				return Object.assign({}, entry, {
					children: full.children.map((child) => placeMilestoneItem(child, placement)),
				});
			}),
		};
	}
	return nodes.map(project);
}

interface MapRow {
	readonly node: SharedMapNode;
	readonly rowId: string;
	readonly href: string | undefined;
	readonly searchText: string;
	readonly children: readonly MapRow[];
}

interface MapFilter {
	readonly query: string;
	readonly limit: number;
	matches: number;
}

const mapResultBatch = 100;

/** Shared Maps show relationships in full; the page outline remains independent. */
export function createSharedMap(props: {
	readonly scope: HTMLElement;
	readonly navigation: SharedNavigation;
	readonly sourceUrl: string;
}): MapIsland {
	const { scope, navigation, sourceUrl } = props;
	const content = document.createElement('div');
	content.className = 'ex-navigation-map';
	const search = document.createElement('label');
	search.className = 'ex-navigation-map-search';
	const input = document.createElement('input');
	input.type = 'search';
	input.placeholder = 'Search groups and requirements';
	input.setAttribute('aria-label', input.placeholder);
	search.append(createPhosphorIcon('magnifying-glass'), input);
	const results = document.createElement('div');
	results.className = 'ex-navigation-map-results';
	const empty = document.createElement('p');
	empty.className = 'ex-navigation-map-empty';
	empty.textContent = 'No matching groups or requirements.';
	empty.setAttribute('role', 'status');
	const moreMatches = document.createElement('button');
	moreMatches.type = 'button';
	moreMatches.className = 'ex-navigation-map-more';
	content.append(search, results, empty);
	const collapsedBranches = new Set<string>();
	const ancestorsByRow = new Map<string, readonly string[]>();
	let indexedRows: readonly MapRow[] | undefined;
	let currentRow: string | undefined;
	let matchLimit = mapResultBatch;
	let searchQueued = false;

	function prepareRows(): readonly MapRow[] {
		if (indexedRows) return indexedRows;
		const here = new URL(location.href);
		const herePage = mapPageAddress(here);
		const destinationPages = new Map(
			navigation.pages.map((page) => [page.id, new URL(page.href, sourceUrl)]),
		);
		let currentRank = 0;

		function indexBranches(
			nodes: readonly SharedMapNode[],
			path: readonly number[],
			ancestors: readonly string[],
			withinReference = false,
		): MapRow[] {
			return nodes.map((node, index) => {
				const position = [...path, index];
				const rowId = sharedMapReference(position, node.id);
				ancestorsByRow.set(rowId, ancestors);
				// Open through each milestone and project. Deliverables start visible but folded.
				if (node.id && path.length >= 3 && node.children.length) collapsedBranches.add(rowId);
				const referencePlacement = withinReference || Boolean(node.ref);
				const destination = node.target && destinationPages.get(node.target.page);
				const href = node.target
					? navigationTargetHref(navigation, node.target, sourceUrl)
					: undefined;
				if (
					node.id &&
					href &&
					!referencePlacement &&
					destination &&
					mapPageAddress(destination) === herePage
				) {
					const { hash } = new URL(href);
					const rank = hash === here.hash ? 2 : hash ? 0 : 1;
					if (rank > currentRank) {
						currentRank = rank;
						currentRow = rowId;
					}
				}
				return {
					node,
					rowId,
					href,
					searchText: [node.title, node.description, node.searchContext, node.id]
						.join(' ')
						.toLocaleLowerCase(),
					children: indexBranches(
						node.children,
						position,
						[...ancestors, rowId],
						referencePlacement,
					),
				};
			});
		}
		const entries = indexBranches(mapFacets(navigation.map), [], []);
		if (!currentRow) {
			const currentPage = navigation.pages.find((page) => {
				const address = destinationPages.get(page.id);
				return address && mapPageAddress(address) === herePage;
			});
			const [project, pageId] = currentPage?.id.split('/') ?? [];
			// A qualified page can sit under its project even when the map links to specific records only.
			const projectRow = sharedMapReference([], `project:${project}`);
			if (project && pageId && ancestorsByRow.has(projectRow)) currentRow = projectRow;
		}
		if (currentRow) {
			for (const ancestor of ancestorsByRow.get(currentRow) ?? [])
				collapsedBranches.delete(ancestor);
		}
		indexedRows = entries;
		return entries;
	}

	function renderRows(entries: readonly MapRow[], filter?: MapFilter): HTMLLIElement[] {
		return entries.flatMap((entry) => {
			const item = renderRow(entry, filter);
			return item ? [item] : [];
		});
	}

	function renderRow(entry: MapRow, filter?: MapFilter): HTMLLIElement | undefined {
		const { node, rowId, href } = entry;
		let matches = true;
		if (filter) {
			const ownMatch = entry.searchText.includes(filter.query);
			if (ownMatch) filter.matches += 1;
			matches = ownMatch && filter.matches <= filter.limit;
		}
		const branchOpen = Boolean(filter) || !collapsedBranches.has(rowId);
		const children = branchOpen ? renderRows(entry.children, filter) : [];
		if (!matches && !children.length) return undefined;
		const item = document.createElement('li');
		const row = href ? document.createElement('a') : document.createElement('div');
		row.className = 'ex-navigation-map-row';
		row.id = rowId;
		if (rowId === currentRow) row.setAttribute('aria-current', 'location');
		row.tabIndex = href ? 0 : -1;
		row.setAttribute('aria-label', node.title);
		row.dataset['match'] = String(matches);
		if (row instanceof HTMLAnchorElement && href) row.href = href;
		const copy = document.createElement('span');
		const title = document.createElement('span');
		title.className = 'ex-navigation-map-title';
		title.textContent = node.title;
		if (node.count !== undefined) {
			const count = document.createElement('span');
			count.className = 'ex-navigation-map-count';
			count.textContent = ` (${node.count})`;
			title.append(count);
			row.setAttribute('aria-label', title.textContent ?? node.title);
		}
		copy.append(title);
		if (node.description) {
			const description = document.createElement('span');
			description.className = 'ex-navigation-map-description';
			description.id = `${row.id}-description`;
			description.textContent = node.description;
			row.setAttribute('aria-describedby', description.id);
			copy.append(description);
		}
		row.append(createPhosphorIcon(node.icon), copy);
		item.append(row);
		const foldable = Boolean(node.id && entry.children.length && !filter);
		if (foldable || children.length) {
			const list = document.createElement('ul');
			list.id = `${rowId}-children`;
			list.hidden = !branchOpen;
			list.append(...children);
			item.append(list);
			if (foldable) {
				const toggle = createIconButton(
					branchOpen ? 'caret-down' : 'caret-right',
					`${branchOpen ? 'Collapse' : 'Expand'} ${node.title}`,
					(): void => {
						const open = list.hidden;
						if (open) collapsedBranches.delete(rowId);
						else collapsedBranches.add(rowId);
						list.hidden = !open;
						list.replaceChildren(...(open ? renderRows(entry.children) : []));
						const label = `${open ? 'Collapse' : 'Expand'} ${node.title}`;
						toggle.title = label;
						toggle.setAttribute('aria-label', label);
						toggle.setAttribute('aria-expanded', String(open));
						toggle.replaceChildren(createPhosphorIcon(open ? 'caret-down' : 'caret-right'));
						toggle.focus({ preventScroll: true });
					},
				);
				toggle.id = `${rowId}-toggle`;
				toggle.classList.add('ex-navigation-map-toggle');
				toggle.setAttribute('aria-expanded', String(branchOpen));
				toggle.setAttribute('aria-controls', list.id);
				item.classList.add('ex-navigation-map-branch');
				item.prepend(toggle);
				if (!href) row.addEventListener('click', () => toggle.click());
			}
		}
		return item;
	}

	function render(): void {
		searchQueued = false;
		const query = input.value.trim().toLocaleLowerCase();
		content.toggleAttribute('data-search-active', Boolean(query));
		const filter: MapFilter | undefined = query
			? { query, limit: matchLimit, matches: 0 }
			: undefined;
		const list = document.createElement('ul');
		list.append(...renderRows(prepareRows(), filter));
		empty.hidden = list.children.length > 0;
		results.replaceChildren(list);
		const remaining = Math.max(0, (filter?.matches ?? 0) - matchLimit);
		const nextBatch = Math.min(remaining, mapResultBatch);
		if (nextBatch > 0) {
			moreMatches.textContent = `Show ${nextBatch} more ${nextBatch === 1 ? 'match' : 'matches'}`;
			if (moreMatches.parentElement !== content) content.append(moreMatches);
		} else moreMatches.remove();
	}

	input.addEventListener('input', (): void => {
		matchLimit = mapResultBatch;
		if (searchQueued) return;
		searchQueued = true;
		queueMicrotask(() => {
			if (searchQueued) render();
		});
	});
	moreMatches.addEventListener('click', (): void => {
		const previousLimit = matchLimit;
		matchLimit += mapResultBatch;
		render();
		const matches = results.querySelectorAll<HTMLElement>(
			'.ex-navigation-map-row[data-match="true"]',
		);
		focusMapRow(matches[previousLimit]);
	});
	content.addEventListener('keydown', (event: KeyboardEvent): void => {
		if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
		if (
			!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(
				event.key,
			)
		)
			return;
		if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return;
		if (
			event.target === input &&
			searchQueued &&
			['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)
		)
			render();
		const rows = Array.from(results.querySelectorAll<HTMLElement>('.ex-navigation-map-row'));
		const current = rows.findIndex((row): boolean => row === document.activeElement);
		if (event.target === input) {
			if (['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
				event.preventDefault();
				const firstMatch = rows.find((row): boolean => row.dataset['match'] === 'true');
				const row = event.key === 'ArrowUp' ? rows.at(-1) : (firstMatch ?? rows[0]);
				if (event.key === 'Enter' && row instanceof HTMLAnchorElement) row.click();
				else focusMapRow(row);
			}
			return;
		}
		const next =
			event.key === 'ArrowDown'
				? Math.min(rows.length - 1, current + 1)
				: event.key === 'ArrowUp'
					? Math.max(0, current - 1)
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? rows.length - 1
							: undefined;
		if (next !== undefined && rows[next]) {
			event.preventDefault();
			focusMapRow(rows[next]);
		} else if (event.key === 'ArrowLeft') {
			event.preventDefault();
			focusMapRow(
				rows[current]?.parentElement?.parentElement
					?.closest('li')
					?.querySelector<HTMLElement>(':scope > .ex-navigation-map-row') ?? input,
			);
		} else if (
			event.key === 'ArrowRight' ||
			(event.key === 'Enter' && !(event.target instanceof HTMLAnchorElement))
		) {
			const row = rows[current];
			if (!row) return;
			event.preventDefault();
			const item = row.parentElement;
			const children = item?.querySelector<HTMLUListElement>(':scope > ul');
			if (children?.hidden)
				item?.querySelector<HTMLButtonElement>(':scope > .ex-navigation-map-toggle')?.click();
			focusMapRow(children?.querySelector<HTMLElement>('.ex-navigation-map-row') ?? undefined);
		}
	});
	const map = new MapIsland();
	map.setNavigationContent(
		scope,
		content,
		(reference): HTMLElement | undefined => {
			prepareRows();
			const ancestors = ancestorsByRow.get(reference);
			if (!ancestors) return undefined;
			input.value = '';
			matchLimit = mapResultBatch;
			for (const ancestor of ancestors) collapsedBranches.delete(ancestor);
			render();
			return results.querySelector<HTMLElement>(`#${CSS.escape(reference)}`) ?? undefined;
		},
		() => {
			if (!results.firstChild) render();
		},
	);
	return map;
}
