import { z } from 'zod';

import { resolveSubjectIcon, subjectIcons } from './subject-icons.ts';

/**
 * The topic comparison contract, shared by the runtime, the `demistify check` CLI and the
 * generated JSON Schema. One ordered topic list owns row order, labels and optional icons; each
 * alternative supplies one keyed body per topic. Pure data and logic; safe in Node and the browser.
 */

const topicIconSchema = z.enum(subjectIcons, {
	error: (issue): string => {
		const meant = typeof issue.input === 'string' ? resolveSubjectIcon(issue.input) : undefined;
		return meant
			? `"${String(issue.input)}" is not a curated icon; write "${meant}".`
			: `Icon must be one of the curated subject icons: ${subjectIcons.join(', ')}.`;
	},
});

export const compareTopicSchema = z.strictObject({
	id: z
		.string()
		.regex(/^\S+$/, 'Topic id must be nonempty text without spaces.')
		.describe('Row key matched by data-compare-row on each alternative’s direct sections.'),
	label: z.string().regex(/\S/, 'Topic label must not be empty.').describe('Shared row label.'),
	icon: topicIconSchema
		.optional()
		.describe('Optional curated subject icon shown before the label.'),
});

export const compareTopicsSchema = z
	.array(compareTopicSchema)
	.min(1, 'Declare at least one topic.')
	.describe(
		'Ordered topics for <ex-compare view="topics">, authored in <script type="application/json" data-compare-topics>. Topic ids must be unique.',
	)
	.superRefine((topics, context): void => {
		const seen = new Set<string>();
		for (const [index, topic] of topics.entries()) {
			if (seen.has(topic.id))
				context.addIssue({
					code: 'custom',
					path: [index, 'id'],
					message: `Duplicate topic id "${topic.id}".`,
				});
			seen.add(topic.id);
		}
	});

export type CompareTopic = Readonly<z.infer<typeof compareTopicSchema>>;

/** The published JSON Schema for the topic list; uniqueness of ids is checked beyond it. */
export function compareTopicsJsonSchema(): Record<string, unknown> {
	return z.toJSONSchema(compareTopicsSchema, { target: 'draft-2020-12' });
}

/** Where a problem sits, so each caller can point at its own element or source line. */
export type TopicProblemLocation =
	| { readonly kind: 'owner' }
	| { readonly kind: 'topics' }
	| { readonly kind: 'alternative'; readonly alternative: number }
	| { readonly kind: 'alternative-child'; readonly alternative: number; readonly child: number };

export interface TopicProblem {
	readonly location: TopicProblemLocation;
	readonly message: string;
}

/** One direct child of an alternative: a keyed body section, or another element by tag name. */
export type TopicAlternativeChild =
	| { readonly kind: 'row'; readonly key: string }
	| { readonly kind: 'other'; readonly tagName: string };

/** How a misplaced child is named in every runtime and CLI message. */
function describeMisplacedChild(tagName: string): string {
	return tagName === 'section' ? 'a <section> without data-compare-row' : `<${tagName}>`;
}

/**
 * Topic headers show only the badge and label, so an alternative's icon has no place in this view.
 * A warning: the comparison still renders.
 */
export const topicAlternativeIconWarning =
	'icon is not shown in view="topics"; the header shows the tag badge and label only.';

export interface TopicAlternativeInput {
	readonly label: string | undefined;
	/** `undefined` when the author omitted `tag`; an empty string is an authored empty tag. */
	readonly tag: string | undefined;
	readonly children: readonly TopicAlternativeChild[];
	/** Direct non-whitespace text, which has no topic. */
	readonly hasLooseText: boolean;
}

/** One direct `script[data-compare-topics]`: inline JSON is the only supported source. */
export interface TopicSourceInput {
	readonly text: string;
	/** The authored `type` attribute, or `undefined` when missing. */
	readonly type: string | undefined;
	readonly hasSrc: boolean;
}

/** The only accepted `type` of a topic metadata script. */
export const compareTopicsSourceType = 'application/json';

