import { resolve } from 'node:path';

import { expect, test } from 'vitest';

import { initiativeViewSchema, type InitiativeView } from '../../core/initiative-view.ts';
import { authoredReaderSchema, milestoneRecordsSchema } from '../../core/scoped-reader-view.ts';
import { type NavigationPage } from '../../core/shared-navigation.ts';
import {
	scopedNavigationRegistry,
	validateMilestoneRecords,
	readerPageHref,
	validateReaderRecords,
	validateInitiativeNavigationBindings,
	validateDecisionApplicability,
} from './scoped-reader.ts';

const root = '/fixture';
const paths = [
	'index.html',
	'milestones.html',
	'decisions.html',
	'logs.html',
	'm1.html',
	'project/index.html',
	'project/log.html',
	'worklog.html',
	'account.html',
	'projects.html',
];
const registry = new Map(
	paths.map((href, index): [string, NavigationPage] => [
		resolve(root, href),
		{
			id: index === 0 ? 'home' : `page-${index}`,
			href,
			title: href,
			icon: 'file',
			...(index > 0 && { parent: 'home' }),
		},
	]),
);
const projects: InitiativeView['projects'] = {
	sessions: {
		path: 'project/design.ts',
		firstPage: 'project/index.html',
		number: 1,
		state: 'planned',
		reason: 'Planned',
	},
};
const reader = authoredReaderSchema.parse({
	directories: {
		projects: 'projects.html',
		milestones: 'milestones.html',
		decisions: 'decisions.html',
		workLogs: 'logs.html',
	},
	workLogs: [
		{
			id: 'project-log',
			title: 'Project report',
			date: '2026-12-05',
			lead: 'project-lead',
			scope: { kind: 'project', project: 'sessions' },
			projects: [],
			milestones: [],
			page: 'project/log.html',
			entries: [],
		},
		{
			id: 'milestone-log',
			title: 'Milestone report',
			date: '2026-12-05',
			lead: 'milestone-lead',
			scope: { kind: 'milestone', milestone: 'M1' },
			projects: [],
			milestones: [],
			page: 'worklog.html',
			fullAccount: 'account.html',
			entries: [],
		},
	],
});
const milestones = milestoneRecordsSchema.parse([
	{ id: 'M1', title: 'First', core: [], overview: 'm1.html' },
]);
test('canonical role parents come from scope rather than file or cross-links', (): void => {
	const result = scopedNavigationRegistry(root, registry, reader, milestones, projects);
	expect(result.get('/fixture/projects.html')).toMatchObject({ parent: 'home', icon: 'kanban' });
	expect(result.get('/fixture/m1.html')?.parent).toBe('page-1');
	expect(result.get('/fixture/project/log.html')?.parent).toBe('page-5');
	expect(result.get('/fixture/worklog.html')?.parent).toBe('page-3');
	expect(result.get('/fixture/account.html')?.parent).toBe('page-7');
	expect(() =>
		scopedNavigationRegistry(
			root,
			registry,
			{ ...reader, decisionPages: ['m1.html'] },
			milestones,
			projects,
		),
	).toThrow('Multiple canonical reader roles');
});
test('milestone prerequisites and membership are validated before generating pages', (): void => {
	expect(() =>
		validateMilestoneRecords(
			milestoneRecordsSchema.parse([
				{ id: 'M1', title: 'One', core: [], after: ['M2'] },
				{ id: 'M2', title: 'Two', core: [], after: ['M1'] },
			]),
			{},
		),
	).toThrow('cycle');
	expect(() =>
		validateMilestoneRecords(
			milestoneRecordsSchema.parse([{ id: 'M1', title: 'One', core: ['sessions/DEL-01'] }]),
			{},
		),
	).toThrow('unknown core deliverable');
});

test('reader roles cannot steal a project overview, and authored paths encode once', (): void => {
	expect(() =>
		scopedNavigationRegistry(
			root,
			registry,
			{ ...reader, directories: { ...reader.directories, milestones: 'project/index.html' } },
			milestones,
			projects,
		),
	).toThrow('project ownership');
	expect(readerPageHref(root, 'work-logs/100% ready.html')).toBe('work-logs/100%25%20ready.html');
	expect(() => readerPageHref(root, '../escape.html')).toThrow('inside the initiative');
});

