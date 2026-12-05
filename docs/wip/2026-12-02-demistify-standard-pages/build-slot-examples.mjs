import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { sharedNavigationSchema } from '../../../packages/demistify/src/core/shared-navigation.ts';
import { compileOverviewPage } from '../../../packages/demistify/src/node/reader-layouts/overview-page.ts';

const writeJson = (directory, name, data) =>
	writeFile(join(directory, name), `${JSON.stringify(data, null, 2)}\n`);

export async function buildSlotExamples(directory, records, library) {
	const projects = Object.fromEntries(
		records.projects.map((project) => [
			project.id,
			{
				path: 'design.ts',
				firstPage: project.href,
				title: project.title,
				number: project.level,
				achieves: project.summary,
				state: 'in-progress',
				reason: 'Illustrative design fixture',
			},
		]),
	);
	const core = records.projects.flatMap((project) => project.deliveries);
	const deliverables = Object.fromEntries(core.map(({ record }) => [record.id, record]));
	const recovery = records.projects[0];
	const registryPath = join(directory, 'navigation.json');
	const registry = sharedNavigationSchema.parse(JSON.parse(await readFile(registryPath, 'utf8')));
	const slottedRegistry = sharedNavigationSchema.parse({
		...registry,
		pages: [
			...registry.pages,
			{
				id: 'slotted-initiative',
				title: 'Initiative with HTML slots',
				href: 'initiative-with-slots.html',
				icon: 'rocket',
				parent: registry.pages[0].id,
			},
			{
				id: 'slotted-project',
				title: 'Project with HTML slots',
				href: 'project-with-slots.html',
				icon: 'package',
				parent: 'slotted-initiative',
			},
		],
	});

	const decisions = records.decisions.map(({ record }) => ({
		...record,
		title: record.kind === 'choice' ? record.question : record.statement,
		destination: { page: 'decisions.html', fragment: record.id },
	}));
	const pending = decisions.flatMap(({ id, title, authority }) =>
		authority.state === 'owner-open' || authority.state === 'agent-decided'
			? [
					{
						title,
						href: `decisions.html#${id}`,
						status: authority.state === 'owner-open' ? 'Open' : 'Needs review',
					},
				]
			: [],
	);
	const workLogs = [
		{ title: records.workLog.title, href: records.workLog.path, date: records.workLog.date },
	];
	await Promise.all([
		writeJson(directory, 'navigation.json', slottedRegistry),
		writeJson(directory, 'initiative.generated.json', {
			version: 3,
			projects,
			order: Object.keys(projects),
			work: { readyNow: [], needsPlan: [], blocksMost: [], builtNotAccepted: [] },
			records: decisions,
			deliverables,
		}),
		writeJson(directory, 'project-overview.generated.json', {
			version: 1,
			deliverables: recovery.deliveries.map(({ record }) => ({
				kind: record.kind,
				id: record.id,
				title: record.title,
				state: record.state,
				destination: record.links.plan,
			})),
			documents: [
				{ title: 'Requirements', href: 'requirements.html' },
				{ title: 'Specification', href: 'specification.html' },
				{ title: 'Program Design', href: 'program-design.html' },
				{ title: 'Verification Design', href: 'verification-design.html' },
			],
			decisions: pending,
			workLogs,
		}),
		writeJson(directory, 'deliverables.generated.json', {
			version: 2,
			deliverables: Object.fromEntries(
				recovery.deliveries.map(({ record }) => [record.id, record]),
			),
		}),
		writeFile(
			join(directory, 'milestones.ts'),
			`export const milestones = ${JSON.stringify(
				records.milestones.map((milestone) => ({
					...milestone,
					core: core
						.filter((delivery) => delivery.milestone === milestone.id)
						.map(({ record }) => record.id),
				})),
			)};\n`,
		),
	]);

	await Promise.all(
		[
			{
				kind: 'initiative',
				title: 'Session handoff initiative',
				intro: 'This initiative tests how a reader resumes interrupted work.',
				context: 'The pilot covers restart and expiry before wider rollout.',
			},
			{
				kind: 'project',
				title: recovery.title,
				intro: 'This project preserves a completed result across a restart.',
				context: 'Reconnect is exercised both before and after the recorded retention window.',
			},
		].map(async ({ kind, title, intro, context }) => {
			const binding =
				kind === 'initiative'
					? 'src="./initiative.generated.json"'
					: 'src="./project-overview.generated.json" initiative-src="./initiative.generated.json"';
			const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><link rel="stylesheet" href="../overview-theme.css">
<script type="module" src="${library}runtime.js"></script></head>
<body><ex-nav for="content" src="navigation.json"></ex-nav><ex-document id="content">
<ex-${kind}-overview ${binding}>
	<p slot="intro">${intro}</p>
	<section slot="context" id="author-context"><h2>Rollout context</h2><p>${context}</p></section>
</ex-${kind}-overview>
<p><a href="../components.html#overview-slots">Back to the component guide</a></p>
</ex-document></body></html>`;
			const name = join(directory, `${kind}-with-slots`);
			await writeFile(`${name}.source.html.txt`, html);
			await writeFile(`${name}.html`, await compileOverviewPage(html, directory));
		}),
	);
}
