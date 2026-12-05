import { readFileSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, parse, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { escapeHtml } from '../../../packages/demistify/src/core/html-text.ts';
import { sharedNavigationSchema } from '../../../packages/demistify/src/core/shared-navigation.ts';
import {
	deliveryTitle,
	recordRegistrationScript,
	renderDecisionsPage,
	renderInitiativeOverview,
	renderOverviewPendingDecisions,
	renderOverviewWorkLogs,
	renderOverviewDelivery,
	renderProjectOverview,
	renderProjectOverviewLinks,
	renderReaderPage,
	renderWorkLog,
} from '../../../packages/demistify/src/node/reader-layouts/index.ts';
import { buildSlotExamples } from './build-slot-examples.mjs';
import { loadExampleRecords } from './example-records.mjs';

const source = dirname(fileURLToPath(import.meta.url));
const destination = resolve(process.argv[2] ?? 'tmp/standard-pages-review/site');
const library = 'https://demistify.getagentstudio.dev/v1/';
const themeSource = resolve(source, '../../../packages/demistify/dist/theme.css');
const previewTheme = (await readFile(themeSource, 'utf8')).replaceAll("url('./", `url('${library}`);

const prose = z.string().trim().min(1);
const pathField = z.string().regex(/^[a-z][a-z0-9-]*\.html$/);
const identifier = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/);
const pageFields = { path: pathField };
const documentLayouts = {
	requirements: {
		title: 'Requirements',
		icon: 'users',
		fields: { need: 'Reader need', outcome: 'Observable outcome', scope: 'Scope' },
	},
	specification: {
		title: 'Specification',
		icon: 'book-open',
		fields: { rule: 'Governing rule', example: 'Example', failure: 'Rejected case' },
	},
	'program-design': {
		title: 'Program Design',
		icon: 'stack',
		fields: {
			ownership: 'Ownership',
			interaction: 'Interaction',
			interfaces: 'Interfaces',
			failure: 'Failure path',
		},
	},
	'verification-design': { title: 'Verification Design', icon: 'test-tube', fields: {} },
};

const declarations = z.discriminatedUnion('kind', [
	z.strictObject({ kind: z.literal('initiative'), ...pageFields }),
	z.strictObject({ kind: z.literal('project'), project: identifier, ...pageFields }),
	z.strictObject({ kind: z.literal('delivery'), project: identifier, ...pageFields }),
	z.strictObject({ kind: z.literal('decisions'), ...pageFields }),
	z.strictObject({ kind: z.literal('work-log'), ...pageFields }),
	z.strictObject({ kind: z.literal('evidence'), ...pageFields }),
	z.strictObject({
		kind: z.literal('design'),
		project: identifier,
		document: z.enum(Object.keys(documentLayouts)),
		...pageFields,
	}),
]);
const designInput = z.strictObject({
	requirements: z
		.strictObject({ purpose: prose, need: prose, outcome: prose, scope: prose })
		.optional(),
	specification: z
		.strictObject({ purpose: prose, rule: prose, example: prose, failure: prose })
		.optional(),
	'program-design': z
		.strictObject({
			purpose: prose,
			ownership: prose,
			interaction: prose,
			interfaces: prose,
			failure: prose,
		})
		.optional(),
	'verification-design': z
		.strictObject({
			purpose: prose,
			cases: z
				.array(
					z.strictObject({
						title: prose,
						setup: prose,
						action: prose,
						expected: prose,
						negative: prose,
					}),
				)
				.min(1),
		})
		.optional(),
});
const authorInput = z.strictObject({
	pages: z.array(declarations),
	intro: prose,
	projectIntros: z.record(identifier, prose),
	decisionExplanations: z.record(
		identifier,
		z.strictObject({
			context: prose,
			options: z.record(identifier, prose).optional(),
			diagram: prose
				.refine((value) => !/<\/script/i.test(value), 'A diagram cannot close its script element.')
				.optional(),
			tradeoff: prose.optional(),
			wait: prose.optional(),
			entry: identifier.optional(),
		}),
	),
	workLog: z.strictObject({
		changes: z.array(z.strictObject({ title: prose, summary: prose, entry: identifier })),
	}),
	documents: z.record(identifier, designInput),
});
const inputSource =
	process.argv[3] === '-'
		? readFileSync(0, 'utf8')
		: await readFile(resolve(process.argv[3] ?? join(source, 'example-pages.json')), 'utf8');
