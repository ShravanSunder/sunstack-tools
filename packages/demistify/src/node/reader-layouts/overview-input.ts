import { readFile } from 'node:fs/promises';
import { basename, dirname, relative, resolve, sep } from 'node:path';

import { parseDeliverablesView, type CoreDeliverableView } from '../../core/deliverables-view.ts';
import { readerPageKindIcon, type ReaderEntityIcon } from '../../core/icons.ts';
import {
	parseInitiativeView,
	projectDecisions,
	type InitiativeView,
} from '../../core/initiative-view.ts';
import {
	parseProjectOverviewView,
	projectOverviewFilename,
} from '../../core/project-overview-view.ts';
import { milestonePrerequisites } from '../../core/scoped-reader-view.ts';
import { readMapMilestones } from '../design-authoring/generated-map.ts';
import type { OverviewDelivery, OverviewLaterPrerequisite } from './delivery.ts';
import type {
	OverviewMilestone,
	OverviewProject,
	renderInitiativeOverview,
	renderProjectOverview,
	renderOverviewWorkLogs,
} from './overview.ts';
import {
	decisionDirectoryRecords,
	decisionScopeChips,
	workLogMetadataChips,
	workLogProjects,
} from './scoped-directories.ts';

type MilestoneRecord = Awaited<ReturnType<typeof readMapMilestones>>[number];

async function readOptional(file: string): Promise<string | undefined> {
	try {
		return await readFile(file, 'utf8');
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
		throw error;
	}
}

function rebaseLink(href: string, origin: string, destination: string): string {
	const prefix = relative(destination, origin);
	return prefix ? `${prefix.split(sep).map(encodeURIComponent).join('/')}/${href}` : href;
}

function rebaseDelivery(
	record: CoreDeliverableView,
	href: (value: string) => string,
): CoreDeliverableView {
	return {
		...record,
		links: {
			...record.links,
			plan: { ...record.links.plan, page: href(record.links.plan.page) },
			verificationChecks: record.links.verificationChecks.map((check) =>
				check.destination
					? { ...check, destination: { ...check.destination, page: href(check.destination.page) } }
					: check,
			),
		},
		verification: {
			...record.verification,
			checks: record.verification.checks.map((check) => {
				switch (check.state) {
					case 'passed':
						return {
							...check,
							outcome: { ...check.outcome, evidence: href(check.outcome.evidence) },
						};
					case 'failed':
						return {
							...check,
							outcome: { ...check.outcome, evidence: href(check.outcome.evidence) },
						};
					case 'stale':
						return 'evidence' in check.outcome
							? { ...check, outcome: { ...check.outcome, evidence: href(check.outcome.evidence) } }
							: check;
					case 'blocked':
					case 'missing':
						return check;
				}
				return check;
			}),
		},
	};
}

function diagramId(prefix: string, identifier: string): string {
	// The legacy namespace and IDs allow hyphens. Escape all punctuation injectively.
	return `${prefix}_${identifier.replace(/[^a-z0-9]/giu, (character) => `_${character.codePointAt(0)?.toString(16)}_`)}`;
}

function overviewMilestones(
	records: readonly MilestoneRecord[],
	href?: (page: string) => string,
): OverviewMilestone[] {
	const ids = new Set(records.map(({ id }) => id));
	if (ids.size !== records.length) throw new Error('Duplicate overview milestone ID.');
	return records.map(({ id, title, summary, after, prerequisites, overview }) => {
		if (!/^[A-Za-z][A-Za-z0-9-]*$/u.test(id)) throw new Error(`Invalid milestone ID: ${id}.`);
		for (const prerequisite of milestonePrerequisites({ after, prerequisites }))
			if (!ids.has(prerequisite))
				throw new Error(`Unknown milestone prerequisite: ${prerequisite}.`);
		return {
			id,
			title,
			summary: summary ?? '',
			...(milestonePrerequisites({ after, prerequisites }).length && {
				after: milestonePrerequisites({ after, prerequisites }),
			}),
			...(overview && href && { href: href(overview) }),
		};
	});
}

function laterPrerequisites(
	record: CoreDeliverableView,
	records: InitiativeView['deliverables'],
	projects: InitiativeView['projects'] | undefined,
	origin: string,
	destination: string,
): OverviewLaterPrerequisite[] {
	return record.blockedBy.flatMap((id) => {
		const prerequisite = records[id];
		if (prerequisite?.kind !== 'later') return [];
		const projectId = id.split('/')[0];
		const project = projectId ? projects?.[projectId] : undefined;
		return [
			{
				id,
				node: diagramId('delivery', id),
				title: `${id} · ${prerequisite.title}`,
				...(project?.firstPage && { href: rebaseLink(project.firstPage, origin, destination) }),
			},
		];
	});
}

