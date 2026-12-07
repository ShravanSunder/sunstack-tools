import { deliverableStatus } from '../../core/deliverable-status.ts';
import type { ReaderMetadataChip } from '../../core/design-record-view.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { readerEntityVisuals, readerMetadataIcons } from '../../core/icons.ts';
import {
	deliveryStatusCell,
	deliveryDetails,
	deliveryGroup,
	deliveryHref,
	deliveryProgress,
	deliveryTitle,
	taskProgress,
	type OverviewDelivery,
	type OverviewLaterPrerequisite,
} from './delivery.ts';
import { renderFilteredDirectory } from './directory.ts';
import {
	overviewDetails,
	progressCount,
	readerLink,
	readerDecisionLink,
	readerTable,
	readerColumns,
	readerMetadataChips,
	renderProjectOverviewLinks,
	statusBadge,
	type TableLayout,
} from './markup.ts';

export interface OverviewMilestone {
	readonly id: string;
	readonly title: string;
	readonly summary: string;
	readonly after?: string | readonly string[];
	readonly href?: string;
}

export interface OverviewProject {
	readonly id: string;
	readonly level: number;
	readonly title: string;
	readonly href: string;
	readonly summary: string;
	readonly after?: string;
	readonly prerequisites?: readonly string[];
	readonly deliveries: readonly OverviewDelivery[];
}

interface InitiativeOverview {
	readonly milestones: readonly OverviewMilestone[];
	readonly projects: readonly OverviewProject[];
	readonly decisions: readonly ProjectDecisionLink[];
	readonly context?: string;
	readonly decisionsHref?: string;
	readonly workLogsHref?: string;
	readonly workLogs: readonly OverviewWorkLog[];
}

