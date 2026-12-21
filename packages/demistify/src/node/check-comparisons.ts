import {
	normalizeTopicComparison,
	topicAlternativeIconWarning,
	type TopicAlternativeChild,
	type TopicProblem,
} from '../core/comparison-topics.ts';
import {
	attributeValue,
	childElements,
	hasLooseText,
	textContentOf,
	type HtmlElement,
} from './html-ast.ts';

export interface ComparisonMarkupProblem {
	readonly element: HtmlElement;
	readonly severity: 'error' | 'warning';
	readonly message: string;
}

function isTopicSource(element: HtmlElement): boolean {
	return (
		element.tagName === 'script' && attributeValue(element, 'data-compare-topics') !== undefined
	);
}

function readAlternativeChild(element: HtmlElement): TopicAlternativeChild {
	const key = attributeValue(element, 'data-compare-row');
	return element.tagName === 'section' && key !== undefined
		? { kind: 'row', key }
		: { kind: 'other', tagName: element.tagName };
}

/** Reads one authored ex-compare into the shared topic contract and places each problem. */
function checkTopicComparison(owner: HtmlElement): ComparisonMarkupProblem[] {
	const children = childElements(owner);
	const sources = children.filter(isTopicSource);
	const alternatives = children.filter((child): boolean => child.tagName === 'section');
	const result = normalizeTopicComparison({
		topicSources: sources.map((source) => ({
			text: textContentOf(source),
			type: attributeValue(source, 'type'),
			hasSrc: attributeValue(source, 'src') !== undefined,
		})),
		choose: attributeValue(owner, 'choose') !== undefined,
		slider: attributeValue(owner, 'slider') !== undefined,
		selected: attributeValue(owner, 'selected') !== undefined,
		otherOwnerChildren: children
			.filter((child): boolean => !isTopicSource(child) && child.tagName !== 'section')
			.map((child): string => child.tagName),
		hasLooseText: hasLooseText(owner),
		alternatives: alternatives.map((alternative) => ({
			label: attributeValue(alternative, 'label'),
			tag: attributeValue(alternative, 'tag'),
			children: childElements(alternative).map(readAlternativeChild),
			hasLooseText: hasLooseText(alternative),
		})),
	});
	const iconWarnings = alternatives
		.filter((alternative): boolean => attributeValue(alternative, 'icon') !== undefined)
		.map((alternative): ComparisonMarkupProblem => ({
			element: alternative,
			severity: 'warning',
			message: topicAlternativeIconWarning,
		}));
	if (result.kind === 'valid') return iconWarnings;
	const place = ({ location }: TopicProblem): HtmlElement => {
		if (location.kind === 'owner') return owner;
		if (location.kind === 'topics') return sources[0] ?? owner;
		const alternative = alternatives[location.alternative] ?? owner;
		return location.kind === 'alternative'
			? alternative
			: (childElements(alternative)[location.child] ?? alternative);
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
export function checkComparisonMarkup(elements: readonly HtmlElement[]): ComparisonMarkupProblem[] {
	return elements
		.filter((element): boolean => element.tagName === 'ex-compare')
		.flatMap((owner): ComparisonMarkupProblem[] => {
			if (attributeValue(owner, 'view') === 'topics') return checkTopicComparison(owner);
			return childElements(owner).flatMap((child): ComparisonMarkupProblem[] => {
				if (isTopicSource(child))
					return [
						{
							element: child,
							severity: 'error',
							message: 'data-compare-topics is read only by view="topics".',
						},
					];
				if (attributeValue(child, 'tag') !== undefined)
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
