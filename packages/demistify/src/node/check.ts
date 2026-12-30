/**
 * Static checks for an explainer page, run in Node without a browser: vocabulary, attribute values,
 * id references, nesting, island sources, diagrams and styling. Each finding names its line and,
 * when the repair is mechanical, carries the text edit that fixes it.
 */
import { dirname, join } from 'node:path';

import { parse } from 'parse5';

import { parseDeliverablesView } from '../core/deliverables-view.ts';
import { parseInitiativeView } from '../core/initiative-view.ts';
import { parseProjectOverviewView } from '../core/project-overview-view.ts';
import { checkAttributes, closest, taughtElements, vocabulary } from '../vocabulary.ts';
import { checkComparisonMarkup } from './check-comparisons.ts';
import {
	checkBareMarkdownFormatting,
	checkBreakdownElement,
	checkChoiceOptionElement,
	checkCodeElement,
	checkDirectoryFiltersElement,
	checkIslandSourceElement,
	checkMermaidElement,
	checkProgressElement,
	checkTraceElement,
	cssProblems,
	type ElementReportInput,
} from './check-element-rules.ts';
import { documentFragmentIds, markdownTargets, runtimeSourcePattern } from './check-fragments.ts';
import { sectionMarkupProblem } from './design-authoring/section-layout.ts';
import { checkDesignMarkup } from './design-markup.ts';
import {
	attributeMap,
	hasAncestor,
	isHtmlElement,
	isTemplateElement,
	parentElement,
	textContentOf,
	walkElements,
	type HtmlElement,
} from './html-ast.ts';
import { checkMapMarkup } from './map-markup.ts';
import {
	type CachedSharedNavigation,
	checkSharedNavigation,
	checkSharedTreeMarkup,
} from './shared-navigation-markup.ts';

export { documentFragmentIds };

export interface TextEdit {
	readonly start: number;
	readonly end: number;
	readonly text: string;
}
export interface Finding {
	readonly line: number;
	readonly column: number;
	readonly severity: 'error' | 'warning';
	readonly rule: string;
	readonly message: string;
	readonly edit?: TextEdit;
}

const elementAliases: Readonly<Record<string, string>> = {
	'ex-story': 'ex-section with ex-section-item and native details',
	'ex-fold-toggle': 'native details',
	'ex-timeline': 'ex-trace',
	'ex-explorer': 'ex-tree or ex-mermaid',
	'ex-zoom': 'ex-mermaid with its built-in controls',
	'ex-decision': 'ex-choice',
	'ex-diagram-diff': 'ex-diff',
	'ex-layer': 'ex-layers',
	'ex-requirements': 'ex-tree',
	'ex-diagram': 'ex-mermaid',
	'ex-chart': 'ex-mermaid (xychart-beta)',
	'ex-graph': 'ex-mermaid',
	'ex-row': 'ex-grid',
	'ex-columns': 'ex-grid',
	'ex-box': 'ex-card',
	'ex-panel': 'ex-card',
	'ex-warning': 'ex-callout tone="risk"',
	'ex-tab': '<section label> inside ex-tabs',
	'ex-steps': 'ex-presentation',
	'ex-connector': 'ex-arrow',
	'ex-link': 'ex-arrow',
};

const generatedOverviewTags = new Set([
	'ex-deliverables',
	'ex-initiative-overview',
	'ex-project-overview',
	'ex-milestone-overview',
	'ex-projects-directory',
	'ex-milestones-directory',
	'ex-decisions-directory',
	'ex-work-log-directory',
	'ex-work-log-page',
]);

function isSectionRecordChoice(element: HtmlElement | undefined): boolean {
	if (element?.tagName !== 'ex-choice') return false;
	const sectionItem = parentElement(element);
	return (
		sectionItem?.tagName === 'ex-section-item' &&
		Boolean(attributeMap(sectionItem).get('record')?.trim())
	);
}

function isDedicatedGalleryDocument(gallery: HtmlElement, documentCount: number): boolean {
	const parent = parentElement(gallery);
	if (parent?.tagName !== 'ex-document' || documentCount !== 1) return false;
	const content = parent.childNodes.filter((child): boolean => {
		if ('value' in child) return child.value.trim().length > 0;
		return (
			isHtmlElement(child) &&
			!['script', 'template', 'style'].includes(child.tagName) &&
			!attributeMap(child).has('hidden')
		);
	});
	if (content.length === 1) return content[0] === gallery;
	const heading = content[0];
	return (
		content.length === 2 &&
		!!heading &&
		isHtmlElement(heading) &&
		heading.tagName === 'h1' &&
		content[1] === gallery
	);
}