test('reserved entry IDs and duplicate prerequisites are rejected', (): void => {
	const first = reader.workLogs[0];
	if (!first) throw new Error('Missing log fixture');
	expect(
		authoredReaderSchema.safeParse({
			...reader,
			workLogs: [
				{ ...first, entries: [{ id: 'done', section: 'done', references: [], evidence: [] }] },
			],
		}).success,
	).toBe(false);
	expect(() =>
		validateMilestoneRecords(
			milestoneRecordsSchema.parse([
				{ id: 'M1', title: 'One', core: [] },
				{ id: 'M2', title: 'Two', core: [], prerequisites: ['M1', 'M1'] },
			]),
			{},
		),
	).toThrow('duplicate milestone prerequisite');
});

const emptyView = initiativeViewSchema.parse({
	version: 3,
	projects,
	order: ['sessions'],
	records: [],
	deliverables: {},
	work: { readyNow: [], needsPlan: [], blocksMost: [], builtNotAccepted: [] },
});
test('decision scope is validated independently from directory registration', (): void => {
	const record = {
		id: 'initiative/D1',
		kind: 'choice' as const,
		title: 'A choice',
		scope: 'milestone' as const,
	};
	expect(() =>
		validateDecisionApplicability({ ...emptyView, records: [record] }, milestones),
	).toThrow('explicit milestone applicability');
	expect(() =>
		validateDecisionApplicability(
			{ ...emptyView, records: [{ ...record, appliesTo: { milestones: ['unknown'] } }] },
			milestones,
		),
	).toThrow('unknown milestone');
	expect(() =>
		validateDecisionApplicability(
			{ ...emptyView, records: [{ ...record, scope: 'project' }] },
			milestones,
		),
	).toThrow('scope conflicts');
});

test('canonical directory and milestone declarations cannot claim a different page identity', async (): Promise<void> => {
	const pages = new Map<string, string>([
		['projects.html', '<ex-projects-directory></ex-projects-directory>'],
		['milestones.html', '<ex-milestones-directory></ex-milestones-directory>'],
		['decisions.html', '<ex-decisions-directory></ex-decisions-directory>'],
		['logs.html', '<ex-work-log-directory></ex-work-log-directory>'],
		['m1.html', '<ex-milestone-overview milestone="M2"></ex-milestone-overview>'],
	]);
	const read = async (file: string): Promise<string> =>
		pages.get(file.replace(root + '/', '')) ?? '<p>Legacy log</p>';
	await expect(
		validateReaderRecords({ reader, milestones, view: emptyView, root, read }),
	).rejects.toThrow('expected ex-milestone-overview:M1');
	pages.set(
		'm1.html',
		'<meta name="demistify-reader-page" content="ex-milestone-overview:M1"><ex-milestone-overview milestone="M2"></ex-milestone-overview>',
	);
	await expect(
		validateReaderRecords({ reader, milestones, view: emptyView, root, read }),
	).rejects.toThrow('exactly one standard page identity');
	pages.set('m1.html', '<meta name="demistify-reader-page" content="ex-milestone-overview:M1">');
	await expect(
		validateReaderRecords({ reader, milestones, view: emptyView, root, read }),
	).resolves.toBeUndefined();
});

test('registered reader pages share their initiative navigation, including legacy accounts', async (): Promise<void> => {
	const source = resolve(root, 'navigation.generated.json');
	const account = resolve(root, 'account.html');
	const sharedNav = '<ex-nav src="./navigation.generated.json"></ex-nav>';
	const pages = new Map([[account, '<ex-nav><a href="index.html">Home</a></ex-nav>']]);
	const read = async (file: string): Promise<string> =>
		pages.get(file) ?? (file.includes('/project/') ? sharedNav.replace('./', '../') : sharedNav);
	const validate = (): Promise<void> =>
		validateInitiativeNavigationBindings(root, registry, new Set([source]), read);

	await expect(validate()).rejects.toThrow('account.html: bind exactly one ex-nav');
	pages.set(account, '<ex-nav src="./other/navigation.generated.json"></ex-nav>');
	await expect(validate()).rejects.toThrow(
		'account.html: ex-nav src must name a generated navigation file',
	);
	pages.set(account, sharedNav + '<ex-map></ex-map>');
	await expect(validate()).rejects.toThrow('account.html: shared navigation cannot be combined');
	pages.set(account, sharedNav);
	await expect(validate()).resolves.toBeUndefined();
});
