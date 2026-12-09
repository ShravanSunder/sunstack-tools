import { dirname, relative, sep } from 'node:path';

import type { ReaderMetadataChip } from '../../core/design-record-view.ts';
import { directoryFilterSchema, type DirectoryFacet } from '../../core/directory-filters.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { readerEntityVisuals, readerMetadataIcons } from '../../core/icons.ts';
import { projectDecisions, type InitiativeView } from '../../core/initiative-view.ts';
import type { ReaderDirectories, WorkLogRecord } from '../../core/scoped-reader-view.ts';
import { renderFilteredDirectory } from './directory.ts';
import {
	progressCount,
	readerLink,
	readerDecisionLink,
	readerColumns,
	readerMetadataChips,
	renderProjectOverviewLinks,
	statusBadge,
} from './markup.ts';

export function scopedHref(href: string, source: string, destination: string): string {
	const prefix = relative(destination, dirname(source));
	return prefix ? `${prefix.split(sep).map(encodeURIComponent).join('/')}/${href}` : href;
}

export function directoryLinks(
	directories: ReaderDirectories | undefined,
	href: (page: string) => string,
	filter?: { key: 'project' | 'milestone'; value: string },
	overviewPage?: string,
): string {
	if (!directories) return '';
	const query = filter ? `?${new URLSearchParams([[filter.key, filter.value]]).toString()}` : '';
	return renderProjectOverviewLinks(
		[
			...(overviewPage
				? [
						{
							title: 'Initiative Overview',
							href: href(overviewPage),
							icon: readerEntityVisuals.initiative.icon,
						},
					]
				: []),
			{
				title: 'Projects Directory',
				href: href(directories.projects) + (filter?.key === 'milestone' ? query : ''),
				icon: readerEntityVisuals.project.icon,
			},
			{
				title: 'Milestones Directory',
				href: href(directories.milestones) + (filter?.key === 'project' ? query : ''),
				icon: readerEntityVisuals.milestone.icon,
			},
			{
				title: 'Decisions Directory',
				href: href(directories.decisions) + query,
				icon: readerEntityVisuals.decision.icon,
			},
			{
				title: 'Work Log Directory',
				href: href(directories.workLogs) + query,
				icon: readerEntityVisuals.workLog.icon,
			},
		],
		'Related initiative directories',
	);
}

const decisionStatus = {
	Open: 'open',
	'Needs review': 'needs-review',
	Settled: 'settled',
	Superseded: 'superseded',
} as const;
type DecisionStatus = keyof typeof decisionStatus;
interface DecisionDirectoryRecord {
	readonly id: string;
	readonly title: string;
	readonly href?: string;
	readonly status: DecisionStatus;
	readonly responsibleLead?: string;
	readonly recommendingLead?: string;
	readonly authority: string;
	readonly projects: readonly string[];
	readonly milestones: readonly string[];
	readonly scope: string;
	readonly date?: string;
	readonly timestamp?: string;
}

export function decisionDirectoryRecords(view: InitiativeView): DecisionDirectoryRecord[] {
	const projects = new Map<string, Set<string>>();
	const milestones = new Map<string, Set<string>>();
	const memberOf = new Map<string, string[]>();
	for (const milestone of view.milestones ?? [])
		for (const delivery of milestone.core) {
			const members = memberOf.get(delivery) ?? [];
			members.push(milestone.id);
			memberOf.set(delivery, members);
		}
	for (const delivery of Object.values(view.deliverables).filter(
		(record) => record.kind === 'core',
	))
		for (const item of delivery.links.governingItems) {
			const project = delivery.id.split('/')[0];
			const related = projects.get(item.id) ?? new Set<string>();
			if (project) related.add(project);
			projects.set(item.id, related);
			const membership = milestones.get(item.id) ?? new Set<string>();
			for (const id of memberOf.get(delivery.id) ?? []) membership.add(id);
			milestones.set(item.id, membership);
		}
	return projectDecisions(view.records).flatMap(
		({ record, status, authority }): DecisionDirectoryRecord[] => {
			const owner = record.id.split('/')[0];
			const relatedProjects = [
				...new Set([
					...(projects.get(record.id) ?? []),
					...(record.appliesTo?.projects ?? []),
					...(owner && owner !== 'initiative' ? [owner] : []),
				]),
			];
			const relatedMilestones = [
				...new Set([...(milestones.get(record.id) ?? []), ...(record.appliesTo?.milestones ?? [])]),
			];
			const state =
				status === 'Superseded'
					? 'Superseded'
					: status === 'Open'
						? 'Open'
						: record.authority?.state === 'agent-decided' && !record.authority['ownerReview']
							? 'Needs review'
							: 'Settled';
			const date = record.authority?.decidedOn ?? record.raisedOn;
			const timestamp = record.authority?.decidedOn ? record.authority.decidedAt : record.raisedAt;
			return [
				{
					id: record.id,
					title: `${record.id} · ${record.title}`,
					...(record.destination && {
						href: `${record.destination.page}#${encodeURIComponent(record.destination.fragment)}`,
					}),
					status: state,
					...(record.responsibleLead && { responsibleLead: record.responsibleLead }),
					...(record.recommended &&
					record.recommended !== 'none' &&
					record.recommended.by.role === 'lead'
						? { recommendingLead: record.recommended.by.alias }
						: {}),
					authority,
					projects: relatedProjects,
					milestones: relatedMilestones,
					scope:
						owner !== 'initiative'
							? 'Project'
							: record.scope === 'milestone'
								? 'Milestone'
								: 'Initiative',
					...(date && { date }),
					...(timestamp && { timestamp }),
				},
			];
		},
	);
}