function overviewDeliveries(
	records: ReturnType<typeof parseDeliverablesView>['deliverables'],
	milestones: readonly MilestoneRecord[],
	origin: string,
	destination: string,
	projectView?: InitiativeView['projects'],
): OverviewDelivery[] {
	const members = new Map<string, string[]>();
	for (const { id, core } of milestones)
		for (const delivery of new Set(core)) {
			const assigned = members.get(delivery) ?? [];
			assigned.push(id);
			members.set(delivery, assigned);
		}

	return Object.values(records).flatMap((record) => {
		const projectId = record.id.split('/')[0];
		const project = projectId ? projectView?.[projectId] : undefined;
		return record.kind === 'core'
			? [
					{
						node: diagramId('delivery', record.id),
						milestone: members.get(record.id) ?? [],
						summary: '',
						laterPrerequisites: laterPrerequisites(
							record,
							records,
							projectView,
							origin,
							destination,
						),
						...(project?.firstPage && {
							owningProject: {
								href: rebaseLink(project.firstPage, origin, destination),
								title: project.title ?? projectId ?? 'Project',
							},
						}),
						record: rebaseDelivery(record, (href) => rebaseLink(href, origin, destination)),
					},
				]
			: [];
	});
}

function namespace(deliverableId: string): string {
	const separator = deliverableId.indexOf('/');
	if (separator > 0) return deliverableId.slice(0, separator);
	throw new Error(
		`Initiative delivery must have a project-qualified ID: ${deliverableId}. Run the initiative check again.`,
	);
}

export async function loadInitiativeOverview(
	source: string,
	directory: string,
): Promise<Parameters<typeof renderInitiativeOverview>[0]> {
	const origin = dirname(source);
	const view = parseInitiativeView(await readFile(source, 'utf8'));
	const milestoneRecords =
		view.milestones ?? (await readMapMilestones(origin, (file) => readFile(file, 'utf8')));
	const milestones = overviewMilestones(milestoneRecords, (page) =>
		rebaseLink(page, origin, directory),
	);
	for (const { core } of milestoneRecords)
		for (const id of core)
			if (view.deliverables[id]?.kind !== 'core')
				throw new Error(`Milestone references an unknown core deliverable: ${id}.`);
	const deliveries = overviewDeliveries(
		view.deliverables,
		milestoneRecords,
		origin,
		directory,
		view.projects,
	);
	const href = (link: string): string => rebaseLink(link, origin, directory);
	const projects = view.order.map((projectId): OverviewProject => {
		const project = view.projects[projectId];
		if (!project?.firstPage) throw new Error(`Project has no registered page: ${projectId}.`);
		const projectDeliveries = deliveries.filter(({ record }) => namespace(record.id) === projectId);
		const dependencies = new Set(
			projectDeliveries.flatMap(({ record }) => record.blockedBy.map(namespace)),
		);
		dependencies.delete(projectId);
		return {
			id: diagramId('project', projectId),
			title: project.title ?? projectId,
			level: project.number,
			summary: project.achieves ?? '',
			href: href(project.firstPage),
			prerequisites: view.order
				.filter((id) => dependencies.has(id))
				.map((id) => diagramId('project', id)),
			deliveries: projectDeliveries,
		};
	});

	const workLogs = new Map<string, Parameters<typeof renderOverviewWorkLogs>[0][number]>();
	const projectOverviews = await Promise.all(
		view.order.map(async (id) => {
			const project = view.projects[id];
			if (!project) throw new Error(`Unknown initiative project: ${id}.`);
			const projectFolder = resolve(origin, dirname(decodeURIComponent(project.path)));
			const input = await readOptional(resolve(projectFolder, projectOverviewFilename));
			return {
				folder: projectFolder,
				overview: input === undefined ? undefined : parseProjectOverviewView(input),
			};
		}),
	);
	for (const { folder, overview } of projectOverviews)
		for (const log of overview?.workLogs ?? []) {
			const rebased = rebaseLink(log.href, folder, directory);
			workLogs.set(rebased, { ...log, href: rebased });
		}

	if (view.workLogs) {
		workLogs.clear();
		for (const log of view.workLogs)
			workLogs.set(log.id, {
				title: log.title,
				href: href(log.page),
				date: log.date,
				scopeChips: workLogMetadataChips(view, log),
			});
	}
	const decisions = projectDecisions(view.records).flatMap(({ record, status }) => {
		const needsReview =
			record.authority?.state === 'agent-decided' && !record.authority['ownerReview'];
		if (!record.destination || status === 'Superseded' || (status !== 'Open' && !needsReview))
			return [];
		const { page, fragment } = record.destination;
		return [
			{
				title: `${record.id} · ${record.title}`,
				href: `${href(page)}#${encodeURIComponent(fragment)}`,
				status: status === 'Open' ? ('Open' as const) : ('Needs review' as const),
			},
		];
	});
	const pending = view.directories
		? decisionDirectoryRecords(view).flatMap((record) =>
				record.status === 'Open' || record.status === 'Needs review'
					? [
							{
								title: record.title,
								status: record.status,
								scopeChips: decisionScopeChips(view, record),
								...(record.href && { href: href(record.href) }),
							},
						]
					: [],
			)
		: decisions;
	return { projects, milestones, decisions: pending, workLogs: [...workLogs.values()] };
}

