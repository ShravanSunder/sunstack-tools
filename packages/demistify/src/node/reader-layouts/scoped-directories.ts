import { dirname, relative, sep } from 'node:path';

import { directoryFilterSchema, type DirectoryFacet } from '../../core/directory-filters.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { projectDecisions, type InitiativeView } from '../../core/initiative-view.ts';
import type { ReaderDirectories, WorkLogRecord } from '../../core/scoped-reader-view.ts';
import { renderFilteredDirectory } from './directory.ts';
import {
	progressCount,
	readerLink,
	readerDecisionLink,
	readerTable,
	readerColumns,
	statusBadge,
} from './markup.ts';
import { renderProjectOverviewLinks } from './overview.ts';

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
				? [{ title: 'Initiative Overview', href: href(overviewPage), icon: 'rocket' as const }]
				: []),
			{ title: 'Milestones Directory', href: href(directories.milestones), icon: 'flag' },
			{
				title: 'Decisions Directory',
				href: href(directories.decisions) + query,
				icon: 'git-branch',
			},
			{ title: 'Work Log Directory', href: href(directories.workLogs) + query, icon: 'clock' },
		],
		'Related initiative directories',
		'sidebar',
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
function projectName(view: InitiativeView, id: string): string {
	return view.projects[id]?.title ?? id;
}
function projectFacet(view: InitiativeView): DirectoryFacet {
	return {
		key: 'project',
		label: 'Project',
		icon: 'folder',
		options: view.order.map((value) => ({ value, label: projectName(view, value) })),
	};
}
function milestoneFacet(view: InitiativeView): DirectoryFacet {
	return {
		key: 'milestone',
		label: 'Milestone',
		icon: 'flag',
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
				label: 'Status',
				icon: 'chart-line',
				options: Object.entries(decisionStatus).map(([label, value]) => ({ label, value })),
			},
			{
				key: 'authority',
				label: 'Authority',
				icon: 'user',
				options: options(records.map((record) => record.authority)),
			},
			{
				key: 'scope',
				label: 'Scope',
				icon: 'stack',
				options: options(records.map((record) => record.scope)),
			},
		],
		rows: records.map((record) => ({
			facets: {
				project: record.projects,
				milestone: record.milestones,
				status: [decisionStatus[record.status]],
				authority: [record.authority],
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
				readerColumns.decision,
				readerColumns.authority,
				readerColumns.projects,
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
				readerDecisionLink(record.href ? href(record.href) : undefined, record.title),
				escapeHtml(record.authority),
				escapeHtml(record.projects.map((id) => projectName(view, id)).join(', ') || 'Initiative'),
				escapeHtml(record.milestones.join(', ') || 'Not recorded'),
				dateCell(record.date),
			]),
			rowHeading: 1,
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
			{ key: 'lead', label: 'Lead', icon: 'user', options: options(logs.map((log) => log.lead)) },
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
				escapeHtml(log.lead),
				escapeHtml(
					workLogProjects(log)
						.map((id) => projectName(view, id))
						.join(', ') || 'Initiative',
				),
				escapeHtml(workLogMilestones(log).join(', ') || 'None'),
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
	return readerTable({
		columns: [
			readerColumns.milestone,
			readerColumns.contributingProjects,
			readerColumns.acceptedDeliverables,
		],
		rows: (view.milestones ?? []).map((milestone) => {
			const records = milestone.core
				.map((id) => view.deliverables[id])
				.filter((record) => record !== undefined);
			const projects = [
				...new Set(
					records
						.map((record) => record.id.split('/')[0])
						.filter((id): id is string => Boolean(id)),
				),
			];
			return [
				milestone.overview
					? readerLink(href(milestone.overview), `${milestone.id} · ${milestone.title}`)
					: escapeHtml(`${milestone.id} · ${milestone.title}`),
				projects
					.map((id) => {
						const project = view.projects[id];
						if (project?.firstPage)
							return readerLink(href(project.firstPage), projectName(view, id));
						return escapeHtml(projectName(view, id));
					})
					.join('<br>'),
				progressCount(
					'Deliverables accepted',
					records.filter((record) => record.state === 'accepted').length,
					records.length,
				),
			];
		}),
		rowHeading: 0,
		empty: 'No milestones registered.',
	});
}
