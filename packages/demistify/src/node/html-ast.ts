import type { DefaultTreeAdapterMap } from 'parse5';

export type HtmlNode = DefaultTreeAdapterMap['node'];
export type HtmlElement = DefaultTreeAdapterMap['element'];
export type HtmlParentNode = DefaultTreeAdapterMap['parentNode'];
export type HtmlTemplateElement = DefaultTreeAdapterMap['template'];

export function isHtmlElement(node: HtmlNode): node is HtmlElement {
	return 'tagName' in node;
}

export function isTemplateElement(element: HtmlElement): element is HtmlTemplateElement {
	return element.tagName === 'template';
}

export function* walkElements(
	parent: HtmlParentNode,
	includeTemplates = true,
): Generator<HtmlElement> {
	const children =
		isHtmlElement(parent) && isTemplateElement(parent) && 'content' in parent
			? includeTemplates
				? parent.content.childNodes
				: []
			: parent.childNodes;
	for (const child of children) {
		if (!isHtmlElement(child)) continue;
		yield child;
		if (isTemplateElement(child) && 'content' in child) {
			if (includeTemplates) yield* walkElements(child.content, includeTemplates);
		} else yield* walkElements(child, includeTemplates);
	}
}

export function childElements(element: HtmlElement): HtmlElement[] {
	return element.childNodes.filter(isHtmlElement);
}

export function descendantElements(element: HtmlElement): HtmlElement[] {
	return childElements(element).flatMap((child): HtmlElement[] =>
		[child].concat(descendantElements(child)),
	);
}

export function parentElement(element: HtmlElement): HtmlElement | undefined {
	const parent = element.parentNode;
	return parent && isHtmlElement(parent) ? parent : undefined;
}

export function hasAncestor(element: HtmlElement, tagNames: readonly string[]): boolean {
	for (let parent = parentElement(element); parent; parent = parentElement(parent)) {
		if (tagNames.includes(parent.tagName)) return true;
	}
	return false;
}

export function attributeValue(element: HtmlElement, name: string): string | undefined {
	return element.attrs.find((candidate): boolean => candidate.name === name)?.value;
}

export function attributeMap(element: HtmlElement): Map<string, string> {
	return new Map(
		element.attrs.map((attribute): [string, string] => [attribute.name, attribute.value]),
	);
}

export function textContentOf(node: HtmlNode): string {
	if ('value' in node && typeof node.value === 'string') return node.value;
	if (!isHtmlElement(node)) {
		return 'childNodes' in node ? node.childNodes.map(textContentOf).join('') : '';
	}
	const children = isTemplateElement(node) ? node.content.childNodes : node.childNodes;
	return children.map(textContentOf).join('');
}

export function hasLooseText(element: HtmlElement): boolean {
	return element.childNodes.some(
		(node): boolean => node.nodeName === '#text' && 'value' in node && Boolean(node.value.trim()),
	);
}
