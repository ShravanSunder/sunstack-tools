import { createPhosphorIcon } from '../core/icons.ts';
import type { NavigationPage } from '../core/shared-navigation.ts';
import type { LoadedNavigation } from './shared-navigation.ts';

interface PageMenuContent {
	readonly label: string;
	readonly parent: NavigationPage | undefined;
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
	render(source: LoadedNavigation, current: NavigationPage): PageMenuContent {
		const pages = source.navigation.pages;
		const parent = pages.find((page) => page.id === current.parent);
		const siblings = pages.filter((page) => page.parent === current.parent);
		const children = pages.filter((page) => page.parent === current.id);
		this.setAttribute('role', 'navigation');

		function link(
			page: NavigationPage,
			glyph: string,
			relation: 'parent' | 'sibling' | 'child',
		): HTMLAnchorElement {
			const entry = document.createElement('a');
			entry.href = new URL(page.href, source.sourceUrl).href;
			entry.dataset['pageRelation'] = relation;
			const branch = document.createElement('span');
			branch.className = 'ex-page-menu-branch';
			branch.setAttribute('aria-hidden', 'true');
			branch.textContent = glyph;
			const title = document.createElement('span');
			title.textContent = page.title;
			entry.append(branch, createPhosphorIcon(page.icon), title);
			if (page.id === current.id) {
				entry.autofocus = true;
				entry.setAttribute('aria-current', 'page');
			}
			return entry;
		}

		const links = parent ? [link(parent, '↰', 'parent')] : [];
		for (const [index, sibling] of siblings.entries()) {
			links.push(
				link(
					sibling,
					siblings.length === 1 ? '' : index === siblings.length - 1 ? '└' : '├',
					'sibling',
				),
			);
			if (sibling.id === current.id)
				links.push(
					...children.map((page, childIndex) =>
						link(page, childIndex === children.length - 1 ? '└' : '├', 'child'),
					),
				);
		}
		this.replaceChildren(...links);
		return { label: parent ? `${parent.title} › ${current.title}` : current.title, parent, links };
	}
}