const input = authorInput.parse(JSON.parse(inputSource));
const declarationsByPath = new Map(input.pages.map((page) => [page.path, page]));

function registerExpectedPages(records) {
	if (declarationsByPath.size !== input.pages.length)
		throw new Error('Each page path must be unique.');
	for (const [path, kind] of Object.entries({
		'index.html': 'initiative',
		'decisions.html': 'decisions',
		'work-log.html': 'work-log',
		'full-account.html': 'evidence',
	})) {
		if (
			declarationsByPath.get(path)?.kind !== kind ||
			input.pages.filter((page) => page.kind === kind).length !== 1
		) {
			throw new Error(`Expected one ${kind} page at ${path}.`);
		}
	}
	const projects = new Set(records.projects.map(({ id }) => id));
	const designRoutes = new Set();
	for (const page of input.pages) {
		if (page.project && !projects.has(page.project))
			throw new Error(`Unknown project: ${page.project} on ${page.path}.`);
		if (page.kind !== 'design') continue;
		const key = `${page.project}/${page.document}`;
		if (designRoutes.has(key)) throw new Error(`Duplicate design destination: ${key}.`);
		if (!input.documents[page.project]?.[page.document])
			throw new Error(`Missing guided content for ${key}.`);
		designRoutes.add(key);
	}
	for (const project of records.projects) {
		const overview = declarationsByPath.get(project.href);
		if (overview?.kind !== 'project' || overview.project !== project.id) {
			throw new Error(
				`Project ${project.id} must register its overview destination ${project.href}.`,
			);
		}
		for (const delivery of project.deliveries) {
			const path = delivery.record.links.plan.page;
			const entry = declarationsByPath.get(path);
			if (entry?.kind !== 'delivery' || entry.project !== project.id) {
				throw new Error(`Deliverable ${delivery.record.id} must register its destination ${path}.`);
			}
		}
	}
	for (const project of Object.keys(input.projectIntros)) {
		if (!projects.has(project))
			throw new Error(`Project introduction uses an unregistered ID: ${project}.`);
	}
}

function pageLink(title, href) {
	return { title, href };
}

function link(label, href) {
	return `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

function makeDecisionLayout(records) {
	const registered = new Map(records.entries.map((entry) => [entry.id, entry]));
	const knownDecisions = new Set(records.decisions.map(({ record }) => record.id));
	for (const id of Object.keys(input.decisionExplanations)) {
		if (!knownDecisions.has(id)) throw new Error(`Explanation references unknown decision ${id}.`);
	}
	const items = records.decisions.map(({ record }) => {
		const authored = input.decisionExplanations[record.id];
		if (!authored) throw new Error(`Missing explanation for ${record.id}.`);
		const diagram = authored.diagram
			? `<ex-mermaid label="Context for ${record.id}"><script type="text/plain">\n${authored.diagram}\n</script></ex-mermaid>`
			: '';
		const entry = authored.entry && registered.get(authored.entry);
		if (authored.entry && !entry)
			throw new Error(`${record.id} references an entry outside the cutoff: ${authored.entry}.`);
		const rationale = authored.tradeoff
			? `<p><strong>Tradeoff.</strong> ${escapeHtml(authored.tradeoff)}</p>`
			: '';
		const explanation = `<p>${escapeHtml(authored.context)}</p>${diagram}${rationale}${entry ? `<p>${link(entry.title, `full-account.html#${entry.id}`)}</p>` : ''}`;
		if (record.kind === 'ruling') {
			if (!authored.tradeoff)
				throw new Error(`${record.id} needs a tradeoff for the agent ruling.`);
			return { record, explanation };
		}
		const ids = record.options.map(({ id }) => id);
		const optionSummaries = authored.options ?? {};
		const unknown = Object.keys(optionSummaries).find((id) => !ids.includes(id));
		if (unknown) throw new Error(`${record.id} has no option ${unknown}.`);
		const options = Object.fromEntries(
			ids.map((id) => {
				const summary = optionSummaries[id];
				if (!summary) throw new Error(`${record.id} needs explanation for option ${id}.`);
				return [id, { summary }];
			}),
		);
		return { record, explanation, options };
	});
	return renderDecisionsPage(items);
}

