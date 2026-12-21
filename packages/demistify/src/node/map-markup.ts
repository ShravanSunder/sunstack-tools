import { parseFragment } from 'parse5';

import { normalizeIslandText } from '../core/source-text.ts';
import { renderMarkdownContent } from '../render/markdown-content.ts';
import {
	attributeValue,
	childElements,
	descendantElements,
	isHtmlElement,
	textContentOf,
	type HtmlElement,
} from './html-ast.ts';

export interface MapMarkupProblem {
	readonly element: HtmlElement;
	readonly rule: 'map' | 'fragment';
	readonly message: string;
	readonly severity?: 'error' | 'warning';
}

/** A static document has no deployment URL: only fragment-only hrefs prove same-page identity. */
function fragment(
	href: string,
):
	| { readonly kind: 'local'; readonly id: string }
	| { readonly kind: 'invalid' }
	| { readonly kind: 'other' } {
	if (!href.startsWith('#') || href === '#') return { kind: 'other' };
	try {
		return { kind: 'local', id: decodeURIComponent(href.slice(1)) };
	} catch {
		return { kind: 'invalid' };
	}
}

/** Check authored Map structure and decidable local links before runtime changes the tree. */
export function checkMapMarkup(
	elements: readonly HtmlElement[],
	targets: ReadonlySet<string>,
): MapMarkupProblem[] {
	const problems: MapMarkupProblem[] = [];
	const maps = elements.filter((element): boolean => element.tagName === 'ex-map');
	if (!maps.length) return problems;
	const checkLink = (element: HtmlElement, owner = element): void => {
		const href = attributeValue(element, 'href');
		if (href === undefined) return;
		const destination = fragment(href);
		if (
			destination.kind === 'invalid' ||
			(destination.kind === 'local' && !targets.has(destination.id))
		)
			problems.push({
				element: owner,
				rule: 'fragment',
				message:
					destination.kind === 'invalid'
						? `Malformed local fragment "${href}".`
						: `Missing local target "${destination.id}".`,
			});
	};
	for (const anchor of elements.filter((element): boolean => element.tagName === 'a'))
		checkLink(anchor);
	for (const map of maps) {
		const report = (message: string): void => {
			problems.push({ element: map, rule: 'map', message });
		};
		if (maps.length > 1) report('A page has at most one Map.');
		const rootId = attributeValue(map, 'for');
		const root = rootId
			? elements.find((element): boolean => attributeValue(element, 'id') === rootId)
			: undefined;
		if (!root || root === map) report('Map needs an existing page scope id.');
		const children = childElements(map);
		const tree = children[0];
		if (children.length !== 1 || tree?.tagName !== 'ex-tree') {
			report('Map needs exactly one authored ex-tree.');
			continue;
		}
		const wrapper = childElements(tree).find(
			(child): boolean => child.tagName === 'script' || child.tagName === 'template',
		);
		const source = wrapper
			? textContentOf(wrapper)
			: childElements(tree).length === 0
				? textContentOf(tree)
				: '';
		const rendered = parseFragment(renderMarkdownContent(normalizeIslandText(source)));
		const list = rendered.childNodes.find(
			(node): node is HtmlElement =>
				isHtmlElement(node) && (node.tagName === 'ul' || node.tagName === 'ol'),
		);
		if (!list) {
			report('Map Tree needs an authored Markdown list.');
			continue;
		}
		const links = descendantElements(list).filter((element): boolean => element.tagName === 'a');
		const hasDeploymentDependentLinks = links.some(
			(link): boolean => fragment(attributeValue(link, 'href') ?? '').kind === 'other',
		);
		for (const link of links) checkLink(link, tree);
		if (!root) continue;
		for (const section of descendantElements(root).filter(
			(element): boolean => element.tagName === 'ex-section',
		)) {
			const id = attributeValue(section, 'id');
			const branches = childElements(list).filter((item): boolean =>
				childElements(item)
					.filter((child): boolean => child.tagName !== 'ul' && child.tagName !== 'ol')
					.flatMap((child): HtmlElement[] => [child].concat(descendantElements(child)))
					.some((link): boolean => {
						if (link.tagName !== 'a') return false;
						const destination = fragment(attributeValue(link, 'href') ?? '');
						return destination.kind === 'local' && destination.id === id;
					}),
			);
			if (branches.length === 0 && hasDeploymentDependentLinks)
				problems.push({
					element: map,
					rule: 'map',
					severity: 'warning',
					message: `Cannot establish the branch for section "${id ?? ''}" without the deployed document URL; use its fragment-only href for a static check.`,
				});
			else if (branches.length !== 1)
				report(`Map needs one top-level linked branch for section "${id ?? ''}".`);
			for (const branch of branches) {
				const label = branch.childNodes
					.filter(
						(node): boolean =>
							!isHtmlElement(node) || (node.tagName !== 'ul' && node.tagName !== 'ol'),
					)
					.map(textContentOf)
					.join('')
					.trim();
				if (/(?:\s[·•]\s*\d+|\s\(\d+\))$/.test(label))
					report(
						`Omit the authored total on section "${id ?? ''}"; Map derives it from membership.`,
					);
			}
		}
	}
	return problems;
}
