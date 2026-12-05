import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';

import { parseDeliverablesView, type CoreDeliverableView } from '../../core/deliverables-view.ts';
import { parseInitiativeView, projectDecisions } from '../../core/initiative-view.ts';
import {
	parseProjectOverviewView,
	projectOverviewFilename,
} from '../../core/project-overview-view.ts';
import { readMapMilestones } from '../design-authoring/generated-map.ts';
import type { OverviewDelivery } from './delivery.ts';
import type {
	OverviewMilestone,
	OverviewProject,
	renderInitiativeOverview,
	renderProjectOverview,
	renderOverviewWorkLogs,
} from './overview.ts';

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

function overviewMilestones(records: readonly MilestoneRecord[]): OverviewMilestone[] {
	const ids = new Set(records.map(({ id }) => id));
	if (ids.size !== records.length) throw new Error('Duplicate overview milestone ID.');
	return records.map(({ id, title, summary, after }) => {
		if (!/^[A-Za-z][A-Za-z0-9-]*$/u.test(id)) throw new Error(`Invalid milestone ID: ${id}.`);
		if (after && !ids.has(after)) throw new Error(`Unknown milestone prerequisite: ${after}.`);
		return { id, title, summary: summary ?? '', ...(after && { after }) };
	});
}

function overviewDeliveries(
	records: ReturnType<typeof parseDeliverablesView>['deliverables'],
	milestones: readonly MilestoneRecord[],
	origin: string,
	destination: string,
): OverviewDelivery[] {
	const members = new Map<string, string[]>();
	for (const { id, core } of milestones)
		for (const delivery of new Set(core)) {
			const assigned = members.get(delivery) ?? [];
			assigned.push(id);
			members.set(delivery, assigned);
		}

	return Object.values(records).flatMap((record) =>
		record.kind === 'core'
			? [
					{
						node: diagramId('delivery', record.id),
						milestone: members.get(record.id) ?? [],
						summary: '',
						record: rebaseDelivery(record, (href) => rebaseLink(href, origin, destination)),
					},
				]
			: [],
	);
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
	const milestoneRecords = await readMapMilestones(origin, (file) => readFile(file, 'utf8'));
	const milestones = overviewMilestones(milestoneRecords);
	for (const { core } of milestoneRecords)
		for (const id of core)
			if (view.deliverables[id]?.kind !== 'core')
				throw new Error(`Milestone references an unknown core deliverable: ${id}.`);
	const deliveries = overviewDeliveries(view.deliverables, milestoneRecords, origin, directory);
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

	const workLogs = new Map<string, { title: string; href: string; date: string }>();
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
	return { projects, milestones, decisions, workLogs: [...workLogs.values()] };
}

export async function loadProjectOverview(
	source: string,
	initiative: string | undefined,
	directory: string,
	pageTitle: string,
): Promise<
	Parameters<typeof renderProjectOverview>[0] & {
		readonly documents: readonly { title: string; href: string }[];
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
	const milestoneRecords = initiative
		? await readMapMilestones(dirname(initiative), (file) => readFile(file, 'utf8'))
		: [];
	const milestones = overviewMilestones(milestoneRecords);
	const localDeliveries = overviewDeliveries(
		local.deliverables,
		milestoneRecords,
		origin,
		directory,
	);
	const members = localDeliveries.filter(({ record }) => localIds.has(record.id));
	for (const id of localIds)
		if (local.deliverables[id]?.kind !== 'core') throw new Error(`Missing core delivery: ${id}.`);
	const external =
		initiative && initiativeView
			? overviewDeliveries(
					initiativeView.deliverables,
					milestoneRecords,
					dirname(initiative),
					directory,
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
	return {
		project,
		milestones,
		deliveries: [...localDeliveries, ...external],
		decisions: overview.decisions.map(({ title, status, href: link }) => ({
			title,
			status,
			href: href(link),
		})),
		documents: overview.documents.map(({ title, href: link }) => ({ title, href: href(link) })),
		workLogs: overview.workLogs.map(({ title, date, href: link }) => ({
			title,
			date,
			href: href(link),
		})),
	};
}