function pendingDecisions(decisions) {
	return decisions.flatMap(({ project, record }) => {
		const state = record.authority.state;
		if (state !== 'owner-open' && state !== 'agent-decided') return [];
		const title = `${record.id} · ${record.kind === 'choice' ? record.question : record.statement}`;
		return [
			{
				id: record.id,
				project,
				...pageLink(title, `decisions.html#${record.id}`),
				status: state === 'owner-open' ? 'Open' : 'Needs review',
			},
		];
	});
}

function designPages(project) {
	const registered = new Map(
		input.pages
			.filter((page) => page.kind === 'design' && page.project === project.id)
			.map((page) => [page.document, page]),
	);
	const links = [];
	const missing = [];
	for (const [key, { title }] of Object.entries(documentLayouts)) {
		const entry = registered.get(key);
		if (entry) links.push({ ...pageLink(title, entry.path), icon: documentLayouts[key].icon });
		else missing.push(title);
	}
	return `${links.length ? renderProjectOverviewLinks(links, 'Design documents') : '<p>No design pages are registered for this project.</p>'}
${missing.length ? `<p>Unregistered destinations include ${missing.join(', ')}.</p>` : ''}`;
}

function renderDesign(page, project) {
	const layout = documentLayouts[page.document];
	const fields = input.documents[page.project][page.document];
	const parts = Object.entries(layout.fields).map(
		([key, label]) => `<h2 id="${key}">${label}</h2><p>${escapeHtml(fields[key])}</p>`,
	);
	if (fields.cases)
		parts.push(
			'<h2 id="cases">Verification cases</h2>',
			...fields.cases.map(
				({ title, setup, action, expected, negative }) =>
					`<h3>${escapeHtml(title)}</h3><dl><dt>Setup</dt><dd>${escapeHtml(setup)}</dd><dt>Action</dt><dd>${escapeHtml(action)}</dd><dt>Expected observation</dt><dd>${escapeHtml(expected)}</dd><dt>Failing condition</dt><dd>${escapeHtml(negative)}</dd></dl>`,
			),
		);
	return `<p>${escapeHtml(fields.purpose)}</p><p>${link('Project overview', project.href)}</p>${parts.join('\n')}`;
}

function pageIdentity(page, records, byProject) {
	const project = page.project && byProject.get(page.project);
	switch (page.kind) {
		case 'initiative':
			return { id: 'initiative', title: records.initiative.title, icon: 'rocket' };
		case 'project':
			return {
				id: project.id,
				title: `${project.title} project`,
				icon: 'package',
				parent: 'initiative',
				kind: 'overview',
			};
		case 'delivery':
			return {
				id: parse(page.path).name,
				title: `${project.title} deliverables`,
				icon: 'folder',
				parent: project.id,
			};
		case 'decisions':
			return {
				id: 'decisions',
				title: 'Recovery decisions',
				icon: 'git-branch',
				parent: 'initiative',
				kind: 'decisions',
			};
		case 'work-log':
			return {
				id: 'work-log',
				title: records.workLog.title,
				icon: 'clock',
				parent: 'initiative',
				kind: 'work-log',
			};
		case 'evidence':
			return {
				id: 'account',
				title: 'Session recovery full account',
				icon: 'file',
				parent: 'work-log',
			};
		case 'design':
			return {
				id: `${project.id}/${page.document}`,
				title: documentLayouts[page.document].title,
				icon: documentLayouts[page.document].icon,
				parent: project.id,
				kind: page.document,
			};
		default:
			throw new Error(`Unhandled page type ${page.kind}.`);
	}
}

