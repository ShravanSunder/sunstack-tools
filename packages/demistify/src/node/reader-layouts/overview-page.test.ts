import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, test } from 'vitest';

import { compileOverviewPage, writeOverviewPage } from './overview-page.ts';

const directories: string[] = [];
async function fixtureDirectory(): Promise<string> {
	const directory = await mkdtemp(join(tmpdir(), 'demistify-overview-'));
	directories.push(directory);
	return directory;
}

afterEach(async (): Promise<void> => {
	await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

function page(body: string): string {
	return `<!doctype html><html><head><title>Delivery review</title>
<link rel="stylesheet" href="./theme.css"><script type="module" src="./runtime.js"></script></head>
<body><ex-document>${body}</ex-document></body></html>`;
}

test('compiled Initiative renders authored HTML in fixed positions and preserves other page content', async (): Promise<void> => {
	const directory = await fixtureDirectory();
	await writeFile(
		join(directory, 'initiative.generated.json'),
		JSON.stringify({
			version: 3,
			projects: {},
			order: [],
			work: { readyNow: [], needsPlan: [], blocksMost: [], builtNotAccepted: [] },
			records: [
				{
					id: 'initiative/D1',
					kind: 'choice',
					title: 'Check retention',
					authority: { state: 'agent-decided' },
					destination: { page: 'decision.html', fragment: 'initiative/D1' },
				},
				{
					id: 'initiative/D2',
					kind: 'choice',
					title: 'Already reviewed',
					authority: {
						state: 'agent-decided',
						ownerReview: { reviewedOn: '2026-12-01', href: 'review.html' },
					},
					destination: { page: 'decision.html', fragment: 'initiative/D2' },
				},
				{
					id: 'initiative/D3',
					kind: 'choice',
					title: 'Unplaced question',
					authority: { state: 'owner-open' },
				},
			],
			deliverables: {},
		}),
	);
	const source = join(directory, 'review.source.html');
	const target = join(directory, 'index.html');
	const html = page(`<ex-initiative-overview src="./initiative.generated.json">
		<p slot="intro">An authored <em>introduction</em>.</p>
		<section slot="context"><h2>Rollout context</h2><p>Keep the pilot small.</p></section>
	</ex-initiative-overview><footer>Unchanged footer</footer>`);
	await writeFile(source, html);

	await writeOverviewPage(source, target);

	const rendered = await readFile(target, 'utf8');
	expect(rendered).toMatch(
		/<h1>Delivery review<\/h1>[\s\S]*An authored <em>introduction<\/em>[\s\S]*Core deliveries[\s\S]*Projects by initiative level[\s\S]*Rollout context[\s\S]*Pending decisions[\s\S]*Unchanged footer/u,
	);
	expect(rendered).toContain('decision.html#initiative%2FD1');
	expect(rendered).toContain('Needs review');
	expect(rendered).not.toContain('Already reviewed');
	expect(rendered).not.toContain('Unplaced question');
	expect(rendered).not.toContain('slot=');
	expect(rendered).not.toContain('id="milestones"');
	expect(await readFile(source, 'utf8')).toBe(html);
});

test('compiled Project places context above scoped decisions, design pages, and work logs', async (): Promise<void> => {
	const directory = await fixtureDirectory();
	await writeFile(
		join(directory, 'deliverables.generated.json'),
		'{"version":2,"deliverables":{}}',
	);
	await writeFile(
		join(directory, 'project-overview.generated.json'),
		JSON.stringify({
			version: 1,
			deliverables: [],
			documents: [{ title: 'Project requirements', href: 'requirements.html' }],
			decisions: [{ status: 'Open', title: 'Choose the pilot', href: 'decision.html#D1' }],
			workLogs: [{ title: 'Pilot check', date: '2026-12-05', href: 'work-log.html' }],
		}),
	);
	const output = await compileOverviewPage(
		page(`<ex-project-overview src="./project-overview.generated.json">
		<div slot="context"><p>Preserve the recorded scope.</p></div>
	</ex-project-overview>`),
		directory,
	);

	expect(output).toMatch(
		/No deliverables registered[\s\S]*Preserve the recorded scope[\s\S]*Pending decisions[\s\S]*decision.html#D1[\s\S]*Project requirements[\s\S]*2026-12-05/u,
	);
});

test('compiled milestone labels are literal HTML text and non-numbered milestones keep their drawers', async (): Promise<void> => {
	const directory = await fixtureDirectory();
	await writeFile(
		join(directory, 'initiative.generated.json'),
		JSON.stringify({
			version: 3,
			projects: {},
			order: [],
			work: { readyNow: [], needsPlan: [], blocksMost: [], builtNotAccepted: [] },
			records: [],
			deliverables: {},
		}),
	);
	await writeFile(
		join(directory, 'milestones.ts'),
		`export const milestones = [{id:'pilot-ready',title:'A & B < C > "D"',core:[]}];`,
	);
	const html = await compileOverviewPage(
		page('<ex-initiative-overview src="./initiative.generated.json"></ex-initiative-overview>'),
		directory,
	);
	expect(html).toContain('milestone_pilot_2d_ready{{"pilot-ready · A &amp; B &lt; C > ″D″"}}');
	expect(html).toContain('<ex-overview-details id="milestone_pilot_2d_ready"');
});

test('rejects a case-only source alias without writing the author file', async (): Promise<void> => {
	const directory = await fixtureDirectory();
	const source = join(directory, 'Overview.html');
	const html = page('<p>Keep this source.</p>');
	await writeFile(source, html);

	await expect(writeOverviewPage(source, join(directory, 'overview.html'))).rejects.toThrow(
		'separate output file',
	);
	expect(await readFile(source, 'utf8')).toBe(html);
});

test.each([
	['<p slot="context">First</p><p slot="context">Second</p>', 'Duplicate Overview slot: context.'],
	['<p slot="aside">Wrong</p>', 'Unknown Overview slot: aside.'],
])('rejects invalid Overview slots in %s', async (slots, error): Promise<void> => {
	const html = page(
		`<ex-project-overview src="./project-overview.generated.json">${slots}</ex-project-overview>`,
	);
	await expect(compileOverviewPage(html, '.')).rejects.toThrow(error);
});

test('compiles the three directories, a scoped milestone, and typed work-log entry slots from checked initiative data', async (): Promise<void> => {
	const directory = await fixtureDirectory();
	await writeFile(
		join(directory, 'initiative.generated.json'),
		JSON.stringify({
			version: 3,
			projects: {
				sessions: {
					path: 'sessions/design.ts',
					firstPage: 'sessions/index.html',
					title: 'Sessions',
					number: 1,
					state: 'planned',
					reason: 'Planned',
				},
			},
			order: ['sessions'],
			work: { readyNow: [], needsPlan: [], blocksMost: [], builtNotAccepted: [] },
			records: [
				{
					id: 'initiative/D1',
					kind: 'choice',
					title: 'Choose retention',
					responsibleLead: 'session-lead',
					authority: { state: 'owner-open' },
					raisedOn: '2026-12-05',
					appliesTo: { projects: ['sessions'], milestones: ['M2'] },
					destination: { page: 'decision.html', fragment: 'initiative/D1' },
				},
				{
					id: 'initiative/D2',
					kind: 'choice',
					title: 'Unplaced owner question',
					authority: { state: 'owner-open' },
					appliesTo: { projects: ['sessions'], milestones: ['M2'] },
				},
			],
			deliverables: {
				'sessions/DEL-01': {
					kind: 'core',
					id: 'sessions/DEL-01',
					title: 'Recover the session',
					blockedBy: ['sessions/DEL-02'],
					state: 'dependency-blocked',
					reasons: ['Await later work'],
					progress: { state: 'planned', reason: 'Planned' },
					implementation: { issues: [], evidence: [] },
					verification: { checks: [] },
					links: {
						plan: { page: 'sessions/index.html', fragment: 'DEL-01' },
						rules: [],
						designItems: [],
						governingItems: [],
						verificationChecks: [],
					},
				},
				'sessions/DEL-02': {
					kind: 'later',
					id: 'sessions/DEL-02',
					title: 'Deferred prerequisite requires a new plan',
					state: 'later',
				},
			},
			milestones: [{ id: 'M2', title: 'Recovery', core: ['sessions/DEL-01'], overview: 'm2.html' }],
			directories: {
				projects: 'projects.html',
				milestones: 'milestones.html',
				decisions: 'decisions.html',
				workLogs: 'logs.html',
			},
			overviewPage: 'index.html',
			workLogs: [
				{
					id: 'log-1',
					title: 'Recovery report',
					date: '2026-12-05',
					lead: 'm2-lead',
					scope: { kind: 'milestone', milestone: 'M2' },
					projects: ['sessions'],
					milestones: [],
					page: 'work-log.html',
					entries: [
						{
							id: 'entry-1',
							section: 'decide',
							responsibleLead: 'session-lead',
							projects: ['sessions'],
							milestones: ['M2'],
							references: [{ kind: 'decision', id: 'initiative/D1' }],
							evidence: [{ page: 'account.html', fragment: 'proof' }],
						},
					],
				},
			],
		}),
	);
	const compile = (tag: string, attributes = '', slots = ''): Promise<string> =>
		compileOverviewPage(
			page(`<${tag} src="./initiative.generated.json" ${attributes}>${slots}</${tag}>`),
			directory,
		);
	const projects = await compile('ex-projects-directory');
	expect(projects).toContain('<ex-directory-filters>');
	expect(projects).toContain('project-directory-table');
	expect(projects).toContain('href="sessions/index.html"');
	expect(projects).toContain('href="m2.html"');
	expect(projects).toContain('<ex-badge icon="flag">M2</ex-badge>');
	const milestones = await compile('ex-milestones-directory');
	expect(milestones).toContain('href="m2.html"');
	expect(milestones).toContain('Contributing projects');
	expect(milestones).toContain('<ex-directory-filters>');
	const decisions = await compile('ex-decisions-directory');
	expect(decisions).toContain('<ex-directory-filters>');
	expect(decisions).toContain('decision.html#initiative%2FD1');
	expect(decisions).toContain('Choose retention');
	expect(decisions).toContain('<ex-badge icon="user">Working Lead · session-lead</ex-badge>');
	expect(decisions).toContain('<ex-badge icon="user">Working Lead not recorded</ex-badge>');
	expect(decisions).toContain('class="ph ph-scales" aria-hidden="true"></i><span>Decision</span>');
	expect(decisions).toContain('Unplaced owner question');
	expect(decisions).toContain('No canonical decision page registered.');
	const workLogs = await compile('ex-work-log-directory');
	expect(workLogs).toContain('Recovery report');
	expect(workLogs).toContain('class="ph ph-clock" aria-hidden="true"></i><span>Date</span>');
	expect(workLogs).toContain('m2-lead');
	const milestone = await compile('ex-milestone-overview', 'milestone="M2"');
	expect(milestone).toContain('projects.html?milestone=M2');
	expect(milestone).toContain('decisions.html?milestone=M2');
	expect(milestone).toContain('Choose retention');
	expect(milestone).toContain('Recovery report');
	expect(milestone).toContain('<summary>Sessions · 1 deliverable</summary>');
	expect(milestone).toMatch(/id="delivery-diagram-[^"]+"[^>]*>\s*<template>\s*flowchart TD/u);
	expect(milestone).toMatch(
		/label="Full graph"[\s\S]*id="delivery-diagram"[^>]*>\s*<template>\s*flowchart LR/u,
	);
	expect(milestone).toContain('Deferred prerequisite&lt;br/>requires a new plan');
	expect(milestone).toContain('Deferred prerequisite requires a new plan');
	expect(milestone).toContain('Owning project overview');
	expect(milestone).toContain('max="1"');
	await expect(
		compileOverviewPage(
			page(
				'<ex-milestone-overview src="./initiative.generated.json" milestone="M2"></ex-milestone-overview>',
			),
			directory,
			join(directory, 'wrong.html'),
		),
	).rejects.toThrow('checked page destination is m2.html');
	const log = await compile(
		'ex-work-log-page',
		'log="log-1"',
		'<section slot="entry-1" id="entry-1"><h4>Retention question</h4><p>Choose a limit.</p></section>',
	);
	expect(log).toContain('id="entry-1"');
	expect(log).toContain('<ex-badge icon="user">Working Lead · session-lead</ex-badge>');
	expect(log).toContain(
		'<ex-badge icon="kanban">Sessions</ex-badge><ex-badge icon="flag">M2</ex-badge>',
	);
	expect(log).toContain('account.html#proof');
	expect(log).toContain('decision.html#initiative%2FD1');
	expect(log).toContain('What&#39;s next');
	await expect(compile('ex-work-log-page', 'log="log-1"')).rejects.toThrow(
		'missing entry slot entry-1',
	);
});
