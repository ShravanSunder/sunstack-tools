import { readIcon } from '../core/head.ts';
import { createIconButton, createPhosphorIcon } from '../core/icons.ts';
import { currentHierarchyPage, type OpenSiblingPages, PageMenuIsland } from './page-menu.ts';
import type { LoadedNavigation } from './shared-navigation.ts';

export interface DocumentToolbar {
	readonly element: HTMLElement;
	readonly pagesButton: HTMLButtonElement;
	readonly pagePanel: HTMLElement;
	readonly updateTitle: (title: string) => void;
}

/** Build the document toolbar from the current page and its registered neighbors. */
export function createDocumentToolbar(
	pageLinks: readonly HTMLAnchorElement[],
	sharedSource: LoadedNavigation | undefined,
	openSiblingPages: OpenSiblingPages,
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
			? pagePanel.render(sharedSource, hierarchyPage, openSiblingPages)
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
	const controls = menu?.controls ?? flatLinks;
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
	if (!menu) pagePanel.append(...flatLinks);
	pagePanel.addEventListener('click', (event): void => {
		if (event.target instanceof Element && event.target.closest('a')) pagePanel.hidePopover();
	});
	pagePanel.addEventListener('keydown', (event): void => {
		if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
		const index = controls.findIndex((control): boolean => control === document.activeElement);
		const next =
			event.key === 'Home'
				? 0
				: event.key === 'End'
					? controls.length - 1
					: event.key === 'ArrowDown'
						? Math.min(controls.length - 1, index + 1)
						: event.key === 'ArrowUp'
							? Math.max(0, index - 1)
							: undefined;
		if (next !== undefined) {
			event.preventDefault();
			controls[next]?.focus();
		} else if (!menu && /^[1-9]$/.test(event.key) && flatLinks[Number(event.key) - 1]) {
			event.preventDefault();
			flatLinks[Number(event.key) - 1]?.click();
		}
	});
	element.append(pagesButton);
	const flatTitle = menu ? undefined : appendFlatBreadcrumbs(element, homeSource);
	document.body.append(element, pagePanel);
	return {
		element,
		pagesButton,
		pagePanel,
		updateTitle: (title: string): void => {
			if (flatTitle && flatTitle.textContent !== title) flatTitle.textContent = title;
		},
	};
}

function appendFlatBreadcrumbs(
	toolbar: HTMLElement,
	home: HTMLAnchorElement | undefined,
): HTMLElement {
	const breadcrumbs = document.createElement('nav');
	breadcrumbs.className = 'ex-document-breadcrumbs';
	breadcrumbs.setAttribute('aria-label', 'Breadcrumb');
	if (home && new URL(home.href).pathname !== location.pathname) {
		const ancestor = document.createElement('a');
		ancestor.href = home.href;
		ancestor.textContent = home.textContent ?? '';
		const separator = document.createElement('span');
		separator.textContent = '›';
		separator.setAttribute('aria-hidden', 'true');
		breadcrumbs.append(ancestor, separator);
	}
	const title = document.createElement('strong');
	title.setAttribute('aria-current', 'page');
	breadcrumbs.append(title);
	toolbar.append(breadcrumbs);
	return title;
}