export async function loadProjectOverview(
	source: string,
	initiative: string | undefined,
	directory: string,
	pageTitle: string,
): Promise<
	Parameters<typeof renderProjectOverview>[0] & {
		readonly documents: readonly { title: string; href: string; icon?: ReaderEntityIcon }[];
		readonly workLogs: Parameters<typeof renderOverviewWorkLogs>[0];
	}
> {
	const origin = dirname(source);
	const overview = parseProjectOverviewView(await readFile(source, 'utf8'));
	const local = parseDeliverablesView(
		await readFile(resolve(origin, 'deliverables.generated.json'), 'utf8'),
	);
	const localIds = new Set(
		overview.deliverables.filter(({ kind }) => kind === 'core').map(({ id }) => id),
	);
	const initiativeView = initiative
		? parseInitiativeView(await readFile(initiative, 'utf8'))
		: undefined;
	const milestoneRecords =
		initiativeView?.milestones ??
		(initiative
			? await readMapMilestones(dirname(initiative), (file) => readFile(file, 'utf8'))
			: []);
	const milestones = overviewMilestones(milestoneRecords);
	const localDeliveries = overviewDeliveries(
		local.deliverables,
		milestoneRecords,
		origin,
		directory,
	);
	const scopedLocal = localDeliveries.map((delivery) => {
		const projectId = delivery.record.id.split('/')[0];
		const project = projectId ? initiativeView?.projects[projectId] : undefined;
		return project?.firstPage && initiative
			? Object.assign({}, delivery, {
					laterPrerequisites: laterPrerequisites(
						delivery.record,
						initiativeView?.deliverables ?? local.deliverables,
						initiativeView?.projects,
						dirname(initiative),
						directory,
					),
					owningProject: {
						href: rebaseLink(project.firstPage, dirname(initiative), directory),
						title: project.title ?? projectId ?? 'Project',
					},
				})
			: delivery;
	});
	const members = scopedLocal.filter(({ record }) => localIds.has(record.id));
	for (const id of localIds)
		if (local.deliverables[id]?.kind !== 'core') throw new Error(`Missing core delivery: ${id}.`);
	const external =
		initiative && initiativeView
			? overviewDeliveries(
					initiativeView.deliverables,
					milestoneRecords,
					dirname(initiative),
					directory,
					initiativeView.projects,
				).filter(({ record }) => !local.deliverables[record.id])
			: [];
	const project: OverviewProject = {
		id: 'project',
		title: pageTitle,
		level: 0,
		href: './',
		summary: '',
		deliveries: members,
	};
	const href = (link: string): string => rebaseLink(link, origin, directory);
	const projectId =
		initiative && initiativeView
			? Object.entries(initiativeView.projects).find(
					([, record]) =>
						dirname(resolve(dirname(initiative), decodeURIComponent(record.path))) === origin,
				)?.[0]
			: undefined;
	const scopedDecisions =
		initiativeView?.directories && projectId && initiative
			? decisionDirectoryRecords(initiativeView)
					.filter(
						(record) =>
							record.projects.includes(projectId) &&
							(record.status === 'Open' || record.status === 'Needs review'),
					)
					.flatMap((record) =>
						record.status === 'Open' || record.status === 'Needs review'
							? [
									{
										title: record.title,
										status: record.status,
										scopeChips: decisionScopeChips(initiativeView, record),
										...(record.href && {
											href: rebaseLink(record.href, dirname(initiative), directory),
										}),
									},
								]
							: [],
					)
			: undefined;
	const scopedLogs =
		initiativeView?.workLogs && projectId && initiative
			? initiativeView.workLogs
					.filter((log) => workLogProjects(log).includes(projectId))
					.map((log) => ({
						title: log.title,
						date: log.date,
						href: rebaseLink(log.page, dirname(initiative), directory),
						scopeChips: workLogMetadataChips(initiativeView, log),
					}))
			: undefined;
	return {
		project,
		milestones,
		deliveries: [...scopedLocal, ...external],
		decisions:
			scopedDecisions ??
			overview.decisions.map(({ title, status, href: link }) => ({
				title,
				status,
				href: href(link),
			})),
		documents: overview.documents.map(({ title, href: link }) => {
			const icon = readerPageKindIcon(basename(link, '.html'));
			return { title, href: href(link), ...(icon && { icon }) };
		}),
		workLogs:
			scopedLogs ??
			overview.workLogs.map(({ title, date, href: link }) => ({
				title,
				date,
				href: href(link),
			})),
	};
}
