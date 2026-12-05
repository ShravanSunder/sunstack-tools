import { createPhosphorIcon } from '../core/icons.ts';
import type { NavigationPage } from '../core/shared-navigation.ts';
import { NavigationGuide } from './navigation-guide.ts';
import type { LoadedNavigation } from './shared-navigation.ts';

interface PageMenuContent {
	readonly controls: readonly HTMLAnchorElement[];
}

function pageAddress(href: string, base: string): string {
	const address = new URL(href, base);
	return address.origin + address.pathname.replace(/\/index\.html$/, '/');
}

export function currentNavigationPage(source: LoadedNavigation): NavigationPage | undefined {
	const current = pageAddress(location.href, source.sourceUrl);
	return source.navigation.pages.find(
		(page) => pageAddress(page.href, source.sourceUrl) === current,
	);
}

/** The Pages control shows only the current page's immediate navigation context. */
export class PageMenuIsland extends HTMLElement {
	private readonly rows = document.createElement('div');
	private readonly guide = new NavigationGuide(this.rows);
	private controls: readonly HTMLAnchorElement[] = [];

	connectedCallback(): void {
		this.guide.replaceRows(this.controls);
	}

	disconnectedCallback(): void {
		this.guide.disconnect();
	}

	render(source: LoadedNavigation, current: NavigationPage): PageMenuContent {
		const pages = source.navigation.pages;
		const parent = pages.find((page) => page.id === current.parent);
		const peers = pages.filter((page) => page.parent === current.parent);
		const currentDepth = parent ? 1 : 0;
		const children = pages.filter((page) => page.parent === current.id);
		this.setAttribute('role', 'navigation');

		function link(
			page: NavigationPage,
			relation: 'parent' | 'sibling' | 'current' | 'child',
		): HTMLAnchorElement {
			const entry = document.createElement('a');
			entry.href = new URL(page.href, source.sourceUrl).href;
			entry.dataset['pageRelation'] = relation;
			const depth = relation === 'parent' ? 0 : currentDepth + Number(relation === 'child');
			entry.dataset['pageDepth'] = String(depth);
			const title = document.createElement('span');
			title.textContent = page.title;
			const icon = page === pages[0] && page.icon === 'file' ? 'house' : page.icon;
			entry.append(createPhosphorIcon(icon), title);
			if (page.id === current.id) {
				entry.autofocus = true;
				entry.setAttribute('aria-current', 'page');
			}
			return entry;
		}

		const controls = parent ? [link(parent, 'parent')] : [];
		const currentLink = link(current, 'current');
		for (const peer of peers) {
			if (peer.id === current.id)
				controls.push(currentLink, ...children.map((page) => link(page, 'child')));
			else controls.push(link(peer, 'sibling'));
		}
		this.controls = controls;
		this.rows.classList.add('ex-page-menu-links');
		this.replaceChildren(this.rows);
		this.guide.replaceRows(controls);
		this.guide.setCurrent(currentLink);
		return { controls };
	}
}
