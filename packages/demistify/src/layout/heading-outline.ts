import { NavigationGuide } from './navigation-guide.ts';

export interface OutlineBuildResult {
	readonly outlineScroller: HTMLElement;
	readonly outlineGuide: NavigationGuide;
}

export function collectOutlineHeadings(contentRoot: HTMLElement): HTMLHeadingElement[] {
	const firstHeading = contentRoot.querySelector('h1');
	return Array.from(contentRoot.querySelectorAll<HTMLHeadingElement>('h1,h2,h3,h4,h5,h6')).filter(
		(heading): boolean =>
			heading !== firstHeading && !heading.closest('[hidden], figcaption, ex-gallery'),
	);
}

export function headingsMatch(
	headings: readonly HTMLHeadingElement[],
	headingLinks: ReadonlyMap<Element, readonly HTMLAnchorElement[]>,
): boolean {
	const previousHeadings = [...headingLinks.keys()];
	return (
		headings.length === previousHeadings.length &&
		headings.every((heading, index): boolean => {
			const link = headingLinks.get(heading)?.[1];
			return (
				heading === previousHeadings[index] &&
				link?.getAttribute('href') === `#${heading.id}` &&
				link.textContent === heading.textContent?.trim()
			);
		})
	);
}

export interface BuildHeadingOutlineInput {
	readonly headings: readonly HTMLHeadingElement[];
	readonly navigationPanel: HTMLElement;
	readonly railMarkers: HTMLElement;
	readonly headingLinks: Map<Element, readonly HTMLAnchorElement[]>;
}

export function buildHeadingOutline({
	headings,
	navigationPanel,
	railMarkers,
	headingLinks,
}: BuildHeadingOutlineInput): OutlineBuildResult {
	headingLinks.clear();
	navigationPanel.replaceChildren();
	railMarkers.replaceChildren();
	const outline = document.createElement('div');
	outline.className = 'ex-heading-outline';
	const sectionLabel = document.createElement('strong');
	sectionLabel.className = 'ex-navigation-label';
	sectionLabel.textContent = 'On this page';
	const rows = document.createElement('div');
	outline.append(sectionLabel, rows);
	navigationPanel.append(outline);
	const outlineGuide = new NavigationGuide(rows);
	const links: HTMLAnchorElement[] = [];
	const headingLevels: number[] = [];
	let previousDepth = 0;
	for (const heading of headings) {
		const label = heading.textContent?.trim() ?? '';
		const level = heading.tagName.slice(1);
		const marker = document.createElement('a');
		marker.href = `#${heading.id}`;
		marker.dataset['level'] = level;
		marker.setAttribute('aria-label', label);
		const menuLink = marker.cloneNode(false);
		if (!(menuLink instanceof HTMLAnchorElement)) continue;
		const headingLevel = Number(level);
		while (headingLevels.length && Number(headingLevels.at(-1)) >= headingLevel)
			headingLevels.pop();
		const depth = headingLevels.length;
		headingLevels.push(headingLevel);
		menuLink.style.setProperty('--ex-heading-depth', String(depth));
		menuLink.toggleAttribute('data-depth-change', depth !== previousDepth);
		previousDepth = depth;
		const text = document.createElement('span');
		text.textContent = label;
		menuLink.append(text);
		headingLinks.set(heading, [marker, menuLink]);
		railMarkers.append(marker);
		links.push(menuLink);
	}
	outlineGuide.replaceRows(links);
	return { outlineScroller: outline, outlineGuide };
}
