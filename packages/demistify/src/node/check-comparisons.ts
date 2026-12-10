import type { DefaultTreeAdapterMap } from 'parse5';

import {
	normalizeTopicComparison,
	topicAlternativeIconWarning,
	type TopicAlternativeChild,
	type TopicProblem,
} from '../core/comparison-topics.ts';

type AuthoredElement = DefaultTreeAdapterMap['element'];

export interface ComparisonMarkupProblem {
	readonly element: AuthoredElement;
	readonly severity: 'error' | 'warning';
	readonly message: string;
}

function childrenOf(element: AuthoredElement): AuthoredElement[] {
	return element.childNodes.filter((child): child is AuthoredElement => 'tagName' in child);
}

function attribute(element: AuthoredElement, name: string): string | undefined {
	return element.attrs.find((candidate): boolean => candidate.name === name)?.value;
}

function textOf(element: AuthoredElement): string {
	return element.childNodes
		.map((node): string => ('value' in node ? node.value : 'tagName' in node ? textOf(node) : ''))
		.join('');
}

function hasLooseText(element: AuthoredElement): boolean {
	return element.childNodes.some(
		(node): boolean => node.nodeName === '#text' && 'value' in node && !!node.value.trim(),
	);
}

function isTopicSource(element: AuthoredElement): boolean {
	return element.tagName === 'script' && attribute(element, 'data-compare-topics') !== undefined;
}

function readAlternativeChild(element: AuthoredElement): TopicAlternativeChild {
	const key = attribute(element, 'data-compare-row');
	return element.tagName === 'section' && key !== undefined
		? { kind: 'row', key }
		: { kind: 'other', tagName: element.tagName };
}

/** Reads one authored ex-compare into the shared topic contract and places each problem. */
function checkTopicComparison(owner: AuthoredElement): ComparisonMarkupProblem[] {
	const children = childrenOf(owner);
	const sources = children.filter(isTopicSource);
	const alternatives = children.filter((child): boolean => child.tagName === 'section');
	const result = normalizeTopicComparison({
		topicSources: sources.map((source) => ({
			text: textOf(source),
			type: attribute(source, 'type'),
			hasSrc: attribute(source, 'src') !== undefined,
		})),
		choose: attribute(owner, 'choose') !== undefined,
		slider: attribute(owner, 'slider') !== undefined,
		selected: attribute(owner, 'selected') !== undefined,
		otherOwnerChildren: children
			.filter((child): boolean => !isTopicSource(child) && child.tagName !== 'section')
			.map((child): string => child.tagName),
		hasLooseText: hasLooseText(owner),
		alternatives: alternatives.map((alternative) => ({
			label: attribute(alternative, 'label'),
			tag: attribute(alternative, 'tag'),
			children: childrenOf(alternative).map(readAlternativeChild),
			hasLooseText: hasLooseText(alternative),
		})),
	});
	const iconWarnings = alternatives
		.filter((alternative): boolean => attribute(alternative, 'icon') !== undefined)
		.map((alternative): ComparisonMarkupProblem => ({
			element: alternative,
			severity: 'warning',
			message: topicAlternativeIconWarning,
		}));
	if (result.kind === 'valid') return iconWarnings;
	const place = ({ location }: TopicProblem): AuthoredElement => {
		if (location.kind === 'owner') return owner;
		if (location.kind === 'topics') return sources[0] ?? owner;
		const alternative = alternatives[location.alternative] ?? owner;
		return location.kind === 'alternative'
			? alternative
			: (childrenOf(alternative)[location.child] ?? alternative);
	};
	return [
		...result.problems.map((problem): ComparisonMarkupProblem => ({
			element: place(problem),
			severity: 'error',
			message: problem.message,
		})),
		...iconWarnings,
	];
}

/**
 * Topic comparisons use the shared contract; other views must not carry topic metadata or badges,
 * which only `view="topics"` reads.
 */
export function checkComparisonMarkup(
	elements: readonly AuthoredElement[],
): ComparisonMarkupProblem[] {
	return elements
		.filter((element): boolean => element.tagName === 'ex-compare')
		.flatMap((owner): ComparisonMarkupProblem[] => {
			if (attribute(owner, 'view') === 'topics') return checkTopicComparison(owner);
			return childrenOf(owner).flatMap((child): ComparisonMarkupProblem[] => {
				if (isTopicSource(child))
					return [
						{
							element: child,
							severity: 'error',
							message: 'data-compare-topics is read only by view="topics".',
						},
					];
				if (attribute(child, 'tag') !== undefined)
					return [
						{
							element: child,
							severity: 'warning',
							message: 'tag shows a badge only in view="topics"; remove it or use that view.',
						},
					];
				return [];
			});
		});
}
