import { parse } from 'parse5';

import { availableHeadingFragment, headingSlug } from '../core/heading-fragments.ts';
import { parseMarkdownSource } from '../core/markdown-source.ts';
import { renderMarkdownContent } from '../render/markdown-content.ts';
import { readPageMarkup } from './design-authoring/design-page-markup.ts';
import {
	attributeMap,
	hasAncestor,
	isHtmlElement,
	textContentOf,
	walkElements,
	type HtmlElement,
} from './html-ast.ts';

export const runtimeSourcePattern = /runtime\.js(\?|$)/;

type ReadPageSource = (path: string) => Promise<string | undefined>;

export async function markdownTargets(
	pageElements: readonly HtmlElement[],
	readSource?: ReadPageSource,
): Promise<ReadonlySet<string>> {
	const targets = new Set<string>();
	const addDiagramTargets = (diagram: HtmlElement, ownerId: string): void => {
		targets.add(ownerId);
		for (const word of textContentOf(diagram).match(/[A-Za-z_][\w-]*/g) ?? [])
			targets.add(`${ownerId}--${word}`);
	};
	for (const diagram of pageElements.filter(
		(element): boolean => element.tagName === 'ex-mermaid',
	)) {
		const ownerId = attributeMap(diagram).get('id');
		if (ownerId) addDiagramTargets(diagram, ownerId);
	}
	const owners = pageElements.filter((element): boolean => element.tagName === 'ex-markdown');
	const sources = await Promise.all(
		owners.map((owner): Promise<string | undefined> => {
			const reference = attributeMap(owner).get('src');
			return reference && readSource ? readSource(reference) : Promise.resolve(undefined);
		}),
	);
	for (const [index, owner] of owners.entries()) {
		const attrs = attributeMap(owner);
		const prefix = attrs.get('id');
		if (!prefix) continue;
		const sourceElement = owner.childNodes
			.filter(isHtmlElement)
			.find((child): boolean => child.tagName === 'script');
		const external = sources[index];
		const content =
			external ??
			(sourceElement && attributeMap(sourceElement).has('data-ex-markdown-source')
				? parseMarkdownSource(textContentOf(sourceElement)).text
				: sourceElement
					? textContentOf(sourceElement)
					: textContentOf(owner));
		const rendered = Array.from(walkElements(parse(renderMarkdownContent(content))));
		const diagrams = rendered.filter((element): boolean => element.tagName === 'ex-mermaid');
		for (const [diagramIndex, diagram] of diagrams.entries())
			addDiagramTargets(diagram, `${prefix}--diagram-${diagramIndex + 1}`);
		const seen = new Map<string, number>();
		for (const heading of rendered.filter((element): boolean => /^h[1-6]$/.test(element.tagName))) {
			const slug = headingSlug(textContentOf(heading));
			const occurrence = (seen.get(slug) ?? 0) + 1;
			seen.set(slug, occurrence);
			targets.add(`${prefix}--${slug}${occurrence > 1 ? `-${occurrence}` : ''}`);
		}
	}
	return targets;
}

/** Source and generated fragment IDs usable by document navigation. */
export async function documentFragmentIds(
	html: string,
	readSource?: ReadPageSource,
): Promise<ReadonlySet<string>> {
	const elements = Array.from(walkElements(parse(html), false));
	const bindsRuntime = elements.some(
		(element): boolean =>
			element.tagName === 'script' &&
			runtimeSourcePattern.test(attributeMap(element).get('src') ?? ''),
	);
	const targets = new Set(await markdownTargets(elements, readSource));
	for (const element of elements) {
		const id = attributeMap(element).get('id');
		if (id && !element.namespaceURI.endsWith('svg') && !hasAncestor(element, ['svg']))
			targets.add(id);
	}
	if (!bindsRuntime) return targets;
	// The initiative authoring checker owns typed record placement and its anchor grammar.
	// The compiler checks raw linked HTML too, not just the prepared literal-ID projection.
	if (
		elements.some((element) => {
			const attrs = attributeMap(element);
			return (
				!attrs.has('id') &&
				(attrs.has('data-design-record') ||
					(element.tagName === 'ex-section-item' && attrs.has('record')))
			);
		})
	) {
		try {
			for (const anchor of readPageMarkup(html, 'linked document').recordAnchors)
				targets.add(anchor);
		} catch {
			// A malformed declaration is not a valid virtual anchor. Prepared documents
			// already contribute their literal IDs above.
		}
	}
	const owners = elements.filter((element): boolean => element.tagName === 'ex-nav');
	const defaultScope =
		elements.find((element): boolean => ['ex-document', 'main'].includes(element.tagName)) ??
		elements.find((element): boolean => element.tagName === 'body');
	const scopes = new Set(
		owners.map((owner): HtmlElement | undefined => {
			const reference = attributeMap(owner).get('for');
			return (
				(reference
					? elements.find((element): boolean => attributeMap(element).get('id') === reference)
					: undefined) ?? defaultScope
			);
		}),
	);
	if (!owners.length)
		scopes.add(elements.find((element): boolean => element.tagName === 'ex-document'));
	const assigned = new Set<HtmlElement>();
	for (const scope of scopes) {
		if (!scope) continue;
		for (const heading of walkElements(scope, false)) {
			if (!/^h[1-6]$/.test(heading.tagName) || attributeMap(heading).get('id')) continue;
			if (assigned.has(heading)) continue;
			assigned.add(heading);
			const base = `heading-${headingSlug(textContentOf(heading))}`;
			targets.add(availableHeadingFragment(base, (id): boolean => targets.has(id)));
		}
	}
	return targets;
}
