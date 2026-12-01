import type { SearchDestination } from '../core/document-search.ts';
import { createPhosphorIcon } from '../core/icons.ts';
import type { NavigationPage } from '../core/shared-navigation.ts';
import type { LoadedNavigation } from './shared-navigation.ts';

const svgNamespace = 'http://www.w3.org/2000/svg';

interface PageMenuContent {
	readonly label: string;
	readonly controls: readonly (HTMLAnchorElement | HTMLButtonElement)[];
}

export type OpenSiblingPages = (pages: readonly SearchDestination[], restore: () => void) => void;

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
		for (const row of this.rows.querySelectorAll<HTMLElement>('[data-page-depth]'))
			this.rowObserver.observe(row);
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

		for (const row of this.rows.querySelectorAll<HTMLElement>('[data-page-depth]')) {
			const rect = row.getBoundingClientRect();
			if (!rect.height) continue;
			const inlineEdge = rightToLeft ? rect.right : rect.left;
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

			const label = row.querySelector('span');
			if (label) {
				const range = document.createRange();
				range.selectNodeContents(label);
				const title = range.getBoundingClientRect();
				const titleEnd = rightToLeft ? rect.right - title.left : title.right - rect.left;
				row.style.setProperty('--ex-nav-title-end', `${titleEnd}px`);
			}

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

	render(
		source: LoadedNavigation,
		current: NavigationPage,
		openSiblingPages: OpenSiblingPages,
	): PageMenuContent {
		const pages = source.navigation.pages;
		const parent = pages.find((page) => page.id === current.parent);
		const siblings = pages.filter(
			(page) => page.parent === current.parent && page.id !== current.id,
		);
		const currentDepth = parent ? 1 : 0;
		const children = pages.filter((page) => page.parent === current.id);
		this.setAttribute('role', 'navigation');

		function link(
			page: NavigationPage,
			relation: 'parent' | 'current' | 'child',
		): HTMLAnchorElement {
			const entry = document.createElement('a');
			entry.href = new URL(page.href, source.sourceUrl).href;
			entry.dataset['pageRelation'] = relation;
			const depth = relation === 'parent' ? 0 : currentDepth + Number(relation === 'child');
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

		const controls: (HTMLAnchorElement | HTMLButtonElement)[] = parent
			? [link(parent, 'parent')]
			: [];
		if (siblings.length) {
			const browse = document.createElement('button');
			browse.type = 'button';
			browse.dataset['pageRelation'] = 'more';
			browse.dataset['pageDepth'] = String(currentDepth);
			browse.setAttribute('aria-haspopup', 'dialog');
			const label = document.createElement('span');
			label.textContent = `More pages · ${siblings.length}`;
			browse.append(createPhosphorIcon('list'), label);
			browse.addEventListener('click', (): void => {
				this.hidePopover();
				openSiblingPages(
					siblings.map((sibling): SearchDestination => ({
						kind: 'page',
						title: sibling.title,
						pageTitle: sibling.title,
						ancestors: parent ? [parent.title] : [],
						href: new URL(sibling.href, source.sourceUrl).href,
						icon: sibling.icon,
					})),
					(): void => {
						if (!this.isConnected) return;
						this.showPopover();
						browse.focus({ preventScroll: true });
					},
				);
			});
			controls.push(browse);
		}
		controls.push(link(current, 'current'), ...children.map((page) => link(page, 'child')));
		this.rows.className = 'ex-page-menu-links';
		this.guide.classList.add('ex-page-menu-guide');
		this.guide.setAttribute('aria-hidden', 'true');
		this.currentStroke.classList.add('ex-page-menu-guide-current');
		this.guide.replaceChildren(this.track, this.currentStroke);
		this.rows.replaceChildren(this.guide, ...controls);
		this.replaceChildren(this.rows);
		if (this.matches(':popover-open')) this.observeRows();
		return { label: current.title, controls };
	}
}
