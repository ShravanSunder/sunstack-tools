/** A plain item inserted by section migration has no independent review identity. */
export function sectionForReviewWrapper(element: Element): Element | null {
	if (!element.matches('ex-section-item[section]') || element.attributes.length !== 1) return null;
	const section = element.parentElement;
	return section?.localName === 'ex-section' && element.getAttribute('section') === section.id
		? section
		: null;
}

/** The heading and the Map count the same placed section items. */
export function readSectionMembership(section: HTMLElement): number {
	return section.querySelectorAll(':scope > ex-section-item').length;
}
