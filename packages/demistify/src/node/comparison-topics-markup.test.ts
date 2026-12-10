import { expect, test } from 'vitest';

import { compareTopicsJsonSchema, compareTopicsSchema } from '../core/comparison-topics.ts';
import { checkHtml, type Finding } from './check.ts';

async function findingsFor(content: string): Promise<Finding[]> {
	return checkHtml(
		`<!doctype html><html><head><link rel="stylesheet" href="/theme.css"><script type="module" src="/runtime.js"></script></head><body><ex-document>\n${content}</ex-document></body></html>`,
		{ diagrams: false },
	);
}

const topics = JSON.stringify([
	{ id: 'restart', label: 'After restart', icon: 'clock' },
	{ id: 'costs', label: 'Costs and who pays', icon: 'scales' },
]);

function comparison(alternatives: string, topicList = topics, attributes = ''): string {
	return `<ex-compare label="Credential storage" view="topics"${attributes}><script type="application/json" data-compare-topics>${topicList}</script>${alternatives}</ex-compare>`;
}

const hostSecret = `<section id="host-secret" label="Host secret" tag="A"><section data-compare-row="restart"><p>Existing credentials still verify.</p></section><section data-compare-row="costs"><ex-markdown><script type="text/markdown">The host stores **one secret**.\n\n\`\`\`mermaid\nflowchart LR\n  Host --> Secret\n\`\`\`</script></ex-markdown></section></section>`;

/** The checker's line for markup inside the fixture document, which begins on line 2. */
function lineOf(markup: string, needle: string): number {
	return markup.slice(0, markup.indexOf(needle)).split('\n').length + 1;
}

function rule(findings: readonly Finding[]): Finding[] {
	return findings.filter((finding): boolean => finding.rule === 'comparison');
}

test('a complete topic comparison with rich bodies and default tags passes', async (): Promise<void> => {
	const findings = await findingsFor(
		comparison(
			`${hostSecret}<section id="memory-only" label="Process memory"><section data-compare-row="costs"><p>Nothing persists.</p></section><section data-compare-row="restart"><p>Clients request new credentials.</p></section></section>`,
		),
	);
	expect(findings).toEqual([]);
});

test.each([
	['malformed JSON', comparison(hostSecret, '[{"id":'), 'not valid JSON'],
	[
		'an empty topic list',
		comparison(hostSecret + hostSecret.replaceAll('host-secret', 'other'), '[]'),
		'at least one topic',
	],
	[
		'an uncurated icon with its alias repair',
		comparison(hostSecret, '[{"id":"restart","label":"After","icon":"db"}]'),
		'topics[0].icon: "db" is not a curated icon; write "database".',
	],
	[
		'an unknown topic field',
		comparison(hostSecret, '[{"id":"restart","label":"After","note":"x"}]'),
		'topics[0]',
	],
	[
		'duplicate topic ids',
		comparison(
			hostSecret,
			'[{"id":"restart","label":"After"},{"id":"restart","label":"Again"},{"id":"costs","label":"Costs"}]',
		),
		'topics[1].id: Duplicate topic id "restart".',
	],
])('the checker rejects %s in the topic list', async (_name, markup, message): Promise<void> => {
	const problems = rule(await findingsFor(markup));
	expect(problems.map((problem): string => problem.message).join('\n')).toContain(message);
	expect(problems[0]?.severity).toBe('error');
});

test.each([
	['a missing type', '<script data-compare-topics>', 'needs type="application/json".'],
	[
		'a wrong type',
		'<script type="text/plain" data-compare-topics>',
		'needs type="application/json", not type="text/plain".',
	],
	[
		'an external src',
		'<script type="application/json" src="topics.json" data-compare-topics>',
		'remove src and write the list inside the script.',
	],
])(
	'the topic script must be inline JSON: %s is rejected',
	async (_name, opening, message): Promise<void> => {
		const markup = comparison(
			hostSecret +
				hostSecret.replace('id="host-secret"', 'id="copy"').replace('tag="A"', 'tag="B"'),
		).replace('<script type="application/json" data-compare-topics>', opening);
		const problems = rule(await findingsFor(markup));
		expect(problems).toHaveLength(1);
		expect(problems[0]?.message).toContain(message);
	},
);

test('tags that render as the same badge after trimming are duplicates', async (): Promise<void> => {
	const markup = comparison(
		`${hostSecret}${hostSecret.replace('id="host-secret"', 'id="second"').replace('tag="A"', 'tag=" A "')}`,
	);
	const findings = rule(await findingsFor(markup));
	expect(findings.map((finding): string => finding.message)).toEqual([
		'tag="A" is already used by alternative 1.',
	]);
	// The finding points at the second alternative's own line.
	expect(findings[0]?.line).toBe(lineOf(markup, 'id="second"'));
});

