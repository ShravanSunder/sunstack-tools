import { readIcon } from '../core/head.ts';
import { createIconButton, createPhosphorIcon } from '../core/icons.ts';
import { currentHierarchyPage, PageMenuIsland } from './page-menu.ts';
import type { LoadedNavigation } from './shared-navigation.ts';

export interface DocumentToolbar {
	readonly element: HTMLElement;
	readonly pagesButton: HTMLButtonElement;
	readonly pagePanel: HTMLElement;
	readonly updateTitle: (title: string) => void;
}

/** One native page-link list supplies Pages, Home, current title and breadcrumbs. No fetch needed. */
export function createDocumentToolbar(
	pageLinks: readonly HTMLAnchorElement[],
	sharedSource?: LoadedNavigation,
): DocumentToolbar {
	const element = document.createElement('header');
	element.className = 'ex-document-toolbar';
	const hierarchyPage = sharedSource && currentHierarchyPage(sharedSource);
	const pagePanel = hierarchyPage
		? document.createElement('ex-page-menu')
		: document.createElement('nav');
	pagePanel.className = 'ex-pages-panel';
	pagePanel.popover = 'auto';
	pagePanel.setAttribute('aria-label', 'Pages');
	const pagesButton = createIconButton('files', 'Browse pages', (): void => {});
	pagesButton.popoverTargetElement = pagePanel;
	pagesButton.classList.add('ex-pages-trigger');
	const hint = document.createElement('kbd');
	hint.className = 'ex-shortcut-hint';
	hint.textContent = 'P';
	pagesButton.append(hint);
	const homeSource = pageLinks[0];
	const homeLink = document.createElement('a');
	homeLink.href = homeSource?.getAttribute('href') ?? location.href;
	homeLink.append(createPhosphorIcon('house'), 'Home');
	homeLink.autofocus = true;
	const flatLinks = [
		homeLink,
		...pageLinks.slice(1).map((source): HTMLAnchorElement => {
			const link = document.createElement('a');
			link.href = source.getAttribute('href') ?? source.href;
			link.append(
				createPhosphorIcon(readIcon(source) ?? 'files'),
				source.textContent?.trim() ?? '',
			);
			return link;
		}),
	];
	const menu =
		hierarchyPage && sharedSource && pagePanel instanceof PageMenuIsland
			? pagePanel.render(sharedSource, hierarchyPage)
			: undefined;
	const label = document.createElement('span');
	label.textContent = menu?.label ?? 'Pages';
	if (menu) {
		label.className = 'ex-page-menu-label';
		pagesButton.classList.add('ex-page-menu-trigger');
		pagesButton.setAttribute('aria-label', `Browse pages: ${menu.label}`);
		pagesButton.title = `Browse pages: ${menu.label}`;
	}
	pagesButton.append(label, hint);
	const links = menu?.links ?? flatLinks;
	for (const [index, link] of (menu ? [] : flatLinks).entries()) {
		if (new URL(link.href).pathname === location.pathname)
			link.setAttribute('aria-current', 'page');
		if (index < 9) {
			const number = document.createElement('kbd');
			number.textContent = String(index + 1);
			number.setAttribute('aria-hidden', 'true');
			link.append(number);
		}
	}
	if (!menu) pagePanel.append(...links);
	pagePanel.addEventListener('click', (event): void => {
		if (event.target instanceof Element && event.target.closest('a')) pagePanel.hidePopover();
	});
	pagePanel.addEventListener('keydown', (event): void => {
		if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
		const index = links.findIndex((link): boolean => link === document.activeElement);
		const next =
			event.key === 'Home'
				? 0
				: event.key === 'End'
					? links.length - 1
					: event.key === 'ArrowDown'
						? Math.min(links.length - 1, index + 1)
						: event.key === 'ArrowUp'
							? Math.max(0, index - 1)
							: undefined;
		if (next !== undefined) {
			event.preventDefault();
			links[next]?.focus();
		} else if (!menu && /^[1-9]$/.test(event.key) && links[Number(event.key) - 1]) {
			event.preventDefault();
			links[Number(event.key) - 1]?.click();
		}
	});
	const breadcrumbs = document.createElement('nav');
	breadcrumbs.className = 'ex-document-breadcrumbs';
	breadcrumbs.setAttribute('aria-label', 'Breadcrumb');
	const parent = menu?.parent;
	const ancestorHref =
		parent && sharedSource
			? new URL(parent.href, sharedSource.sourceUrl).href
			: !menu
				? homeSource?.href
				: undefined;
	if (ancestorHref && new URL(ancestorHref).pathname !== location.pathname) {
		const ancestor = document.createElement('a');
		ancestor.href = ancestorHref;
		ancestor.textContent = parent?.title ?? homeSource?.textContent ?? '';
		const separator = document.createElement('span');
		separator.textContent = '›';
		separator.setAttribute('aria-hidden', 'true');
		breadcrumbs.append(ancestor, separator);
	}
	const current = document.createElement('strong');
	current.setAttribute('aria-current', 'page');
	breadcrumbs.append(current);
	element.append(pagesButton, breadcrumbs);
	document.body.append(element, pagePanel);
	return {
		element,
		pagesButton,
		pagePanel,
		updateTitle: (title: string): void => {
			current.textContent = title;
		},
	};
}