export interface CheckCache {
	readonly pageIds: Map<string, Promise<ReadonlySet<string> | undefined>>;
	readonly sharedNavigations: Map<string, Promise<CachedSharedNavigation>>;
}

export function createCheckCache(): CheckCache {
	return { pageIds: new Map(), sharedNavigations: new Map() };
}

export interface CheckOptions {
	/** Render each diagram with the diagram engine to catch syntax the engine rejects. */
	readonly diagrams?: boolean;
	/** Reads a diagram file named by `src`, relative to the page. */
	readonly readSource?: (path: string) => Promise<string | undefined>;
	/** Canonical file key shared across pages. Return undefined for a page-local lookup. */
	readonly resolveSourceKey?: ((path: string) => string | undefined) | undefined;
	/** Share only across checks of the same unchanged sources. */
	readonly cache?: CheckCache | undefined;
}

interface ReportFindingInput extends ElementReportInput {
	readonly edit?: TextEdit;
}

export async function checkHtml(source: string, options: CheckOptions = {}): Promise<Finding[]> {
	const findings: Finding[] = [];
	for (const message of checkDesignMarkup(source))
		findings.push({ line: 1, column: 1, severity: 'error', rule: 'design-collection', message });
	const document = parse(source, { sourceCodeLocationInfo: true });
	const elements = Array.from(walkElements(document));
	const inertTemplateElements = new Set(
		elements
			.filter(isTemplateElement)
			.flatMap((template): HtmlElement[] => Array.from(walkElements(template.content))),
	);
	const documentCount = elements.filter(
		(element): boolean => element.tagName === 'ex-document' && !inertTemplateElements.has(element),
	).length;
	const report = ({
		element,
		severity,
		rule,
		message,
		attribute,
		edit,
	}: ReportFindingInput): void => {
		const location = element.sourceCodeLocation;
		const place =
			(attribute ? location?.attrs?.[attribute] : undefined) ?? location?.startTag ?? location;
		findings.push({
			line: place?.startLine ?? 1,
			column: place?.startCol ?? 1,
			severity,
			rule,
			message,
			...(edit ? { edit } : {}),
		});
	};
	for (const element of elements) {
		const problem = sectionMarkupProblem(element);
		if (problem) report({ element, severity: 'error', rule: 'section', message: problem });
	}

	// Ids outside SVG, and words in diagram sources (route steps may target diagram nodes).
	const ids = new Map<string, HtmlElement>();
	const diagramWords = new Map<string, ReadonlySet<string>>();
	for (const element of elements) {
		if (element.tagName === 'ex-mermaid') {
			const ownerId = attributeMap(element).get('id');
			if (ownerId)
				diagramWords.set(ownerId, new Set(textContentOf(element).match(/[A-Za-z_][\w-]*/g) ?? []));
		}
		const id = attributeMap(element).get('id');
		if (!id || element.namespaceURI.endsWith('svg') || hasAncestor(element, ['svg'])) continue;
		if (ids.has(id))
			report({
				element,
				severity: 'error',
				rule: 'duplicate-id',
				message: `Duplicate id "${id}"; ids must be unique.`,
				attribute: 'id',
			});
		else ids.set(id, element);
	}

	for (const target of await markdownTargets(elements, options.readSource))
		if (!ids.has(target)) {
			const owner = elements.find((element): boolean => element.tagName === 'ex-markdown');
			if (owner) ids.set(target, owner);
		}
	for (const problem of checkMapMarkup(elements, new Set(ids.keys())))
		report({
			element: problem.element,
			severity: problem.severity ?? 'error',
			rule: problem.rule,
			message: problem.message,
		});
	for (const problem of checkComparisonMarkup(elements))
		report({
			element: problem.element,
			severity: problem.severity,
			rule: 'comparison',
			message: problem.message,
		});

	const engine =
		options.diagrams !== false &&
		elements.some((element): boolean => element.tagName === 'ex-mermaid')
			? await import('beautiful-mermaid')
			: undefined;
	const localOtherPages = new Map<string, Promise<ReadonlySet<string> | undefined>>();
	const sourceKey = (path: string): string | undefined =>
		options.cache && !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(path)
			? options.resolveSourceKey?.(path)
			: undefined;
	const idsOnPage = (file: string): Promise<ReadonlySet<string> | undefined> => {
		const canonicalKey = sourceKey(file);
		const store =
			canonicalKey !== undefined && options.cache ? options.cache.pageIds : localOtherPages;
		const key = canonicalKey ?? file;
		const cached = store.get(key);
		if (cached) return cached;
		const checking = (async (): Promise<ReadonlySet<string> | undefined> => {
			const html = await options.readSource?.(file);
			if (html === undefined) return undefined;
			return documentFragmentIds(
				html,
				(path) => options.readSource?.(join(dirname(file), path)) ?? Promise.resolve(undefined),
			);
		})();
		store.set(key, checking);
		return checking;
	};
	for (const problem of checkSharedTreeMarkup(elements, ids, inertTemplateElements))
		report({
			element: problem.element,
			severity: problem.severity,
			rule: 'shared-navigation',
			message: problem.message,
		});
	let loadsTheme = false;
	let loadsRuntime = false;
	const sharedChecks = new Map(
		await Promise.all(
			elements
				.filter(
					(element): boolean => element.tagName === 'ex-nav' && attributeMap(element).has('src'),
				)
				.map(async (element) => {
					const reference = attributeMap(element).get('src') ?? '';
					const problems = await checkSharedNavigation({
						reference,
						cache: options.cache?.sharedNavigations,
						cacheKey: sourceKey(reference),
						readSource: options.readSource,
						idsOnPage,
					});
					return [element, problems] as const;
				}),
		),
	);
	for (const element of elements) {
		const name = element.tagName;
		const attributes = attributeMap(element);
		for (const problem of sharedChecks.get(element) ?? [])
			report({
				element,
				severity: problem.severity,
				rule: 'shared-navigation',
				message: problem.message,
			});
		if (
			name === 'ex-nav' &&
			attributes.has('src') &&
			(Array.from(walkElements(element)).some((child): boolean =>
				['pages', 'presentations'].includes(attributeMap(child).get('slot') ?? ''),
			) ||
				elements.some(
					(child): boolean =>
						!inertTemplateElements.has(child) &&
						['ex-map', 'ex-presentation'].includes(child.tagName),
				))
		)
			report({
				element,
				severity: 'error',
				rule: 'shared-navigation',
				message:
					'Shared navigation cannot also own authored page lists, Map or Walkthrough declarations.',
			});
		if (
			name === 'ex-gallery' &&
			!inertTemplateElements.has(element) &&
			!isDedicatedGalleryDocument(element, documentCount)
		)
			report({
				element,
				severity: 'error',
				rule: 'gallery-page',
				message:
					'A Gallery needs a dedicated page: one <ex-gallery> directly in <ex-document>, with only an optional preceding <h1>. Move prose to another page and link here; use an ordinary <figure> for an inline picture.',
			});
		if (name === 'ex-directory-filters') checkDirectoryFiltersElement(element, elements, report);
		if (name === 'link' && /theme\.css(\?|$)/.test(attributes.get('href') ?? '')) loadsTheme = true;
		if (name === 'script' && runtimeSourcePattern.test(attributes.get('src') ?? ''))
			loadsRuntime = true;
		if (name === 'style')
			for (const property of new Set(cssProblems(textContentOf(element))))
				report({
					element,
					severity: 'warning',
					rule: 'styling',
					message: `<style> sets ${property}; the library owns colour, borders, type and shadows. Keep only layout CSS.`,
				});
		const inlineStyle = attributes.get('style');
		if (inlineStyle)
			for (const property of new Set(cssProblems(inlineStyle)))
				report({
					element,
					severity: 'warning',
					rule: 'styling',
					message: `style sets ${property}; keep only layout CSS (grid, flex, gaps, positions, sizes).`,
					attribute: 'style',
				});
		const parent = parentElement(element);
		const recordChoice = isSectionRecordChoice(element);
		const recordOption = name === 'ex-option' && isSectionRecordChoice(parent);
		for (const problem of checkAttributes(name, attributes, parent?.tagName)) {
			if (
				((recordChoice || recordOption) &&
					(problem.attribute === 'id' || problem.attribute === 'title') &&
					!attributes.has(problem.attribute)) ||
				(name === 'ex-breakdown' && problem.attribute === 'scale') ||
				(name === 'data' && parent?.tagName === 'ex-breakdown' && problem.attribute === 'series')
			)
				continue;
			const location = element.sourceCodeLocation?.attrs?.[problem.attribute];
			const edit =
				problem.fix && location
					? {
							start: location.startOffset,
							end: location.endOffset,
							text: `${problem.fix.name ?? problem.attribute}="${problem.fix.value ?? attributes.get(problem.attribute) ?? ''}"`,
						}
					: undefined;
			report({
				element,
				severity: problem.severity ?? 'error',
				rule: 'attribute',
				message: problem.message,
				...(location ? { attribute: problem.attribute } : {}),
				...(edit ? { edit } : {}),
			});
		}
		if (!name.startsWith('ex-')) continue;

		const spec = vocabulary[name];
		if (!spec) {
			const meant = elementAliases[name] ?? closest(name, taughtElements);
			report({
				element,
				severity: 'error',
				rule: 'unknown-element',
				message: `Unknown element <${name}>.${meant ? ` Use ${meant}.` : ` Known: ${taughtElements.join(', ')}.`}`,
			});
			continue;
		}

		if (name === 'ex-choice') {
			const children = element.childNodes
				.filter(isHtmlElement)
				.filter(
					(child) =>
						(!recordChoice && !attributes.has('data-decision')) ||
						child.tagName !== 'template' ||
						!attributeMap(child).has('data-record-body'),
				);
			if (!children.length || children.some((child): boolean => child.tagName !== 'ex-option'))
				report({
					element,
					severity: 'error',
					rule: 'choice',
					message: 'A choice needs direct ex-option children.',
				});
		}
		if (name === 'ex-option')
			checkChoiceOptionElement({ element, parent, attributes, recordOption, report });
		if (name === 'ex-document') {
			for (const field of ['document-id', 'revision'])
				if (attributes.has(field) && !attributes.get(field)?.trim())
					report({
						element,
						severity: 'error',
						rule: 'comments',
						message: `An explicit ${field} must not be empty.`,
					});
		}
		if (name === 'ex-comments') {
			const binding = attributes.get('for');
			const target = binding ? ids.get(binding) : undefined;
			if (!target || target.tagName !== 'ex-document')
				report({
					element,
					severity: 'error',
					rule: 'comments',
					message: 'Comments must bind to an original ex-document with an id.',
				});
			if (
				binding &&
				elements.filter(
					(candidate): boolean =>
						candidate.tagName === 'ex-comments' && attributeMap(candidate).get('for') === binding,
				).length > 1
			)
				report({
					element,
					severity: 'error',
					rule: 'comments',
					message: 'A document can have only one Comments surface.',
				});
		}
		if (name === 'ex-progress') checkProgressElement(element, attributes, report);
		if (name === 'ex-breakdown') checkBreakdownElement(element, attributes, report);
		if (spec.within && !hasAncestor(element, spec.within))
			report({
				element,
				severity: 'error',
				rule: 'nesting',
				message: `<${name}> belongs inside <${spec.within.join('> or <')}>.`,
			});

		// References to other elements.
		for (const [attribute, attributeSpec] of Object.entries(spec.attributes)) {
			const value = attributes.get(attribute);
			if (!value || (attributeSpec.type.kind !== 'id' && attributeSpec.type.kind !== 'ids'))
				continue;
			for (const target of value.split(/\s+/).filter(Boolean)) {
				if ((name === 'ex-step' || name === 'ex-presentation') && /\.html?($|[?#])/i.test(target)) {
					const [file = '', hash = ''] = target.split('#');
					// oxlint-disable-next-line no-await-in-loop -- other pages are read once each, in page order.
					const otherIds = options.readSource ? await idsOnPage(file) : new Set<string>([hash]);
					if (!otherIds)
						report({
							element,
							severity: 'error',
							rule: 'missing-page',
							message: `${attribute}="${target}": ${file} is not a page next to this one.`,
							attribute,
						});
					else if (hash && !otherIds.has(decodeURIComponent(hash)))
						report({
							element,
							severity: 'error',
							rule: 'missing-id',
							message: `${attribute}="${target}": ${file} has no element with id "${hash}".`,
							attribute,
						});
					continue;
				}
				if (
					ids.has(target) ||
					(name === 'ex-step' &&
						target.includes('--') &&
						diagramWords
							.get(target.slice(0, target.lastIndexOf('--')))
							?.has(target.slice(target.lastIndexOf('--') + 2)))
				)
					continue;
				const meant = closest(target, ids.keys());
				report({
					element,
					severity: 'error',
					rule: 'missing-id',
					message: `${attribute}="${target}" matches no element id.${meant ? ` Did you mean "${meant}"?` : ''}`,
					attribute,
				});
			}
		}

		if (generatedOverviewTags.has(name) && options.readSource) {
			const file = attributes.get('src')?.trim();
			// oxlint-disable-next-line no-await-in-loop -- inspect this island's declared data source.
			const deliverySource = file ? await options.readSource(file) : undefined;
			try {
				if (deliverySource === undefined)
					throw new Error(`Cannot read generated data for <${name}>.`);
				if (name === 'ex-deliverables') parseDeliverablesView(deliverySource);
				else if (name === 'ex-project-overview') parseProjectOverviewView(deliverySource);
				else parseInitiativeView(deliverySource);
			} catch (error) {
				report({
					element,
					severity: 'error',
					rule: name === 'ex-deliverables' ? 'deliverables-source' : 'project-overview-source',
					message: error instanceof Error ? error.message : `Invalid data for <${name}>.`,
					attribute: 'src',
				});
			}
		}

		if (name === 'ex-trace') checkTraceElement(element, report);

		if (name === 'ex-tabs')
			for (const child of element.childNodes.filter(isHtmlElement))
				if (child.tagName !== 'section' || !attributeMap(child).has('label'))
					report({
						element: child,
						severity: 'warning',
						rule: 'tabs',
						message: 'Each view in ex-tabs is a <section label="…">.',
					});

		if (name === 'ex-markdown' && attributes.has('src')) {
			const reference = attributes.get('src') ?? '';
			// oxlint-disable-next-line no-await-in-loop -- check each referenced source with the caller's resolver.
			const text = options.readSource ? await options.readSource(reference) : undefined;
			if (!reference.trim() || (options.readSource && text === undefined))
				report({
					element,
					severity: 'error',
					rule: 'markdown-source',
					message: `Cannot read Markdown source "${reference}"; provide the file beside the page or embed it.`,
					attribute: 'src',
				});
		}

		if (spec.source) checkIslandSourceElement({ element, sourceType: spec.source, report });

		if (name === 'ex-code') checkCodeElement(element, attributes, report);
		if (name === 'ex-mermaid' && options.diagrams !== false)
			// oxlint-disable-next-line no-await-in-loop -- diagram files are read one at a time, in page order.
			await checkMermaidElement({
				element,
				attributes,
				renderMermaidSvg: engine?.renderMermaidSVG,
				readSource: options.readSource,
				report,
			});
	}

	findings.push(...checkBareMarkdownFormatting(elements));

	if (!loadsTheme || !loadsRuntime) {
		const head = elements.find((element): boolean => element.tagName === 'head');
		const missing = [
			loadsTheme ? '' : '<link rel="stylesheet" href="…/theme.css">',
			loadsRuntime ? '' : '<script type="module" src="…/runtime.js"></script>',
		].filter(Boolean);
		if (head)
			report({
				element: head,
				severity: 'error',
				rule: 'library',
				message: `Load the library in <head>: ${missing.join(' and ')}.`,
			});
	}
	return findings.toSorted(
		(first, second): number => first.line - second.line || first.column - second.column,
	);
}

/** Applies every finding's edit, last first so earlier offsets stay valid. */
export function applyEdits(source: string, findings: readonly Finding[]): string {
	const edits = findings
		.flatMap((finding): TextEdit[] => (finding.edit ? [finding.edit] : []))
		.toSorted((first, second): number => second.start - first.start);
	let result = source;
	let limit = Infinity;
	for (const edit of edits) {
		if (edit.end > limit) continue;
		result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
		limit = edit.start;
	}
	return result;
}

/**
 * One line per problem, the form an agent reads fastest. A problem repeated on several lines is
 * printed once with every line number, so a page with twenty untoned cards costs one line.
 */
export function formatFindings(file: string, findings: readonly Finding[]): string {
	const groups = new Map<string, Finding[]>();
	for (const finding of findings) {
		const key = `${finding.severity} ${finding.rule}: ${finding.message}${finding.edit ? ' (fixable)' : ''}`;
		groups.set(key, [...(groups.get(key) ?? []), finding]);
	}
	return Array.from(groups, ([key, group]): string => {
		const [first] = group;
		const place =
			group.length === 1 && first
				? `${first.line}:${first.column}`
				: group.map((finding): number => finding.line).join(',');
		return `${file}:${place} ${key}`;
	}).join('\n');
}
