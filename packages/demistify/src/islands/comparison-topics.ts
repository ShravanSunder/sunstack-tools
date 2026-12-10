import {
	normalizeTopicComparison,
	type TopicAlternativeChild,
	type TopicComparison,
	type TopicProblem,
} from '../core/comparison-topics.ts';
import { createPhosphorIcon } from '../core/icons.ts';
import { reportIssue } from '../core/issues.ts';
import { copyInspectionContent, registerInspectionCopy } from './inspection-copy.ts';

/** The direct `script[data-compare-topics]` children: inert metadata, never an alternative. */
export function isTopicSource(element: Element): element is HTMLScriptElement {
	return element.localName === 'script' && element.hasAttribute('data-compare-topics');
}

function describeChild(element: Element): string {
	return element.localName === 'section'
		? 'a <section> without data-compare-row'
		: `<${element.localName}>`;
}

function readAlternativeChild(element: Element): TopicAlternativeChild {
	const key = element.getAttribute('data-compare-row');
	return element.localName === 'section' && key !== null
		? { kind: 'row', key }
		: { kind: 'other', description: describeChild(element) };
}

function hasLooseText(element: Element): boolean {
	return Array.from(element.childNodes).some(
		(node): boolean => node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim(),
	);
}

export interface TopicComparisonReading {
	readonly result: TopicComparison;
	/** Direct section children: the alternatives, in authored order. */
	readonly alternatives: readonly HTMLElement[];
	readonly sources: readonly HTMLScriptElement[];
}

/** Reads the live authored DOM into the shared contract and validates it. */
export function readTopicComparison(owner: HTMLElement): TopicComparisonReading {
	const children = Array.from(owner.children).filter(
		(child): boolean => !child.classList.contains('ex-inspect-controls'),
	);
	const sources = children.filter(isTopicSource);
	const alternatives = children.filter(
		(child): child is HTMLElement => child instanceof HTMLElement && child.localName === 'section',
	);
	const result = normalizeTopicComparison({
		topicSources: sources.map((source) => ({
			text: source.textContent ?? '',
			type: source.getAttribute('type') ?? undefined,
			hasSrc: source.hasAttribute('src'),
		})),
		choose: owner.hasAttribute('choose'),
		slider: owner.hasAttribute('slider'),
		selected: owner.hasAttribute('selected'),
		otherOwnerChildren: children
			.filter((child): boolean => !isTopicSource(child) && child.localName !== 'section')
			.map(describeChild),
		alternatives: alternatives.map((alternative) => ({
			label: alternative.getAttribute('label') ?? undefined,
			tag: alternative.getAttribute('tag') ?? undefined,
			children: Array.from(alternative.children).map(readAlternativeChild),
			hasLooseText: hasLooseText(alternative),
		})),
	});
	return { result, alternatives, sources };
}

/** Reports every problem on the element it names, so authors see where to fix it. */
export function reportTopicProblems(
	owner: HTMLElement,
	reading: TopicComparisonReading,
	problems: readonly TopicProblem[],
): void {
	for (const problem of problems) {
		const { location } = problem;
		const element =
			location.kind === 'owner'
				? owner
				: location.kind === 'topics'
					? (reading.sources[0] ?? owner)
					: location.kind === 'alternative'
						? reading.alternatives[location.alternative]
						: reading.alternatives[location.alternative]?.children[location.child];
		reportIssue(element ?? owner, problem.message);
	}
}

/**
 * Shared topic rows across every alternative. Each keyed body stays inside its own alternative,
 * whose subgrid places it on the topic's data track; the label tracks between them hold one shared
 * label per topic. Only headers and labels are created here; authored bodies never move.
 */
export class TopicComparisonView {
	private readonly viewport = document.createElement('div');
	private readonly canvas = document.createElement('div');