export function workLogProjects(log: WorkLogRecord): string[] {
	return [
		...new Set([...log.projects, ...(log.scope.kind === 'project' ? [log.scope.project] : [])]),
	];
}
export function workLogMilestones(log: WorkLogRecord): string[] {
	return [
		...new Set([
			...log.milestones,
			...(log.scope.kind === 'milestone' ? [log.scope.milestone] : []),
		]),
	];
}
export function projectName(view: InitiativeView, id: string): string {
	return view.projects[id]?.title ?? id;
}

export function decisionScopeChips(
	view: InitiativeView,
	{
		projects,
		milestones,
		responsibleLead,
		recommendingLead,
	}: Pick<
		DecisionDirectoryRecord,
		'projects' | 'milestones' | 'responsibleLead' | 'recommendingLead'
	>,
): ReaderMetadataChip[] {
	return [
		...workingLeadChips(responsibleLead, recommendingLead),
		...projects.map((id) => ({ label: projectName(view, id), icon: readerMetadataIcons.project })),
		...milestones.map((label) => ({ label, icon: readerMetadataIcons.milestone })),
	];
}

export function workingLeadChips(
	lead: string | undefined,
	recommendingLead?: string,
): ReaderMetadataChip[] {
	return [
		{
			label: lead ? `Working Lead · ${lead}` : 'Working Lead not recorded',
			icon: readerMetadataIcons.lead,
		},
		...(!lead && recommendingLead
			? [{ label: `Recommended by ${recommendingLead}`, icon: readerMetadataIcons.lead }]
			: []),
	];
}

export function workLogMetadataChips(
	view: InitiativeView,
	log: WorkLogRecord,
): ReaderMetadataChip[] {
	return [
		{ label: `Filed by ${log.lead}`, icon: readerMetadataIcons.lead },
		...workLogProjects(log).map((id) => ({
			label: projectName(view, id),
			icon: readerMetadataIcons.project,
		})),
		...workLogMilestones(log).map((label) => ({ label, icon: readerMetadataIcons.milestone })),
	];
}

function projectFacet(view: InitiativeView, projectIds = view.order): DirectoryFacet {
	return {
		key: 'project',
		...readerColumns.project,
		options: projectIds.map((value) => ({ value, label: projectName(view, value) })),
	};
}
function milestoneFacet(view: InitiativeView): DirectoryFacet {
	return {
		key: 'milestone',
		...readerColumns.milestone,
		options: (view.milestones ?? []).map((record) => ({
			value: record.id,
			label: `${record.id} · ${record.title}`,
		})),
	};
}
function options(values: readonly string[]): { value: string; label: string }[] {
	return [...new Set(values)].toSorted().map((value) => ({ value, label: value }));
}
function dateCell(date: string | undefined): string {
	return date ? `<time datetime="${escapeHtml(date)}">${escapeHtml(date)}</time>` : 'Not recorded';
}