function nodeLabel(value: string): string {
	return (
		value
			.replace(/\s+/gu, ' ')
			// The renderer uses literal closing delimiters for node shapes. Keep record labels
			// readable, without allowing title punctuation to terminate their Mermaid node.
			.replace(
				/["[\]{}()]/gu,
				(character): string =>
					({
						'"': '″',
						'[': '［',
						']': '］',
						'{': '｛',
						'}': '｝',
						'(': '（',
						')': '）',
					})[character] ?? character,
			)
	);
}

const diagramStatusStyles = [
	'classDef done fill:var(--tone-added-surface),stroke:var(--tone-added)',
	'classDef current fill:var(--tone-note-surface),stroke:var(--accent)',
	'classDef risk fill:var(--tone-risk-surface),stroke:var(--tone-risk)',
	'classDef planned fill:var(--surface-content),stroke:var(--ink-soft)',
];

function graph(
	id: string,
	label: string,
	lines: readonly string[],
	options?: { readonly direction: 'LR' | 'TD'; readonly milestone: true },
): string {
	const source = [`flowchart ${options?.direction ?? 'LR'}`, ...lines, ...diagramStatusStyles].join(
		'\n',
	);
	// Template text decodes once before Mermaid. Keep record titles literal and HTML inert.
	const template = source.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
	return `<ex-mermaid id="${id}" label="${escapeHtml(label)}"${options?.milestone ? ' class="ex-milestone-dependency-diagram"' : ''}><template>
${template}
</template></ex-mermaid>`;
}

function deliveryMilestones({ milestone }: OverviewDelivery): readonly string[] {
	return typeof milestone === 'string' ? [milestone] : milestone;
}

function milestoneNode(id: string): string {
	// Keep the numbered milestones' existing links and drawer IDs.
	return /^M[0-9]+$/u.test(id)
		? id
		: `milestone_${id.replace(/[^a-z0-9]/giu, (character) => `_${character.codePointAt(0)?.toString(16)}_`)}`;
}

function milestoneNodes(
	milestones: readonly OverviewMilestone[],
	deliveries: readonly OverviewDelivery[],
): string[] {
	return milestones.flatMap((milestone) => [
		`${milestoneNode(milestone.id)}{{"${nodeLabel(`${milestone.id} · ${milestone.title}`)}"}}`,
		diagramStatus(
			milestoneNode(milestone.id),
			groupedDeliveryStatus(
				deliveries.filter((delivery) => deliveryMilestones(delivery).includes(milestone.id)),
			).tone,
		),
		...(typeof milestone.after === 'string' ? [milestone.after] : (milestone.after ?? [])).map(
			(after) => `${milestoneNode(after)} --> ${milestoneNode(milestone.id)}`,
		),
	]);
}

type DeliveryStatus = (typeof deliverableStatus)[keyof typeof deliverableStatus];

function groupedDeliveryStatus(deliveries: readonly OverviewDelivery[]): DeliveryStatus {
	const states = deliveries.map(({ record }) => deliverableStatus[record.state].tone);
	if (states.length && states.every((state) => state === 'done')) return deliverableStatus.accepted;
	if (states.includes('note')) return deliverableStatus['implementation-in-progress'];
	if (states.includes('risk')) return deliverableStatus['dependency-blocked'];
	if (states.includes('done')) return deliverableStatus['implementation-in-progress'];
	return deliverableStatus.planned;
}

function groupStatusBadge(deliveries: readonly OverviewDelivery[]): string {
	const { label, tone } = groupedDeliveryStatus(deliveries);
	return statusBadge(label, tone);
}

function projectsByLevel(projects: readonly OverviewProject[]): string[] {
	const levels = new Map<number, OverviewProject[]>();
	for (const project of projects) {
		const members = levels.get(project.level);
		if (members) members.push(project);
		else levels.set(project.level, [project]);
	}
	const lines: string[] = [];
	for (const [level, members] of [...levels].toSorted(([left], [right]) => left - right)) {
		lines.push(`subgraph Level${level}["Level ${level}"]`);
		for (const project of members) lines.push(`  ${project.id}["${nodeLabel(project.title)}"]`);
		lines.push('end');
	}
	for (const project of projects)
		lines.push(diagramStatus(project.id, groupedDeliveryStatus(project.deliveries).tone));
	for (const project of projects) {
		const prerequisites = project.prerequisites ?? (project.after ? [project.after] : []);
		for (const prerequisite of prerequisites) lines.push(`${prerequisite} --> ${project.id}`);
	}
	return lines;
}

function diagramStatus(node: string, tone: DeliveryStatus['tone']): string {
	return `class ${node} ${tone === 'note' ? 'current' : tone}`;
}

function overviewTabs(label: string, diagrams: string, directory: string, fullGraph = ''): string {
	return `<ex-tabs label="${label}" data-width="canvas">
<section label="Diagrams" icon="stack">${diagrams}</section>
${directory}
${fullGraph}
</ex-tabs>`;
}

function projectMilestoneIds(project: OverviewProject): string[] {
	return [...new Set(project.deliveries.flatMap(deliveryMilestones))];
}

function projectDirectoryTable(
	projects: readonly OverviewProject[],
	milestones: readonly OverviewMilestone[],
): TableLayout {
	const byId = new Map(milestones.map((milestone) => [milestone.id, milestone]));
	return {
		columns: [
			readerColumns.project,
			readerColumns.milestones,
			readerColumns.status,
			readerColumns.accepted,
		],
		rows: projects.map((project) => [
			readerLink(project.href, project.title),
			readerMetadataChips(
				projectMilestoneIds(project).map((id) => {
					const milestone = byId.get(id);
					return milestone?.href
						? { label: id, icon: readerMetadataIcons.milestone, href: milestone.href }
						: { label: id, icon: readerMetadataIcons.milestone };
				}),
				'None',
			),
			groupStatusBadge(project.deliveries),
			deliveryProgress(project.deliveries),
		]),
		rowHeading: 0,
		empty: 'No projects registered.',
		id: 'project-directory-table',
	};
}

export function renderProjectsDirectory(
	projects: readonly OverviewProject[],
	milestones: readonly OverviewMilestone[],
): string {
	return renderFilteredDirectory(projectDirectoryTable(projects, milestones), {
		date: false,
		facets: [
			{
				key: 'milestone',
				...readerColumns.milestone,
				options: milestones.map(({ id, title }) => ({ value: id, label: `${id} · ${title}` })),
			},
		],
		rows: projects.map((project) => ({ facets: { milestone: projectMilestoneIds(project) } })),
	});
}

export function renderInitiativeOverview({
	milestones,
	projects,
	decisions,
	workLogs,
	context,
	decisionsHref,
	workLogsHref,
}: InitiativeOverview): string {
	const deliveries = projects.flatMap((project) => project.deliveries);
	const directory = readerTable(projectDirectoryTable(projects, milestones));
	const milestoneGraph = milestones.length
		? `<h2 id="milestones">Milestones</h2><p>Select a milestone to see contributions grouped by project.</p>
${graph('milestone-chain', 'Milestone sequence', milestoneNodes(milestones, deliveries))}`
		: '';
	const diagrams = `${milestoneGraph}
<h2 id="projects">Projects by initiative level</h2>
${projects.length ? graph('project-map', 'Project dependencies', projectsByLevel(projects)) : '<p>No projects registered.</p>'}`;
	const milestoneDetails = milestones.map((milestone) => {
		const members = deliveries.filter((delivery) =>
			deliveryMilestones(delivery).includes(milestone.id),
		);
		const projectGroups = projects
			.map((project) => {
				const projectMembers = project.deliveries.filter((delivery) =>
					deliveryMilestones(delivery).includes(milestone.id),
				);
				return projectMembers.length
					? deliveryGroup({ title: project.title, href: project.href, deliveries: projectMembers })
					: '';
			})
			.join('\n');
		return overviewDetails(
			milestoneNode(milestone.id),
			`${milestone.id} · ${milestone.title}`,
			`
<p>${escapeHtml(milestone.summary)}</p><div class="ex-badge-row">${groupStatusBadge(members)} ${deliveryProgress(members)}</div>
${projectGroups || '<p>No projects contribute to this milestone.</p>'}
${milestone.href ? renderProjectOverviewLinks([{ href: milestone.href, title: 'Open Milestone Overview', icon: readerEntityVisuals.milestone.icon }], 'Milestone page') : ''}`,
		);
	});
	const projectDetails = projects.map((project) =>
		overviewDetails(
			project.id,
			project.title,
			`
<p>${escapeHtml(project.summary)}</p><div class="ex-badge-row">${groupStatusBadge(project.deliveries)} ${deliveryProgress(project.deliveries)}</div>
${milestones
	.map((milestone) => {
		const members = project.deliveries.filter((delivery) =>
			deliveryMilestones(delivery).includes(milestone.id),
		);
		return members.length
			? deliveryGroup({ title: `${milestone.id} · ${milestone.title}`, deliveries: members })
			: '';
	})
	.join('\n')}
${
	project.deliveries.some((delivery) => !deliveryMilestones(delivery).length)
		? deliveryGroup({
				title: 'No milestone assigned',
				deliveries: project.deliveries.filter((delivery) => !deliveryMilestones(delivery).length),
			})
		: ''
}
<footer>${readerLink(project.href, 'Open project overview')}</footer>`,
		),
	);
	return `
${overviewStatus(deliveries)}
${overviewTabs('Initiative overview', diagrams, `<section label="Projects Directory" icon="${readerMetadataIcons.project}"><h2 id="project-directory">Projects directory</h2>${directory}</section>`)}
${context ?? ''}
${renderOverviewPendingDecisions(decisions, 'pending-decisions', decisionsHref)}
${renderOverviewWorkLogs(workLogs, workLogsHref)}
<div hidden>${[...milestoneDetails, ...projectDetails].join('\n')}</div>`;
}

interface ProjectDecisionLink {
	readonly title: string;
	readonly href?: string;
	readonly status: 'Open' | 'Needs review';
	readonly scopeChips?: readonly ReaderMetadataChip[];
}

export function renderOverviewPendingDecisions(
	decisions: readonly ProjectDecisionLink[],
	headingId = 'decisions',
	directoryHref?: string,
): string {
	return `<h2 id="${escapeHtml(headingId)}">Pending decisions</h2>
${readerTable({
	columns: [readerColumns.status, readerColumns.projects, readerColumns.decision],
	rows: decisions.map(({ status, href, title, scopeChips }) => [
		statusBadge(status, status === 'Open' ? 'question' : 'note'),
		readerMetadataChips(
			(scopeChips ?? []).filter((chip) => chip.icon === readerMetadataIcons.project),
			'Not recorded',
		),
		readerDecisionLink(href, title) +
			readerMetadataChips(
				(scopeChips ?? []).filter((chip) => chip.icon !== readerMetadataIcons.project),
				'',
			),
	]),
	rowHeading: 2,
	empty:
		headingId === 'decisions'
			? 'No decisions need your attention for this project.'
			: 'No pending decisions.',
	id: 'pending-decisions-table',
})}
${directoryHref ? renderProjectOverviewLinks([{ href: directoryHref, title: 'Open Decisions Directory', icon: readerEntityVisuals.decision.icon }], 'Related decisions') : ''}`;
}

export { renderProjectOverviewLinks } from './markup.ts';

interface OverviewWorkLog {
	readonly href: string;
	readonly title: string;
	readonly date: string;
	readonly scopeChips?: readonly ReaderMetadataChip[];
}

export function renderOverviewWorkLogs(
	workLogs: readonly OverviewWorkLog[],
	directoryHref?: string,
): string {
	return `<h2 id="work-logs">Work logs</h2>
${readerTable({
	columns: [readerColumns.workLog, readerColumns.date],
	rows: workLogs
		.toSorted((left, right) => right.date.localeCompare(left.date))
		.map(({ href, title, date, scopeChips }) => [
			readerLink(href, title) + readerMetadataChips(scopeChips ?? [], ''),
			`<time datetime="${escapeHtml(date)}">${escapeHtml(date)}</time>`,
		]),
	rowHeading: 0,
	empty: 'No work logs registered.',
})}
${directoryHref ? renderProjectOverviewLinks([{ href: directoryHref, title: 'Open Work Log Directory', icon: readerEntityVisuals.workLog.icon }], 'Related work logs') : ''}`;
}

interface OverviewStatus {
	readonly accepted: number;
	readonly total: number;
	readonly includeLater?: boolean;
	readonly id?: string;
}

export function renderOverviewStatus({
	accepted,
	total,
	includeLater,
	id,
}: OverviewStatus): string {
	const key = [
		deliverableStatus.planned,
		deliverableStatus['implementation-in-progress'],
		deliverableStatus['dependency-blocked'],
		deliverableStatus.accepted,
	];
	return `<div${id ? ` id="${escapeHtml(id)}"` : ''} class="ex-project-overview-status">
<strong>Core deliveries</strong>
<div class="ex-badge-row">${progressCount('Core deliveries accepted', accepted, total)}</div>
<strong>Status key</strong>
<div class="ex-badge-row">${key.map(({ label, tone }) => statusBadge(label, tone)).join(' ')}${includeLater ? ' <ex-badge>Later</ex-badge>' : ''}</div>
</div>`;
}

function overviewStatus(deliveries: readonly OverviewDelivery[], project = false): string {
	return renderOverviewStatus({
		accepted: deliveries.filter(({ record }) => record.state === 'accepted').length,
		total: deliveries.length,
		...(project ? { includeLater: true, id: 'delivery-progress' } : {}),
	});
}

interface ProjectOverview {
	readonly project: OverviewProject;
	readonly milestones: readonly OverviewMilestone[];
	readonly deliveries: readonly OverviewDelivery[];
	readonly decisions: readonly ProjectDecisionLink[];
	readonly context?: string;
	readonly decisionsHref?: string;
	readonly workLogsHref?: string;
}

export function renderProjectOverview({
	project,
	milestones,
	deliveries,
	decisions,
	context,
	decisionsHref,
}: ProjectOverview): string {
	const byId = new Map(deliveries.map((delivery) => [delivery.record.id, delivery]));
	const findDelivery = (id: string): OverviewDelivery => {
		const delivery = byId.get(id);
		if (!delivery) throw new Error(`${project.id}: unknown prerequisite ${id}`);
		return delivery;
	};
	const getPrerequisites = (delivery: OverviewDelivery): readonly OverviewDelivery[] =>
		delivery.record.blockedBy
			.filter((id) => !delivery.laterPrerequisites?.some((later) => later.id === id))
			.map(findDelivery);
	const members = project.deliveries;
	const projectMilestones = milestones.filter((milestone) =>
		members.some((delivery) => deliveryMilestones(delivery).includes(milestone.id)),
	);
	const memberIds = new Set(members.map(({ record }) => record.id));
	const external = [
		...new Map(
			members.flatMap(getPrerequisites).map((delivery) => [delivery.record.id, delivery]),
		).values(),
	].filter(({ record }) => !memberIds.has(record.id));
	const later = uniqueLaterPrerequisites(members);
	const lines = [
		...later.flatMap((item) => laterNode(item)),
		...milestoneNodes(
			projectMilestones.map((milestone) => ({
				...milestone,
				after: (typeof milestone.after === 'string'
					? [milestone.after]
					: (milestone.after ?? [])
				).filter((after) => projectMilestones.some(({ id }) => id === after)),
			})),
			members,
		),
		...external.flatMap((delivery) => [
			`${delivery.node}(["${nodeLabel(deliveryTitle(delivery))}"])`,
			diagramStatus(delivery.node, deliverableStatus[delivery.record.state].tone),
		]),
		...members.flatMap((delivery) => [
			`${delivery.node}["${nodeLabel(deliveryTitle(delivery))}"]`,
			...deliveryMilestones(delivery).map(
				(milestone) => `${milestoneNode(milestone)} -.- ${delivery.node}`,
			),
			...getPrerequisites(delivery).map((need) => `${need.node} --> ${delivery.node}`),
			...(delivery.laterPrerequisites ?? []).map((need) => `${need.node} --> ${delivery.node}`),
			diagramStatus(delivery.node, deliverableStatus[delivery.record.state].tone),
		]),
	];
	const diagrams = `<h2 id="delivery-graph">Milestones and deliverables</h2>
<p>Hexagons show milestones. Dotted lines show membership. Arrows show dependencies. Select a deliverable to inspect its work and evidence.</p>
${members.length ? graph('delivery-diagram', `${project.title} milestones and deliverables`, lines) : '<p>No deliverables registered.</p>'}`;
	const directory = readerTable({
		columns: [
			readerColumns.deliverable,
			readerColumns.milestone,
			readerColumns.status,
			readerColumns.completedTasks,
		],
		rows: members.map((delivery) => [
			readerLink(deliveryHref(delivery), deliveryTitle(delivery)),
			escapeHtml(deliveryMilestones(delivery).join(', ') || 'None'),
			deliveryStatusCell(delivery),
			taskProgress(delivery),
		]),
		rowHeading: 0,
		empty: 'No deliverables registered.',
		id: 'directory-table',
	});
	const milestoneDetails = projectMilestones.map((milestone) =>
		overviewDetails(
			milestoneNode(milestone.id),
			`${milestone.id} · ${milestone.title}`,
			deliveryGroup({
				title: project.title,
				deliveries: members.filter((delivery) =>
					deliveryMilestones(delivery).includes(milestone.id),
				),
			}),
		),
	);
	return `
${overviewStatus(members, true)}
${overviewTabs('Project overview', diagrams, `<section label="Deliverables Directory" icon="${readerEntityVisuals.deliverable.icon}"><h2 id="deliverables">Deliverables directory</h2>${directory}</section>`)}
${context ?? ''}
${renderOverviewPendingDecisions(decisions, 'decisions', decisionsHref)}
<div hidden>
${milestoneDetails.join('\n')}
${[...members, ...external].map((delivery) => deliveryDetails({ delivery, prerequisites: getPrerequisites(delivery) })).join('\n')}${later.map(laterDetails).join('\n')}
</div>`;
}

interface MilestoneOverview {
	readonly milestone: OverviewMilestone;
	readonly projects: readonly OverviewProject[];
	readonly decisions: readonly ProjectDecisionLink[];
	readonly workLogs: readonly OverviewWorkLog[];
	readonly context?: string;
	readonly decisionsHref?: string;
	readonly workLogsHref?: string;
}

function uniqueLaterPrerequisites(
	deliveries: readonly OverviewDelivery[],
): OverviewLaterPrerequisite[] {
	return [
		...new Map(
			deliveries
				.flatMap((delivery) => delivery.laterPrerequisites ?? [])
				.map((item) => [item.id, item]),
		).values(),
	];
}
function laterNode(item: OverviewLaterPrerequisite, lineLimit?: number): string[] {
	return [
		`${item.node}(["${scopedGraphLabel(item.title, lineLimit)}"])`,
		diagramStatus(item.node, 'planned'),
	];
}
function laterDetails(item: OverviewLaterPrerequisite): string {
	return overviewDetails(
		item.node,
		item.title,
		`${statusBadge('Later', 'planned')}<p>This prerequisite has no active core delivery plan.</p>${item.href ? readerLink(item.href, 'Open project overview') : ''}`,
	);
}

function scopedGraphLabel(value: string, lineLimit = 42): string {
	const words = nodeLabel(value).split(' ');
	const lines: string[] = [];
	let line = '';
	for (const word of words) {
		if (line && line.length + word.length + 1 > lineLimit) {
			lines.push(line);
			line = word;
		} else line = line ? `${line} ${word}` : word;
	}
	if (line) lines.push(line);
	return lines.join('<br/>');
}

function scopedDeliveryNode(
	delivery: OverviewDelivery,
	inside: boolean,
	lineLimit?: number,
): string[] {
	const label = scopedGraphLabel(deliveryTitle(delivery), lineLimit);
	return [
		inside ? `${delivery.node}["${label}"]` : `${delivery.node}(["${label}"])`,
		diagramStatus(delivery.node, deliverableStatus[delivery.record.state].tone),
	];
}

export function renderMilestoneOverview({
	milestone,
	projects,
	decisions,
	workLogs,
	context,
	decisionsHref,
	workLogsHref,
}: MilestoneOverview): string {
	const deliveries = projects.flatMap((project) => project.deliveries);
	const byId = new Map(deliveries.map((delivery) => [delivery.record.id, delivery]));
	const groups = projects.flatMap((project) => {
		const members = project.deliveries.filter((delivery) =>
			deliveryMilestones(delivery).includes(milestone.id),
		);
		return members.length ? [{ project, members }] : [];
	});
	const members = groups.flatMap((group) => group.members);
	const memberIds = new Set(members.map((delivery) => delivery.record.id));
	const prerequisites = (delivery: OverviewDelivery): OverviewDelivery[] =>
		delivery.record.blockedBy
			.filter((id) => !delivery.laterPrerequisites?.some((later) => later.id === id))
			.map((id) => {
				const prerequisite = byId.get(id);
				if (!prerequisite) throw new Error(`Unknown prerequisite ${id} for ${delivery.record.id}.`);
				return prerequisite;
			});
	function externalPrerequisites(
		selected: readonly OverviewDelivery[],
		ids: ReadonlySet<string>,
	): OverviewDelivery[] {
		return [
			...new Map(
				selected
					.flatMap(prerequisites)
					.filter((delivery) => !ids.has(delivery.record.id))
					.map((delivery) => [delivery.record.id, delivery]),
			).values(),
		];
	}
	function edges(selected: readonly OverviewDelivery[]): string[] {
		return selected.flatMap((delivery) =>
			[...prerequisites(delivery), ...(delivery.laterPrerequisites ?? [])].map(
				(need) => `${need.node} --> ${delivery.node}`,
			),
		);
	}
	const external = externalPrerequisites(members, memberIds);
	const later = uniqueLaterPrerequisites(members);
	const lines = [
		...later.flatMap((item) => laterNode(item)),
		...groups.flatMap(({ project, members: groupMembers }) => [
			`subgraph ${project.id}["${nodeLabel(project.title)}"]`,
			...groupMembers.flatMap((delivery) => scopedDeliveryNode(delivery, true)),
			'end',
		]),
		...external.flatMap((delivery) => scopedDeliveryNode(delivery, false)),
		...edges(members),
	];
	const projectLabelWidth = 27;
	const projectGraphs = groups.map(({ project, members: groupMembers }) => {
		const ids = new Set(groupMembers.map(({ record }) => record.id));
		const projectLines = [
			...uniqueLaterPrerequisites(groupMembers).flatMap((item) =>
				laterNode(item, projectLabelWidth),
			),
			...groupMembers.flatMap((delivery) => scopedDeliveryNode(delivery, true, projectLabelWidth)),
			...externalPrerequisites(groupMembers, ids).flatMap((delivery) =>
				scopedDeliveryNode(delivery, false, projectLabelWidth),
			),
			...edges(groupMembers),
		];
		return `<details class="ex-milestone-project-diagram">
<summary>${escapeHtml(project.title)} · ${groupMembers.length} ${groupMembers.length === 1 ? 'deliverable' : 'deliverables'}</summary>
${graph(`delivery-diagram-${project.id}`, `${project.title} dependencies in ${milestone.id}`, projectLines, { direction: 'TD', milestone: true })}
</details>`;
	});
	const diagrams = `<h2 id="delivery-graph">Deliverables by project</h2>${
		members.length
			? `<p>Open a project to inspect its dependencies. Rounded nodes belong outside that project’s milestone work. Select a deliverable to see its details.</p>${projectGraphs.join('\n')}`
			: '<p>No deliverables registered for this milestone.</p>'
	}`;
	const fullGraph = members.length
		? `<section label="Full graph" icon="path"><h2 id="full-delivery-graph">Milestone dependencies across projects</h2><p>Rounded nodes are prerequisites outside this milestone. Use fullscreen to inspect the complete graph.</p>${graph('delivery-diagram', `${milestone.title} delivery dependencies`, lines, { direction: 'LR', milestone: true })}</section>`
		: '';
	const directory = `<section label="Deliverables Directory" icon="${readerEntityVisuals.deliverable.icon}"><h2 id="deliverables">Deliverables directory</h2>${groups.length ? groups.map(({ project, members: groupMembers }) => deliveryGroup({ title: project.title, href: project.href, deliveries: groupMembers })).join('\n') : '<p>No projects contribute to this milestone.</p>'}</section>`;
	return `${overviewStatus(members, true)}\n${overviewTabs('Milestone overview', diagrams, directory, fullGraph)}\n${context ?? ''}\n${renderOverviewPendingDecisions(decisions, 'pending-decisions', decisionsHref)}\n${renderOverviewWorkLogs(workLogs, workLogsHref)}\n<div hidden>${[...members, ...external].map((delivery) => deliveryDetails({ delivery, prerequisites: prerequisites(delivery) })).join('\n')}${later.map(laterDetails).join('\n')}</div>`;
}