function renderDeliveryPage(page, project, deliveries, acceptance) {
	const details = project.deliveries
		.filter(({ record }) => record.links.plan.page === page.path)
		.map((delivery) => {
			const { record } = delivery;
			const prerequisites = deliveries.filter((other) =>
				record.blockedBy.includes(other.record.id),
			);
			const accepted =
				acceptance?.deliverableId === record.id
					? `<p>${link('Read the separate acceptance record', `full-account.html#${acceptance.entry}`)}</p>`
					: '';
			return `<h2 id="${escapeHtml(record.links.plan.fragment)}">${escapeHtml(deliveryTitle(delivery))}</h2>
${renderOverviewDelivery({ delivery, prerequisites, showPlanLink: false })}${accepted}`;
		});
	return `<p>${link('Project overview', project.href)}</p>${details.join('\n') || '<p>No deliverables are registered for this page.</p>'}`;
}

function renderAccount(records) {
	return `<p>Entries through ${records.workLog.cutoff}. ${link('Read the Work Log', records.workLog.path)}.</p>
${records.entries
	.map(
		(entry) => `<h2 id="${entry.id}">${escapeHtml(entry.title)}</h2>
<p>${escapeHtml(entry.observation)}</p><p>${escapeHtml(entry.limit)}</p>
${entry.decision ? `<p>${link('Open the decision', `decisions.html#${entry.decision}`)}</p>` : ''}
${entry.evidence ? `<p>${link('See the observation', `#${entry.evidence}`)}</p>` : ''}`,
	)
	.join('\n')}`;
}

function makeWorkLog(records, pending) {
	const entryIds = new Set(records.entries.map(({ id }) => id));
	function evidence(entry, title) {
		if (!entryIds.has(entry)) throw new Error(`Work log entry is outside the cutoff: ${entry}.`);
		return pageLink(title, `full-account.html#${entry}`);
	}
	const owner = pending.filter(({ status }) => status === 'Open');
	const workLog = renderWorkLog({
		decisions: owner.map((item) => {
			const summary = input.decisionExplanations[item.id].wait;
			if (!summary) throw new Error(`Missing waiting consequence for ${item.id}.`);
			return { title: item.title, summary, links: [item] };
		}),
		delivery: records.workLog.updates.map(({ title, summary, target, entry }) => ({
			title,
			summary,
			links: [pageLink('Open delivery details', target), evidence(entry, 'Read the source entry')],
		})),
		changes: input.workLog.changes.map(({ title, summary, entry }) => ({
			title,
			summary,
			links: [evidence(entry, 'Read the source entry')],
		})),
		verificationHeading: records.workLog.verificationHeading,
		verification: records.checks.map(({ label, status, observation, entry }) => ({
			claim: label,
			observation,
			result: status,
			evidence: evidence(entry, 'Read the observation'),
		})),
	});
	return `<p>Illustrative work through ${records.workLog.cutoff}. ${link('Open the Full Account', 'full-account.html')}.</p>
${owner.length ? '' : '<p>No owner decision needs an answer for this snapshot.</p>'}${workLog}`;
}

function emptyProjectSections(pending) {
	return `<p><strong>Deliverable progress.</strong> No deliverables are registered for this project.</p>
<h2 id="delivery-graph">Milestones and deliverables</h2><p>The diagram will show dependencies once deliverables are registered.</p>
<h2 id="deliverables">Deliverables Directory</h2><p>The directory will list deliverables once they are registered.</p>
${renderOverviewPendingDecisions(pending)}`;
}

