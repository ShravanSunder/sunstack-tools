import { readIcon } from '../core/head.ts';
import { createIconButton } from '../core/icons.ts';
import type { NavigationPage } from '../core/shared-navigation.ts';
import { subjectIcons } from '../core/subject-icons.ts';
import { currentNavigationPage, PageMenuIsland, type OpenSiblingPages } from './page-menu.ts';
import type { LoadedNavigation } from './shared-navigation.ts';

// Registered page IDs start with a letter. The current document may be outside that registry.
const unlistedCurrentPageId = '@current';

export interface DocumentToolbar {
	readonly element: HTMLElement;
	readonly pagesButton: HTMLButtonElement;
	readonly pagePanel: HTMLElement;
	readonly updateTitle: (title: string) => void;
}

function navigationContext(
	pageLinks: readonly HTMLAnchorElement[],
	sharedSource: LoadedNavigation | undefined,
	title: string,
): LoadedNavigation {
	if (
		sharedSource?.navigation.pages.some((page) => page.parent) &&
		currentNavigationPage(sharedSource)
	)
		return sharedSource;

	const listedPages: NavigationPage[] = sharedSource
		? [...sharedSource.navigation.pages]
		: pageLinks.map((link, index) => ({
				id: `page-${index}`,
				title: link.textContent?.trim() || link.href,
				href: link.href,
				icon: subjectIcons.find((icon) => icon === readIcon(link)) ?? 'file',
			}));
	const source = {
		sourceUrl: sharedSource?.sourceUrl ?? document.baseURI,
		navigation: { version: 1 as const, pages: listedPages, map: [], walkthroughs: [] },
	};
	if (!currentNavigationPage(source)) {
		listedPages.push({ id: unlistedCurrentPageId, title, href: location.href, icon: 'file' });
	}
	const [parent] = listedPages;
	if (parent) {
		source.navigation.pages = listedPages.map((page) =>
			page === parent ? page : Object.assign({}, page, { parent: page.parent ?? parent.id }),
		);
	}
	return source;
}

/** Every document uses the same Pages popup, even without a registered hierarchy. */
export function createDocumentToolbar(
	pageLinks: readonly HTMLAnchorElement[],
	sharedSource: LoadedNavigation | undefined,
	title: string,
	openSiblingPages: OpenSiblingPages,
): DocumentToolbar {
	const element = document.createElement('header');
	element.className = 'ex-document-toolbar';
	const source = navigationContext(pageLinks, sharedSource, title);
	const current = currentNavigationPage(source);
	if (!current) throw new Error('Pages needs the current document.');
	const pagePanel = document.createElement('ex-page-menu');
	if (!(pagePanel instanceof PageMenuIsland)) throw new Error('Pages component is unavailable.');
	pagePanel.className = 'ex-pages-panel';
	pagePanel.popover = 'auto';
	pagePanel.setAttribute('aria-label', 'Pages');
	const pagesButton = createIconButton('files', 'Browse pages', (): void => {});
	pagesButton.popoverTargetElement = pagePanel;
	pagesButton.classList.add('ex-pages-trigger', 'ex-page-menu-trigger');
	const hint = document.createElement('kbd');
	hint.className = 'ex-shortcut-hint';
	hint.textContent = 'P';
	const { controls } = pagePanel.render(source, current, openSiblingPages);
	const label = document.createElement('span');
	label.className = 'ex-page-menu-label';
	const updateTitle = (name: string): void => {
		const visibleTitle = current.id === unlistedCurrentPageId ? name : current.title;
		if (label.textContent === visibleTitle) return;
		label.textContent = visibleTitle;
		pagesButton.setAttribute('aria-label', `Browse pages: ${visibleTitle}`);
		pagesButton.title = `Browse pages: ${visibleTitle}`;
		const currentLabel = pagePanel.querySelector('a[aria-current="page"] > span');
		if (currentLabel) currentLabel.textContent = visibleTitle;
	};
	updateTitle(title);
	pagesButton.append(label, hint);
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
		}
	});
	element.append(pagesButton);
	document.body.append(element, pagePanel);
	return { element, pagesButton, pagePanel, updateTitle };
}