export interface TopicComparisonInput {
	readonly topicSources: readonly TopicSourceInput[];
	readonly choose: boolean;
	readonly slider: boolean;
	readonly selected: boolean;
	readonly alternatives: readonly TopicAlternativeInput[];
	/** Tag names of direct owner children that are neither alternatives nor the topic script. */
	readonly otherOwnerChildren: readonly string[];
	/** Direct non-whitespace owner text, which belongs to no alternative. */
	readonly hasLooseText: boolean;
}

export interface TopicAlternative {
	readonly label: string;
	readonly tag: string;
	/** For each topic in order, the index of its body among the alternative's direct children. */
	readonly cells: readonly number[];
}

export type TopicComparison =
	| {
			readonly kind: 'valid';
			readonly topics: readonly CompareTopic[];
			readonly alternatives: readonly TopicAlternative[];
	  }
	| { readonly kind: 'invalid'; readonly problems: readonly TopicProblem[] };

/** A, B, … Z, AA, AB: the deterministic badge of an alternative without an authored tag. */
export function defaultCompareTag(index: number): string {
	let remaining = index + 1;
	let tag = '';
	while (remaining > 0) {
		const letter = (remaining - 1) % 26;
		tag = String.fromCodePoint(65 + letter) + tag;
		remaining = Math.floor((remaining - 1) / 26);
	}
	return tag;
}

function formatPath(path: readonly PropertyKey[]): string {
	return path.reduce<string>(
		(text, part): string =>
			typeof part === 'number' ? `${text}[${part}]` : `${text}.${String(part)}`,
		'topics',
	);
}

