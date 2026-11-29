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
	const empty = document.createElement('p');
	empty.className = 'ex-navigation-map-empty';
	empty.textContent = 'No matching groups or requirements.';
	empty.setAttribute('role', 'status');
	content.append(search, results, empty);
	const openBranches = new Set<string>();
	const mapRows = new Map<
		string,
		{ readonly rowId: string; readonly ancestors: readonly string[] }
	>();
	const here = new URL(location.href);
	const herePage = mapPageAddress(here);
	let currentRow: string | undefined;
	let currentRank = 0;
	function indexBranches(
		nodes: readonly SharedMapNode[],
		path: readonly number[],
		ancestors: readonly string[],
	): void {
		for (const [index, node] of nodes.entries()) {
			const position = [...path, index];
			const rowId = sharedMapReference(position, node.id);
			if (node.id) {
				mapRows.set(node.id, { rowId, ancestors });
				if (path.length === 0) openBranches.add(rowId);
			}
			if (node.id && node.target && !node.ref) {
				const url = new URL(navigationTargetHref(navigation, node.target, sourceUrl));
				const matchesPage = mapPageAddress(url) === herePage;
				const rank = matchesPage ? (url.hash === here.hash ? 2 : url.hash ? 0 : 1) : 0;
				if (rank > currentRank) {
					currentRank = rank;
					currentRow = rowId;
				}
			}
			indexBranches(node.children, position, [...ancestors, rowId]);
		}
	}
	indexBranches(navigation.map, [], []);
	if (!currentRow) {
		const currentPage = navigation.pages.find(
			(page) => mapPageAddress(new URL(page.href, sourceUrl)) === herePage,
		);
		const [project, pageId] = currentPage?.id.split('/') ?? [];
		// A qualified page can sit under its project even when the map links to specific records only.
		if (project && pageId) currentRow = mapRows.get(`project:${project}`)?.rowId;
	}
	const currentBranch = [...mapRows.values()].find(({ rowId }) => rowId === currentRow);
	for (const ancestor of currentBranch?.ancestors ?? []) openBranches.add(ancestor);
	if (currentRow) openBranches.add(currentRow);

	function reveal(entry: {
		readonly rowId: string;
		readonly ancestors: readonly string[];
	}): HTMLElement | undefined {
		input.value = '';
		for (const ancestor of entry.ancestors) openBranches.add(ancestor);
		render();
		return results.querySelector<HTMLElement>(`#${CSS.escape(entry.rowId)}`) ?? undefined;
	}
	const renderNode = (nodeProps: {
		readonly node: SharedMapNode;
		readonly query: string;
		readonly parentMatches: boolean;
		readonly path: readonly number[];
	}): HTMLLIElement | undefined => {
		const { node, query, parentMatches, path } = nodeProps;
		const ownMatch = [node.title, node.description, node.searchContext, node.id]
			.join(' ')
			.toLocaleLowerCase()
			.includes(query);
		const matches = parentMatches || !query || ownMatch;
		const rowId = sharedMapReference(path, node.id);
		const branchOpen = Boolean(query) || !node.id || openBranches.has(rowId);
		const children = (branchOpen ? node.children : []).flatMap((child, index): HTMLLIElement[] => {
			const item = renderNode({
				node: child,
				query,
				parentMatches: matches,
				path: [...path, index],
			});
			return item ? [item] : [];
		});
		if (!matches && !children.length) return undefined;
		const item = document.createElement('li');
		const row = node.target ? document.createElement('a') : document.createElement('div');
		row.className = 'ex-navigation-map-row';
		row.id = rowId;
		if (rowId === currentRow) row.setAttribute('aria-current', 'location');
		row.tabIndex = node.target ? 0 : -1;
		row.setAttribute('aria-label', node.title);
		row.dataset['match'] = String(ownMatch);
		if (row instanceof HTMLAnchorElement && node.target)
			row.href = navigationTargetHref(navigation, node.target, sourceUrl);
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
		if (node.id && node.children.length) {
			const toggle = createIconButton(
				branchOpen ? 'caret-down' : 'caret-right',
				`${branchOpen ? 'Collapse' : 'Expand'} ${node.title}`,
				(): void => {
					if (branchOpen) openBranches.delete(rowId);
					else openBranches.add(rowId);
					render();
					results
						.querySelector<HTMLElement>(`#${CSS.escape(rowId)}-toggle`)
						?.focus({ preventScroll: true });
				},
			);
			toggle.id = `${rowId}-toggle`;
			toggle.classList.add('ex-navigation-map-toggle');
			toggle.setAttribute('aria-expanded', String(branchOpen));
			toggle.setAttribute('aria-controls', `${rowId}-children`);
			toggle.disabled = Boolean(query);
			item.classList.add('ex-navigation-map-branch');
			item.prepend(toggle);
		}
		if (node.ref) {
			const full = mapRows.get(node.ref);
			if (full) {
				const jump = createIconButton(
					'arrow-bend-up-right',
					`Reveal full entry for ${node.title}`,
					(): void => focusMapRow(reveal(full)),
				);
				jump.classList.add('ex-navigation-map-reference');
				item.classList.add('ex-navigation-map-ref');
				item.append(jump);
			}
		}
		if (children.length || (node.id && node.children.length)) {
			const list = document.createElement('ul');
			list.id = `${rowId}-children`;
			list.hidden = !branchOpen;
			list.append(...children);
			item.append(list);
		}
		return item;
	};
	const render = (): void => {
		const query = input.value.trim().toLocaleLowerCase();
		const list = document.createElement('ul');
		for (const [index, node] of navigation.map.entries()) {
			const item = renderNode({ node, query, parentMatches: false, path: [index] });
			if (item) list.append(item);
		}
		empty.hidden = list.children.length > 0;
		results.replaceChildren(list);
	};
	input.addEventListener('input', render);
	content.addEventListener('keydown', (event: KeyboardEvent): void => {
		if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
		if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return;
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
			let children = row.parentElement?.querySelector<HTMLUListElement>(':scope > ul');
			if (children?.hidden) {
				openBranches.add(row.id);
				render();
				children =
					results.querySelector<HTMLUListElement>(`#${CSS.escape(row.id)}-children`) ?? undefined;
			}
			focusMapRow(children?.querySelector<HTMLElement>('.ex-navigation-map-row') ?? undefined);
		}
	});
	render();
	const map = new MapIsland();
	map.setNavigationContent(scope, content, (reference): HTMLElement | undefined => {
		const generated = [...mapRows.values()].find(({ rowId }) => rowId === reference);
		if (generated) return reveal(generated);
		if (!/^ex-shared-map-\d+(?:-\d+)*$/.test(reference)) return undefined;
		input.value = '';
		render();
		return results.querySelector<HTMLElement>(`#${CSS.escape(reference)}`) ?? undefined;
	});
	return map;
}