test('an empty explicit tag and a default tag colliding with an explicit one are reported', async (): Promise<void> => {
	const second = hostSecret.replace('id="host-secret"', 'id="second"').replace(' tag="A"', '');
	const findings = rule(
		await findingsFor(
			comparison(
				`${hostSecret.replace('tag="A"', 'tag="B"')}${second}${hostSecret.replace('id="host-secret"', 'id="third"').replace('tag="A"', 'tag="  "')}`,
			),
		),
	);
	expect(findings.map((finding): string => finding.message).toSorted()).toEqual([
		`The default tag "B" collides with alternative 1's tag; give this alternative its own tag.`,
		'tag is empty; write a short badge or omit tag.',
	]);
});

test('unknown, duplicate and missing rows are rejected at the row or alternative', async (): Promise<void> => {
	const markup = comparison(
		`${hostSecret}
<section id="broken" label="Broken"><section data-compare-row="restart"><p>One.</p></section><section data-compare-row="restart"><p>Two.</p></section><section data-compare-row="latency"><p>Unrelated.</p></section></section>`,
	);
	const findings = rule(await findingsFor(markup));
	expect(findings.map((finding): string => finding.message)).toEqual([
		'Missing topic body for "costs"; add <section data-compare-row="…"> for each declared topic.',
		'data-compare-row="restart" appears twice in this alternative.',
		'data-compare-row="latency" is not a declared topic (restart, costs).',
	]);
	expect(findings.every((finding): boolean => finding.line === lineOf(markup, 'id="broken"'))).toBe(
		true,
	);
});

test('stray content, a missing label, choose and a missing topic script are reported', async (): Promise<void> => {
	const findings = rule(
		await findingsFor(
			`<ex-compare view="topics" choose>${hostSecret}<section id="bare"><p>Loose paragraph.</p></section><div>Not an alternative.</div></ex-compare>`,
		),
	);
	const messages = findings.map((finding): string => finding.message);
	expect(messages).toContain(
		'view="topics" shows every alternative; remove choose, or use the columns view to choose a pair.',
	);
	expect(messages).toContain(
		'Only the topic script and <section> alternatives belong directly in a topic comparison, not <div>.',
	);
	expect(messages.some((message): boolean => message.includes('needs one direct <script'))).toBe(
		true,
	);
	expect(messages).toContain('Each alternative needs label="…" for its column.');
	expect(messages).toContain(
		'Each direct child is a <section data-compare-row="…"> topic body, not <p>.',
	);
});

test('owner text is rejected while whitespace and comments stay valid; an alternative icon warns', async (): Promise<void> => {
	const memoryOnly = `<section id="memory-only" label="Process memory" icon="code"><section data-compare-row="restart"><p>Clients request new credentials.</p></section><section data-compare-row="costs"><p>Nothing persists.</p></section></section>`;
	const spaced = comparison(`\n  <!-- authoring note -->\n  ${hostSecret}\n  ${memoryOnly}\n`);
	expect(
		rule(await findingsFor(spaced)).map((finding) => [finding.severity, finding.message]),
	).toEqual([
		[
			'warning',
			'icon is not shown in view="topics"; the header shows the tag badge and label only.',
		],
	]);
	const withOwnerText = rule(
		await findingsFor(comparison(`Stray owner note.${hostSecret}${memoryOnly}`)),
	);
	expect(withOwnerText.map((finding) => [finding.severity, finding.message])).toContainEqual([
		'error',
		'Text directly inside a topic comparison belongs to no alternative; put it inside a <section data-compare-row="…"> topic body.',
	]);
});

test('existing views keep their checks; topic metadata and tags outside topics are flagged', async (): Promise<void> => {
	const existing = await findingsFor(
		`<ex-compare label="Session" choose selected="a b"><section id="a" label="A"><section data-compare-row="x"><p>A.</p></section></section><section id="b" label="B"><p>B.</p></section></ex-compare>`,
	);
	expect(existing).toEqual([]);
	const misplaced = rule(
		await findingsFor(
			`<ex-compare view="tabs"><script type="application/json" data-compare-topics>[]</script><section label="A" tag="A"><p>A.</p></section><section label="B"><p>B.</p></section></ex-compare>`,
		),
	);
	expect(misplaced.map((finding) => [finding.severity, finding.message])).toEqual([
		['error', 'data-compare-topics is read only by view="topics".'],
		['warning', 'tag shows a badge only in view="topics"; remove it or use that view.'],
	]);
	const unknownView = await findingsFor(
		`<ex-compare view="topic"><section label="A"><p>A.</p></section><section label="B"><p>B.</p></section></ex-compare>`,
	);
	expect(unknownView.map((finding): string => finding.message)).toContain(
		'view="topic" is not a known view; write view="topics".',
	);
});

test('the published JSON Schema is generated from the runtime schema', (): void => {
	const schema = compareTopicsJsonSchema();
	expect(schema).toMatchObject({
		type: 'array',
		minItems: 1,
		items: { additionalProperties: false, properties: { id: { pattern: '^\\S+$' } } },
	});
	// The same validator rejects what the published schema forbids.
	expect(compareTopicsSchema.safeParse([{ id: 'a b', label: 'A' }]).success).toBe(false);
	expect(compareTopicsSchema.safeParse([{ id: 'a', label: 'A', icon: 'clock' }]).success).toBe(
		true,
	);
});
