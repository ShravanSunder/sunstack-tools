import type { SearchDestination } from '../core/document-search.ts';
import { createPhosphorIcon } from '../core/icons.ts';
import type { NavigationPage } from '../core/shared-navigation.ts';
import { NavigationGuide } from './navigation-guide.ts';
import type { LoadedNavigation } from './shared-navigation.ts';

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
	private readonly guide = new NavigationGuide(this.rows);
	private controls: readonly (HTMLAnchorElement | HTMLButtonElement)[] = [];

	connectedCallback(): void {
		this.guide.replaceRows(this.controls);
	}

	disconnectedCallback(): void {
		this.guide.disconnect();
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
		const currentLink = link(current, 'current');
		controls.push(currentLink, ...children.map((page) => link(page, 'child')));
		this.controls = controls;
		this.rows.classList.add('ex-page-menu-links');
		this.replaceChildren(this.rows);
		this.guide.replaceRows(controls);
		this.guide.setCurrent(currentLink);
		return { label: current.title, controls };
	}
}