export function renderDecisionsDirectory(
	view: InitiativeView,
	href: (page: string) => string,
): string {
	const rank = { Open: 0, 'Needs review': 1, Settled: 2, Superseded: 3 };
	const records = decisionDirectoryRecords(view).toSorted(
		(left, right) =>
			rank[left.status] - rank[right.status] ||
			(right.date ?? '').localeCompare(left.date ?? '') ||
			left.id.localeCompare(right.id),
	);
	const filters = directoryFilterSchema.parse({
		date: true,
		facets: [
			projectFacet(view),
			milestoneFacet(view),
			{
				key: 'status',
				...readerColumns.status,
				options: Object.entries(decisionStatus).map(([label, value]) => ({ label, value })),
			},
			{
				key: 'authority',
				...readerColumns.authority,
				options: options(records.map((record) => record.authority)),
			},
			{
				key: 'scope',
				label: 'Scope',
				icon: 'stack',
				options: options(records.map((record) => record.scope)),
			},
			{
				key: 'lead',
				...readerColumns.lead,
				options: options(
					records.flatMap((record) => (record.responsibleLead ? [record.responsibleLead] : [])),
				),
			},
		],
		rows: records.map((record) => ({
			facets: {
				project: record.projects,
				milestone: record.milestones,
				status: [decisionStatus[record.status]],
				authority: [record.authority],
				lead: record.responsibleLead ? [record.responsibleLead] : [],
				scope: [record.scope],
			},
			...(record.date && { date: record.date }),
			...(record.timestamp && { timestamp: record.timestamp }),
		})),
	});
	return renderFilteredDirectory(
		{
			columns: [
				readerColumns.status,
				readerColumns.projects,
				readerColumns.decision,
				readerColumns.authority,
				readerColumns.lead,
				readerColumns.milestone,
				readerColumns.date,
			],
			rows: records.map((record) => [
				statusBadge(
					record.status,
					record.status === 'Settled'
						? 'done'
						: record.status === 'Open'
							? 'question'
							: record.status === 'Needs review'
								? 'note'
								: 'planned',
				),
				readerMetadataChips(
					record.projects.map((id) => ({
						label: projectName(view, id),
						icon: readerMetadataIcons.project,
					})),
					'Initiative',
				),
				readerDecisionLink(record.href ? href(record.href) : undefined, record.title),
				escapeHtml(record.authority),
				readerMetadataChips(workingLeadChips(record.responsibleLead, record.recommendingLead), ''),
				readerMetadataChips(
					record.milestones.map((label) => ({ label, icon: readerMetadataIcons.milestone })),
					'Not recorded',
				),
				dateCell(record.date),
			]),
			rowHeading: 2,
			empty: 'No decisions registered.',
		},
		filters,
	);
}

export function renderWorkLogDirectory(
	view: InitiativeView,
	href: (page: string) => string,
): string {
	const logs = (view.workLogs ?? []).toSorted(
		(left, right) => right.date.localeCompare(left.date) || left.id.localeCompare(right.id),
	);
	const filters = directoryFilterSchema.parse({
		date: true,
		facets: [
			projectFacet(view),
			milestoneFacet(view),
			{ key: 'lead', ...readerColumns.lead, options: options(logs.map((log) => log.lead)) },
		],
		rows: logs.map((log) => ({
			facets: {
				project: workLogProjects(log),
				milestone: workLogMilestones(log),
				lead: [log.lead],
			},
			date: log.date,
			...(log.reportedAt && { timestamp: log.reportedAt }),
		})),
	});
	return renderFilteredDirectory(
		{
			columns: [
				readerColumns.workLog,
				readerColumns.date,
				readerColumns.lead,
				readerColumns.projects,
				readerColumns.milestone,
			],
			rows: logs.map((log) => [
				readerLink(href(log.page), log.title),
				dateCell(log.date),
				readerMetadataChips([{ label: log.lead, icon: readerMetadataIcons.lead }], ''),
				readerMetadataChips(
					workLogProjects(log).map((id) => ({
						label: projectName(view, id),
						icon: readerMetadataIcons.project,
					})),
					'Initiative',
				),
				readerMetadataChips(
					workLogMilestones(log).map((label) => ({ label, icon: readerMetadataIcons.milestone })),
					'None',
				),
			]),
			rowHeading: 0,
			empty: 'No work logs registered.',
		},
		filters,
	);
}

export function renderMilestonesDirectory(
	view: InitiativeView,
	href: (page: string) => string,
): string {
	const entries = (view.milestones ?? []).map((milestone) => {
		const records = milestone.core
			.map((id) => view.deliverables[id])
			.filter((record) => record !== undefined);
		const projects = [
			...new Set(
				records.map((record) => record.id.split('/')[0]).filter((id): id is string => Boolean(id)),
			),
		];
		return { milestone, records, projects };
	});
	const contributors = new Set(entries.flatMap(({ projects }) => projects));
	const projectIds = [...new Set([...view.order, ...contributors])].filter((id) =>
		contributors.has(id),
	);
	return renderFilteredDirectory(
		{
			columns: [
				readerColumns.milestone,
				readerColumns.contributingProjects,
				readerColumns.acceptedDeliverables,
			],
			rows: entries.map(({ milestone, records, projects }) => [
				milestone.overview
					? readerLink(href(milestone.overview), `${milestone.id} · ${milestone.title}`)
					: escapeHtml(`${milestone.id} · ${milestone.title}`),
				readerMetadataChips(
					projects.map((id) => {
						const projectPage = view.projects[id]?.firstPage;
						return {
							label: projectName(view, id),
							icon: readerMetadataIcons.project,
							...(projectPage && { href: href(projectPage) }),
						};
					}),
					'None',
				),
				progressCount(
					'Deliverables accepted',
					records.filter((record) => record.state === 'accepted').length,
					records.length,
				),
			]),
			rowHeading: 0,
			empty: 'No milestones registered.',
		},
		{
			date: false,
			facets: [projectFacet(view, projectIds)],
			rows: entries.map(({ projects }) => ({ facets: { project: projects } })),
		},
	);
}
