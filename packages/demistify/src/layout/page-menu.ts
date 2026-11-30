import { createPhosphorIcon } from '../core/icons.ts';
import type { NavigationPage } from '../core/shared-navigation.ts';
import type { LoadedNavigation } from './shared-navigation.ts';

const svgNamespace = 'http://www.w3.org/2000/svg';

interface PageMenuContent {
	readonly label: string;
	readonly links: readonly HTMLAnchorElement[];
}

function pageAddress(href: string, base: string): string {
	const address = new URL(href, base);
	return address.origin + address.pathname.replace(/\/index\.html$/, '/');
}

export function currentHierarchyPage(source: LoadedNavigation): NavigationPage | undefined {
	if (!source.navigation.pages.some((page) => page.parent !== undefined)) return undefined;
	const current = pageAddress(location.href, source.sourceUrl);
	return source.navigation.pages.find(
		(page) => pageAddress(page.href, source.sourceUrl) === current,
	);
}

/** The Pages control shows only the current page's immediate navigation context. */
export class PageMenuIsland extends HTMLElement {
	private readonly rows = document.createElement('div');
	private readonly guide = document.createElementNS(svgNamespace, 'svg');
	private readonly track = document.createElementNS(svgNamespace, 'path');
	private readonly currentStroke = document.createElementNS(svgNamespace, 'line');
	private readonly rowObserver = new ResizeObserver((): void => this.drawGuide());

	private readonly observeRows = (): void => {
		this.rowObserver.disconnect();
		if (!this.matches(':popover-open')) return;
		this.rowObserver.observe(this.rows);
		for (const row of this.rows.querySelectorAll('a')) this.rowObserver.observe(row);
		this.drawGuide();
	};

	connectedCallback(): void {
		this.addEventListener('toggle', this.observeRows);
		if (this.matches(':popover-open')) this.observeRows();
	}

	disconnectedCallback(): void {
		this.removeEventListener('toggle', this.observeRows);
		this.rowObserver.disconnect();
	}

	private drawGuide(): void {
		if (!this.matches(':popover-open')) return;
		const bounds = this.rows.getBoundingClientRect();
		if (!bounds.width || !bounds.height) return;
		const rightToLeft = getComputedStyle(this.rows).direction === 'rtl';
		let path = '';
		let previous: { readonly x: number; readonly bottom: number } | undefined;

		for (const row of this.rows.querySelectorAll('a')) {
			const rect = row.getBoundingClientRect();
			if (!rect.height) continue;
			const inlineEdge = rightToLeft ? rect.right - 1 : rect.left + 1;
			const x = inlineEdge - bounds.left;
			const top = rect.top - bounds.top;
			const bottom = rect.bottom - bounds.top;

			if (!previous) path += `M ${x} ${top}`;
			else if (previous.x === x) path += ` L ${x} ${top}`;
			else {
				const middle = (previous.bottom + top) / 2;
				path += ` C ${previous.x} ${middle}, ${x} ${middle}, ${x} ${top}`;
			}
			path += ` L ${x} ${bottom}`;
			previous = { x, bottom };

			if (row.getAttribute('aria-current') === 'page') {
				this.currentStroke.setAttribute('x1', String(x));
				this.currentStroke.setAttribute('x2', String(x));
				this.currentStroke.setAttribute('y1', String(top + 1.5));
				this.currentStroke.setAttribute('y2', String(bottom - 1.5));
			}
		}

		this.track.setAttribute('d', path);
		this.rows.toggleAttribute('data-guide-ready', Boolean(path));
	}

	render(source: LoadedNavigation, current: NavigationPage): PageMenuContent {
		const pages = source.navigation.pages;
		const parent = pages.find((page) => page.id === current.parent);
		const siblings = pages.filter((page) => page.parent === current.parent);
		const children = pages.filter((page) => page.parent === current.id);
		this.setAttribute('role', 'navigation');

		function link(
			page: NavigationPage,
			relation: 'parent' | 'sibling' | 'child',
		): HTMLAnchorElement {
			const entry = document.createElement('a');
			entry.href = new URL(page.href, source.sourceUrl).href;
			entry.dataset['pageRelation'] = relation;
			const siblingDepth = parent ? 1 : 0;
			const depth = relation === 'parent' ? 0 : siblingDepth + Number(relation === 'child');
			entry.dataset['pageDepth'] = String(depth);
			const title = document.createElement('span');
			title.textContent = page.title;
			entry.append(createPhosphorIcon(page.icon), title);
			if (page.id === current.id) {
				entry.autofocus = true;
				entry.setAttribute('aria-current', 'page');
			}
			return entry;
		}

		const links = parent ? [link(parent, 'parent')] : [];
		for (const sibling of siblings) {
			links.push(link(sibling, 'sibling'));
			if (sibling.id === current.id) links.push(...children.map((page) => link(page, 'child')));
		}
		this.rows.className = 'ex-page-menu-links';
		this.guide.classList.add('ex-page-menu-guide');
		this.guide.setAttribute('aria-hidden', 'true');
		this.currentStroke.classList.add('ex-page-menu-guide-current');
		this.guide.replaceChildren(this.track, this.currentStroke);
		this.rows.replaceChildren(this.guide, ...links);
		this.replaceChildren(this.rows);
		if (this.matches(':popover-open')) this.observeRows();
		return { label: current.title, links };
	}
}
