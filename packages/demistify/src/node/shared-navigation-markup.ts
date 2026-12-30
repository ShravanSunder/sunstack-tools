import { dirname, join } from 'node:path';

import { classifyDocumentLink } from '../core/document-links.ts';
import {
	sharedNavigationSchema,
	type NavigationTarget,
	type SharedMapNode,
} from '../core/shared-navigation.ts';
import { mapConcurrent } from './concurrency.ts';
import { attributeMap, isHtmlElement, type HtmlElement } from './html-ast.ts';

interface NavigationProblem {
	readonly severity: 'error' | 'warning';
	readonly message: string;
}

interface MissingTarget {
	readonly pathname: string;
	readonly fragment: string;
}

export type CachedSharedNavigation =
	| { readonly kind: 'missing' }
	| { readonly kind: 'malformed' }
	| { readonly kind: 'schema-errors'; readonly messages: readonly string[] }
	| {
			readonly kind: 'checked';
			readonly missingPages: readonly string[];
			readonly missingTargets: readonly MissingTarget[];
	  };

interface SharedNavigationCheck {
	readonly reference: string;
	readonly readSource: ((path: string) => Promise<string | undefined>) | undefined;
	readonly idsOnPage: (path: string) => Promise<ReadonlySet<string> | undefined>;
	readonly cacheKey?: string | undefined;
	readonly cache?: Map<string, Promise<CachedSharedNavigation>> | undefined;
}

function navigationError(message: string): NavigationProblem {
	return { severity: 'error', message };
}

/** Keep cached paths relative to the menu so each caller can report its own paths. */
export async function checkSharedNavigation(
	props: SharedNavigationCheck,
): Promise<readonly NavigationProblem[]> {
	const { reference, cache, cacheKey } = props;
	if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(reference))
		return [
			{
				severity: 'warning',
				message:
					'Remote shared navigation is validated at runtime; this check reads local sources only.',
			},
		];
	let checking = cacheKey === undefined ? undefined : cache?.get(cacheKey);
	if (!checking) {
		checking = validateSharedNavigation(props);
		if (cacheKey !== undefined) cache?.set(cacheKey, checking);
	}
	const outcome = await checking;
	const directory = dirname(reference);
	switch (outcome.kind) {
		case 'missing':
			return [navigationError(`Missing shared navigation source: ${reference}`)];
		case 'malformed':
			return [navigationError(`Malformed shared navigation JSON: ${reference}`)];
		case 'schema-errors':
			return outcome.messages.map(navigationError);
		case 'checked':
			return [
				...outcome.missingPages.map((pathname) =>
					navigationError(`Missing shared page: ${join(directory, pathname)}`),
				),
				...outcome.missingTargets.map(({ pathname, fragment }) =>
					navigationError(
						`Missing shared navigation target: ${join(directory, pathname)}#${fragment}`,
					),
				),
			];
		default:
			return assertNever(outcome);
	}
}

function assertNever(outcome: never): never {
	throw new Error(`Unexpected navigation outcome: ${JSON.stringify(outcome)}`);
}