function buildSnapshot(records, after, alternative) {
	const byProject = new Map(records.projects.map((project) => [project.id, project]));
	const deliveries = records.projects.flatMap((project) => project.deliveries);
	const pending = pendingDecisions(records.decisions);
	const decisionLayout = makeDecisionLayout(records);
	const workLogLink = {
		...pageLink(records.workLog.title, records.workLog.path),
		date: records.workLog.date,
	};
	const pages = input.pages.map((page) => ({
		...pageIdentity(page, records, byProject),
		href: page.path,
	}));
	const navigation = sharedNavigationSchema.parse({
		version: 1,
		pages,
		map: records.projects.map((project) => ({
			kind: 'project',
			title: project.title,
			icon: 'package',
			target: { page: project.id },
			children: project.deliveries.map((delivery) => ({
				kind: 'deliverable',
				title: deliveryTitle(delivery),
				icon: 'package',
				target: {
					page: parse(delivery.record.links.plan.page).name,
					fragment: delivery.record.links.plan.fragment,
				},
			})),
		})),
	});
	const content = {
		initiative: () => `<p>${escapeHtml(input.intro)}</p>
${renderProjectOverviewLinks(
	[
		{ ...pageLink(after ? 'Before changes' : 'After changes', alternative), icon: 'path' },
		{ ...pageLink('Design overview', '../index.html'), icon: 'book-open' },
	],
	'Review navigation',
)}
${renderInitiativeOverview({ milestones: records.milestones, projects: records.projects, decisions: pending, workLogs: [workLogLink] })}`,
		project: (page) => {
			const project = byProject.get(page.project);
			const decisions = pending.filter(
				({ project: decisionProject }) => decisionProject === project.id,
			);
			const overview = project.deliveries.length
				? renderProjectOverview({ project, milestones: records.milestones, deliveries, decisions })
				: emptyProjectSections(decisions);
			return `<p>${escapeHtml(input.projectIntros[project.id] ?? project.summary)}</p>
${renderProjectOverviewLinks([pageLink('Initiative overview', 'index.html'), pageLink('Decisions', 'decisions.html'), workLogLink])}
${overview}
<h2 id="design-pages">Design pages</h2>${designPages(project)}
${renderOverviewWorkLogs([workLogLink])}`;
		},
		delivery: (page) =>
			renderDeliveryPage(page, byProject.get(page.project), deliveries, records.acceptance),
		decisions: () =>
			`<p>Recorded owner choices, agent rulings and settled decisions for ${escapeHtml(records.initiative.title)}.</p>${decisionLayout.markup}`,
		'work-log': () => makeWorkLog(records, pending),
		evidence: () => renderAccount(records),
		design: (page) => renderDesign(page, byProject.get(page.project)),
	};
	const files = input.pages.map((page, index) => [
		page.path,
		renderReaderPage({
			title: pages[index].title,
			content: content[page.kind](page),
			library,
			navigation: 'navigation.json',
			...(page.kind === 'decisions' && { records: 'records.generated.js' }),
		}).replace(`${library}theme.css`, '../overview-theme.css'),
	]);
	return [
		...files,
		['navigation.json', JSON.stringify(navigation, null, 2) + '\n'],
		[
			'records.generated.js',
			recordRegistrationScript({ version: 1, pages: { 'decisions.html': decisionLayout.records } }),
		],
	];
}

const beforeRecords = loadExampleRecords(false);
const afterRecords = loadExampleRecords(true);
registerExpectedPages(beforeRecords);
const before = buildSnapshot(beforeRecords, false, '../after/index.html');
const after = buildSnapshot(afterRecords, true, '../before/index.html');

const reviewFiles = [
	'index.html',
	'requirements.html',
	'initiative.html',
	'project.html',
	'decisions.html',
	'work-log.html',
	'companions.html',
	'examples.html',
	'components.html',
	'component-maps.css',
	'navigation.json',
	'example-pages.json',
];
await Promise.all(
	['before', 'after'].map((snapshot) => mkdir(join(destination, snapshot), { recursive: true })),
);
await Promise.all([
	...reviewFiles.map((name) => cp(join(source, name), join(destination, name))),
	...before.map(([name, text]) => writeFile(join(destination, 'before', name), text)),
	...after.map(([name, text]) => writeFile(join(destination, 'after', name), text)),
	writeFile(join(destination, 'overview-theme.css'), previewTheme),
]);
await Promise.all([
	buildSlotExamples(join(destination, 'before'), beforeRecords, library),
	buildSlotExamples(join(destination, 'after'), afterRecords, library),
]);
process.stdout.write(
	`Built ${input.pages.length} example routes per snapshot at ${destination}.\n`,
);