/** Parses the authored topic list; every problem names its JSON path. */
export function parseCompareTopics(
	sourceText: string,
):
	| { readonly kind: 'valid'; readonly topics: readonly CompareTopic[] }
	| { readonly kind: 'invalid'; readonly messages: readonly string[] } {
	let value: unknown;
	try {
		value = JSON.parse(sourceText);
	} catch (error) {
		return {
			kind: 'invalid',
			messages: [
				`Topic list is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
			],
		};
	}
	const result = compareTopicsSchema.safeParse(value);
	if (result.success) return { kind: 'valid', topics: result.data };
	return {
		kind: 'invalid',
		messages: result.error.issues.map(
			(issue): string => `${formatPath(issue.path)}: ${issue.message}`,
		),
	};
}

/**
 * Checks a whole topic comparison and resolves every alternative's cells. Nothing is aligned
 * unless every alternative supplies exactly one body for every declared topic.
 */
export function normalizeTopicComparison(input: TopicComparisonInput): TopicComparison {
	const problems: TopicProblem[] = [];
	const owner = { kind: 'owner' } as const;
	if (input.choose)
		problems.push({
			location: owner,
			message:
				'view="topics" shows every alternative; remove choose, or use the columns view to choose a pair.',
		});
	if (input.selected)
		problems.push({
			location: owner,
			message: 'view="topics" shows every alternative in authored order; remove selected.',
		});
	if (input.slider)
		problems.push({
			location: owner,
			message: 'slider overlays two pictures; it cannot combine with view="topics".',
		});
	for (const tagName of input.otherOwnerChildren)
		problems.push({
			location: owner,
			message: `Only the topic script and <section> alternatives belong directly in a topic comparison, not ${describeMisplacedChild(tagName)}.`,
		});
	if (input.hasLooseText)
		problems.push({
			location: owner,
			message:
				'Text directly inside a topic comparison belongs to no alternative; put it inside a <section data-compare-row="…"> topic body.',
		});
	if (input.alternatives.length < 2)
		problems.push({ location: owner, message: 'A comparison needs at least two alternatives.' });

	let topics: readonly CompareTopic[] = [];
	const [source, ...extraSources] = input.topicSources;
	if (source === undefined)
		problems.push({
			location: owner,
			message:
				'view="topics" needs one direct <script type="application/json" data-compare-topics> listing the topics.',
		});
	else {
		const location = { kind: 'topics' } as const;
		if (extraSources.length)
			problems.push({ location, message: 'Declare the topics in one script.' });
		if (source.hasSrc)
			problems.push({
				location,
				message: 'The topic list is inline JSON; remove src and write the list inside the script.',
			});
		if (source.type !== compareTopicsSourceType)
			problems.push({
				location,
				message: `The topic script needs type="${compareTopicsSourceType}"${source.type === undefined ? '' : `, not type="${source.type}"`}.`,
			});
		const parsed = parseCompareTopics(source.text);
		if (parsed.kind === 'valid') topics = parsed.topics;
		else for (const message of parsed.messages) problems.push({ location, message });
	}
	const topicIds = new Set(topics.map((topic): string => topic.id));

	// Badges display trimmed text, so " A " and "A" are the same visible identity.
	const tags = input.alternatives.map(
		(alternative, index): string => alternative.tag?.trim() ?? defaultCompareTag(index),
	);
	const explicitTags = new Map<string, number>();
	for (const [index, alternative] of input.alternatives.entries()) {
		const tag = tags[index] ?? '';
		if (alternative.tag === undefined) continue;
		const location = { kind: 'alternative', alternative: index } as const;
		if (!tag) {
			problems.push({ location, message: 'tag is empty; write a short badge or omit tag.' });
			continue;
		}
		const earlier = explicitTags.get(tag);
		if (earlier !== undefined)
			problems.push({
				location,
				message: `tag="${tag}" is already used by alternative ${earlier + 1}.`,
			});
		else explicitTags.set(tag, index);
	}
	for (const [index, alternative] of input.alternatives.entries()) {
		if (alternative.tag !== undefined) continue;
		const holder = explicitTags.get(tags[index] ?? '');
		if (holder !== undefined)
			problems.push({
				location: { kind: 'alternative', alternative: index },
				message: `The default tag "${tags[index] ?? ''}" collides with alternative ${holder + 1}'s tag; give this alternative its own tag.`,
			});
	}

	const alternatives = input.alternatives.map((alternative, index): TopicAlternative => {
		const location = { kind: 'alternative', alternative: index } as const;
		if (!alternative.label?.trim())
			problems.push({ location, message: 'Each alternative needs label="…" for its column.' });
		if (alternative.hasLooseText)
			problems.push({
				location,
				message: 'Put text inside a <section data-compare-row="…"> topic body.',
			});
		const rowIndexes = new Map<string, number>();
		for (const [childIndex, child] of alternative.children.entries()) {
			const childLocation = {
				kind: 'alternative-child',
				alternative: index,
				child: childIndex,
			} as const;
			if (child.kind === 'other') {
				problems.push({
					location: childLocation,
					message: `Each direct child is a <section data-compare-row="…"> topic body, not ${describeMisplacedChild(child.tagName)}.`,
				});
				continue;
			}
			if (rowIndexes.has(child.key))
				problems.push({
					location: childLocation,
					message: `data-compare-row="${child.key}" appears twice in this alternative.`,
				});
			else rowIndexes.set(child.key, childIndex);
			if (topics.length && !topicIds.has(child.key))
				problems.push({
					location: childLocation,
					message: `data-compare-row="${child.key}" is not a declared topic (${[...topicIds].join(', ')}).`,
				});
		}
		// Cells hold only bodies that exist; any missing topic makes the whole comparison invalid below.
		const cells: number[] = [];
		const missing: CompareTopic[] = [];
		for (const topic of topics) {
			const childIndex = rowIndexes.get(topic.id);
			if (childIndex === undefined) missing.push(topic);
			else cells.push(childIndex);
		}
		if (missing.length)
			problems.push({
				location,
				message: `Missing topic body for ${missing.map((topic): string => `"${topic.id}"`).join(', ')}; add <section data-compare-row="…"> for each declared topic.`,
			});
		return {
			label: alternative.label?.trim() ?? '',
			tag: tags[index] ?? defaultCompareTag(index),
			cells,
		};
	});
	if (problems.length) return { kind: 'invalid', problems };
	return { kind: 'valid', topics, alternatives };
}