async function validateSharedNavigation({
	reference,
	readSource,
	idsOnPage,
}: SharedNavigationCheck): Promise<CachedSharedNavigation> {
	const source = await readSource?.(reference);
	if (source === undefined) return { kind: 'missing' };
	let raw: unknown;
	try {
		raw = JSON.parse(source);
	} catch {
		return { kind: 'malformed' };
	}
	const parsed = sharedNavigationSchema.safeParse(raw);
	if (!parsed.success)
		return { kind: 'schema-errors', messages: parsed.error.issues.map((issue) => issue.message) };
	const navigation = parsed.data;
	const pages = await mapConcurrent(navigation.pages, 8, async ({ id, href }) => {
		if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) return undefined;
		const pathname = decodeURIComponent(href.split(/[?#]/)[0] ?? '');
		return { id, pathname, ids: await idsOnPage(join(dirname(reference), pathname)) };
	});
	const pagesById = new Map<string, NonNullable<(typeof pages)[number]>>();
	const missingPages: string[] = [];
	for (const page of pages) {
		if (!page) continue;
		if (!pagesById.has(page.id)) pagesById.set(page.id, page);
		if (!page.ids) missingPages.push(page.pathname);
	}
	const missingTargets: MissingTarget[] = [];
	const targets: NavigationTarget[] = [];
	const visit = (node: SharedMapNode): void => {
		if (node.target) targets.push(node.target);
		for (const child of node.children) visit(child);
	};
	for (const node of navigation.map) visit(node);
	for (const route of navigation.walkthroughs)
		for (const step of route.steps) if (step.target) targets.push(step.target);
	const checked = new Set<string>();
	for (const target of targets) {
		const key = `${target.page}#${target.fragment ?? ''}`;
		if (checked.has(key)) continue;
		checked.add(key);
		const page = pagesById.get(target.page);
		if (page?.ids && target.fragment && !page.ids.has(target.fragment))
			missingTargets.push({ pathname: page.pathname, fragment: target.fragment });
	}
	return { kind: 'checked', missingPages, missingTargets };
}

interface TreeMarkupProblem extends NavigationProblem {
	readonly element: HtmlElement;
}

function isWithinElement(element: HtmlElement, scope: HtmlElement): boolean {
	for (
		let parent = element.parentNode;
		parent;
		parent = 'parentNode' in parent ? parent.parentNode : null
	)
		if (parent === scope) return true;
	return false;
}

export function checkSharedTreeMarkup(
	elements: readonly HtmlElement[],
	ids: ReadonlyMap<string, HtmlElement>,
	inertTemplateElements: ReadonlySet<HtmlElement>,
): TreeMarkupProblem[] {
	const problems: TreeMarkupProblem[] = [];
	const report = (
		element: HtmlElement,
		severity: NavigationProblem['severity'],
		message: string,
	): void => {
		problems.push({ element, severity, message });
	};
	const navigationOwners = elements.filter(
		(element): boolean => element.tagName === 'ex-nav' && !inertTemplateElements.has(element),
	);
	const commonScope = elements.find(
		(element): boolean =>
			['ex-document', 'main'].includes(element.tagName) && !inertTemplateElements.has(element),
	);
	const navigationScope = (owner: HtmlElement): HtmlElement | undefined =>
		ids.get(attributeMap(owner).get('for') ?? '') ?? commonScope;
	const checkTree = (tree: HtmlElement): void => {
		const owners = navigationOwners.filter((owner): boolean => {
			const scope = navigationScope(owner);
			return !!scope && isWithinElement(tree, scope);
		});
		const owner = owners[0];
		if (!owner || !attributeMap(owner).has('src') || owners.length !== 1)
			report(tree, 'error', 'A shared Tree needs one shared navigation source for its document.');
		if (
			tree.childNodes.some((child): boolean => {
				if ('value' in child && Boolean(child.value.trim())) return true;
				if (!isHtmlElement(child)) return false;
				const attributes = attributeMap(child);
				return (
					child.tagName !== 'a' || attributes.get('slot') !== 'details' || !attributes.has('hidden')
				);
			})
		)
			report(tree, 'error', 'A shared Tree accepts only hidden, local Details links.');

		const fromIds = new Set<string>();
		const localDocument = new URL('https://demistify.invalid/');
		for (const link of tree.childNodes.filter(isHtmlElement)) {
			const attributes = attributeMap(link);
			if (link.tagName !== 'a' || attributes.get('slot') !== 'details') continue;
			const from = attributes.get('data-for') ?? '';
			const href = attributes.get('href') ?? '';
			const fromFragment = classifyDocumentLink(from, localDocument);
			const destination = classifyDocumentLink(href, localDocument);
			if (
				!from.startsWith('#') ||
				!href.startsWith('#') ||
				fromFragment.kind !== 'local' ||
				destination.kind !== 'local'
			) {
				report(link, 'error', 'Tree Details require local fragments in data-for and href.');
				continue;
			}
			const target = ids.get(destination.reference);
			if (
				!ids.has(fromFragment.reference) ||
				!target ||
				target === tree ||
				isWithinElement(target, tree) ||
				isWithinElement(tree, target)
			)
				report(link, 'error', 'Tree Details need existing, independent sections.');
			if (fromIds.has(fromFragment.reference))
				report(link, 'error', `Duplicate Tree Details for "#${fromFragment.reference}".`);
			fromIds.add(fromFragment.reference);
		}
	};

	for (const element of elements)
		if (
			element.tagName === 'ex-tree' &&
			attributeMap(element).has('navigation') &&
			!inertTemplateElements.has(element)
		)
			checkTree(element);
	return problems;
}