	constructor(
		private readonly owner: HTMLElement,
		private readonly reading: TopicComparisonReading,
		model: Extract<TopicComparison, { readonly kind: 'valid' }>,
	) {
		const title =
			owner.getAttribute('label') ??
			model.alternatives.map((alternative): string => alternative.label).join(' and ');
		owner.classList.add('ex-comparison');
		owner.dataset['title'] = title;
		this.viewport.className = 'ex-comparison-viewport';
		// The canvas can be wider than a narrow page; its own region scrolls sideways from the keyboard.
		this.viewport.setAttribute('role', 'region');
		this.viewport.setAttribute('aria-label', title);
		this.viewport.tabIndex = 0;
		this.canvas.className = 'ex-comparison-canvas';
		this.canvas.dataset['view'] = 'topics';
		this.canvas.style.setProperty('--comparison-columns', String(model.alternatives.length));
		this.canvas.style.setProperty('--comparison-topics', String(model.topics.length));
		this.canvas.style.setProperty('--comparison-topic-tracks', String(model.topics.length * 2));

		const headers = model.alternatives.map((alternative, column): HTMLElement => {
			const header = document.createElement('header');
			header.className = 'ex-comparison-header';
			header.style.setProperty('--comparison-column', String(column + 1));
			const badge = document.createElement('ex-badge');
			badge.textContent = alternative.tag;
			const name = document.createElement('strong');
			name.textContent = alternative.label;
			header.append(badge, name);
			return header;
		});
		const labelIds = model.topics.map((): string => `ex-comparison-topic-${crypto.randomUUID()}`);
		const labels = model.topics.map((topic, index): HTMLElement => {
			const label = document.createElement('div');
			label.className = 'ex-comparison-topic';
			label.id = labelIds[index] ?? '';
			label.style.setProperty('--comparison-topic-row', String(index * 2 + 2));
			if (topic.icon) label.append(createPhosphorIcon(topic.icon));
			const text = document.createElement('span');
			text.textContent = topic.label;
			label.append(text);
			return label;
		});
		for (const [column, alternative] of model.alternatives.entries()) {
			const element = this.reading.alternatives[column];
			if (!element) continue;
			element.id ||= `ex-comparison-option-${crypto.randomUUID()}`;
			element.classList.add('ex-comparison-option');
			element.style.setProperty('--comparison-column', String(column + 1));
			element.setAttribute('role', 'region');
			element.setAttribute('aria-label', `${alternative.tag} ${alternative.label}`);
			const children = Array.from(element.children);
			for (const [topic, childIndex] of alternative.cells.entries()) {
				const cell = children[childIndex];
				if (!(cell instanceof HTMLElement)) continue;
				cell.classList.add('ex-comparison-cell');
				cell.style.setProperty('--comparison-topic-row', String(topic * 2 + 2));
				cell.setAttribute('role', 'group');
				cell.setAttribute('aria-labelledby', labelIds[topic] ?? '');
			}
		}
		// Labels follow the alternatives so they paint above the alternatives' empty label tracks.
		this.canvas.append(...headers, ...this.reading.alternatives, ...labels);
		this.viewport.append(this.canvas);
		owner.append(this.viewport);
		registerInspectionCopy(owner, (): HTMLElement => this.createCopy());
		this.canvas.dispatchEvent(new Event('island-ready', { bubbles: true }));
	}

	// Rendering is static and every alternative is visible; no listeners need rebinding.
	connect(): void {}
	disconnect(): void {}

	/** An independent authored copy: metadata script and alternatives, prepared afresh. */
	private createCopy(): HTMLElement {
		const copy = this.owner.cloneNode(false);
		if (!(copy instanceof HTMLElement))
			throw new Error('A comparison copy must be an HTML element.');
		copy.removeAttribute('prepared');
		const sources = this.reading.sources.map((source): Node => source.cloneNode(true));
		const alternatives = this.reading.alternatives.map((alternative): HTMLElement => {
			const side = copyInspectionContent(alternative);
			if (!side) throw new Error('A comparison alternative could not be copied.');
			return side;
		});
		copy.append(...sources, ...alternatives);
		return copy;
	}
}
