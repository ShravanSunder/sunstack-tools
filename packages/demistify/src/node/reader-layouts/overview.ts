import { deliverableStatus } from '../../core/deliverable-status.ts';
import { escapeHtml } from '../../core/html-text.ts';
import {
	deliveryStatusCell,
	deliveryDetails,
	deliveryGroup,
	deliveryHref,
	deliveryProgress,
	deliveryTitle,
	taskProgress,
	type OverviewDelivery,
} from './delivery.ts';
import { overviewDetails, progressCount, readerLink, readerTable, statusBadge } from './markup.ts';

export interface OverviewMilestone {
	readonly id: string;
	readonly title: string;
	readonly summary: string;
	readonly after?: string;
}

export interface OverviewProject {
	readonly id: string;
	readonly level: number;
	readonly title: string;
	readonly href: string;
	readonly summary: string;
	readonly after?: string;
	readonly deliveries: readonly OverviewDelivery[];
}

interface InitiativeOverview {
	readonly milestones: readonly OverviewMilestone[];
	readonly projects: readonly OverviewProject[];
	readonly decisions: readonly {
		readonly href: string;
		readonly title: string;
		readonly status: string;
	}[];
	readonly workLogs: readonly { readonly href: string; readonly title: string }[];
}

function nodeLabel(value: string): string {
	return escapeHtml(value).replace(/\s+/gu, ' ');
}

function graph(id: string, label: string, lines: readonly string[]): string {
	return `<ex-mermaid id="${id}" label="${escapeHtml(label)}"><script type="text/plain">
flowchart LR
${lines.join('\n')}
</script></ex-mermaid>`;
}

function milestoneNodes(milestones: readonly OverviewMilestone[]): string[] {
	return milestones.flatMap((milestone) => [
		`${milestone.id}{{"${nodeLabel(`${milestone.id} · ${milestone.title}`)}"}}`,
		...(milestone.after ? [`${milestone.after} --> ${milestone.id}`] : []),
	]);
}

function groupStatus(deliveries: readonly OverviewDelivery[]): string {
	const states = deliveries.map(({ record }) => deliverableStatus[record.state].tone);
	if (states.length && states.every((state) => state === 'done'))
		return statusBadge('Done', 'done');
	if (states.includes('note')) return statusBadge('In progress', 'note');
	if (states.includes('risk')) return statusBadge('Blocked', 'risk');
	return statusBadge('Not started', 'planned');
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
		if (project.after) lines.push(`${project.after} --> ${project.id}`);
	return lines;
}

function diagramStatus(delivery: OverviewDelivery): string {
	const tone = deliverableStatus[delivery.record.state].tone;
	return tone === 'note' ? 'current' : tone;
}

function overviewTabs(label: string, diagrams: string, directory: string): string {
	return `<ex-tabs label="${label}" data-width="canvas">
<section label="Diagrams" icon="stack">${diagrams}</section>
${directory}
</ex-tabs>`;
}

export function renderInitiativeOverview({
	milestones,
	projects,
	decisions,
	workLogs,
}: InitiativeOverview): string {
	const deliveries = projects.flatMap((project) => project.deliveries);
	const directory = readerTable({
		columns: ['Project', 'Milestones', 'Status', 'Accepted'],
		rows: projects.map((project) => [
			readerLink(project.href, project.title),
			escapeHtml(
				[...new Set(project.deliveries.map((delivery) => delivery.milestone))].join(', ') || 'None',
			),
			groupStatus(project.deliveries),
			deliveryProgress(project.deliveries),
		]),
		rowHeading: 0,
		empty: 'No projects registered.',
		id: 'project-directory-table',
	});
	const diagrams = `<h2 id="milestones">Milestones</h2><p>Select a milestone to see contributions grouped by project.</p>
${graph('milestone-chain', 'Milestone sequence', milestoneNodes(milestones))}
<h2 id="projects">Projects by initiative level</h2>
${graph('project-map', 'Project dependencies', projectsByLevel(projects))}`;
	const milestoneDetails = milestones.map((milestone) => {
		const members = deliveries.filter((delivery) => delivery.milestone === milestone.id);
		const projectGroups = projects
			.map((project) => {
				const projectMembers = project.deliveries.filter(
					(delivery) => delivery.milestone === milestone.id,
				);
				return projectMembers.length
					? deliveryGroup({ title: project.title, href: project.href, deliveries: projectMembers })
					: '';
			})
			.join('\n');
		return overviewDetails(
			milestone.id,
			`${milestone.id} · ${milestone.title}`,
			`
<p>${escapeHtml(milestone.summary)}</p><div class="ex-badge-row">${groupStatus(members)} ${deliveryProgress(members)}</div>
${projectGroups || '<p>No projects contribute to this milestone.</p>'}`,
		);
	});
	const projectDetails = projects.map((project) =>
		overviewDetails(
			project.id,
			project.title,
			`
<p>${escapeHtml(project.summary)}</p><div class="ex-badge-row">${groupStatus(project.deliveries)} ${deliveryProgress(project.deliveries)}</div>
${milestones
	.map((milestone) => {
		const members = project.deliveries.filter((delivery) => delivery.milestone === milestone.id);
		return members.length
			? deliveryGroup({ title: `${milestone.id} · ${milestone.title}`, deliveries: members })
			: '';
	})
	.join('\n')}
<footer>${readerLink(project.href, 'Open project overview')}</footer>`,
		),
	);
	return `
${overviewStatus(deliveries)}
${overviewTabs('Initiative overview', diagrams, `<section label="Projects Directory" icon="folder"><h2 id="project-directory">Projects directory</h2>${directory}</section>`)}
<h2 id="pending-decisions">Pending decisions</h2>
${readerTable({ columns: ['Status', 'Decision'], rows: decisions.map((decision) => [escapeHtml(decision.status), readerLink(decision.href, decision.title)]), rowHeading: 1, empty: 'No pending decisions.' })}
<h2 id="work-logs">Work logs</h2>
${readerTable({ columns: ['Work log'], rows: workLogs.map((log) => [readerLink(log.href, log.title)]), rowHeading: 0, empty: 'No work logs registered.' })}
<div hidden>${[...milestoneDetails, ...projectDetails].join('\n')}</div>`;
}

interface ProjectDecisionLink {
	readonly title: string;
	readonly href: string;
	readonly status: 'Open' | 'Needs review';
}

export function renderProjectOverviewLinks(
	links: readonly { readonly href: string; readonly title: string }[],
): string {
	if (!links.length) return '';
	return `<nav class="ex-project-links" aria-label="Related project pages">
${links.map(({ href, title }) => readerLink(href, title)).join('\n')}
</nav>`;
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
<div class="ex-badge-row"><strong>Core deliveries</strong> ${progressCount('Core deliveries accepted', accepted, total)}</div>
<div class="ex-badge-row"><strong>Status key</strong> ${key.map(({ label, tone }) => statusBadge(label, tone)).join(' ')}${includeLater ? ' <ex-badge>Later</ex-badge>' : ''}</div>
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
}

export function renderProjectOverview({
	project,
	milestones,
	deliveries,
	decisions,
}: ProjectOverview): string {
	const byId = new Map(deliveries.map((delivery) => [delivery.record.id, delivery]));
	const findDelivery = (id: string): OverviewDelivery => {
		const delivery = byId.get(id);
		if (!delivery) throw new Error(`${project.id}: unknown prerequisite ${id}`);
		return delivery;
	};
	const getPrerequisites = ({ record }: OverviewDelivery): readonly OverviewDelivery[] =>
		record.blockedBy.map(findDelivery);
	const members = project.deliveries;
	const projectMilestones = milestones.filter((milestone) =>
		members.some((delivery) => delivery.milestone === milestone.id),
	);
	const external = [...new Set(members.flatMap(getPrerequisites))].filter(
		(delivery) => !members.includes(delivery),
	);
	const lines = [
		...milestoneNodes(
			projectMilestones.map((milestone) =>
				projectMilestones.some(({ id }) => id === milestone.after)
					? milestone
					: { id: milestone.id, title: milestone.title, summary: milestone.summary },
			),
		),
		...external.flatMap((delivery) => [
			`${delivery.node}(["${nodeLabel(deliveryTitle(delivery))}"])`,
			`class ${delivery.node} ${diagramStatus(delivery)}`,
		]),
		...members.flatMap((delivery) => [
			`${delivery.node}["${nodeLabel(deliveryTitle(delivery))}"]`,
			`${delivery.milestone} -.- ${delivery.node}`,
			...getPrerequisites(delivery).map((need) => `${need.node} --> ${delivery.node}`),
			`class ${delivery.node} ${diagramStatus(delivery)}`,
		]),
		'classDef done fill:var(--tone-added-surface),stroke:var(--tone-added)',
		'classDef current fill:var(--tone-note-surface),stroke:var(--tone-note)',
		'classDef risk fill:var(--tone-risk-surface),stroke:var(--tone-risk)',
		'classDef planned fill:var(--tone-planned-surface),stroke:var(--tone-planned)',
	];
	const diagrams = `<h2 id="delivery-graph">Milestones and deliverables</h2>
<p>Hexagons show milestones. Dotted lines show membership. Arrows show dependencies. Select a deliverable to inspect its work and evidence.</p>
${graph('delivery-diagram', `${project.title} milestones and deliverables`, lines)}`;
	const directory = readerTable({
		columns: ['Deliverable', 'Milestone', 'Status', 'Tasks completed'],
		rows: members.map((delivery) => [
			readerLink(deliveryHref(delivery), deliveryTitle(delivery)),
			escapeHtml(delivery.milestone),
			deliveryStatusCell(delivery),
			taskProgress(delivery),
		]),
		rowHeading: 0,
		empty: 'No deliverables registered.',
		id: 'directory-table',
	});
	const milestoneDetails = projectMilestones.map((milestone) =>
		overviewDetails(
			milestone.id,
			`${milestone.id} · ${milestone.title}`,
			deliveryGroup({
				title: project.title,
				deliveries: members.filter((delivery) => delivery.milestone === milestone.id),
			}),
		),
	);
	return `
${overviewStatus(members, true)}
${overviewTabs('Project overview', diagrams, `<section label="Deliverables Directory" icon="folder"><h2 id="deliverables">Deliverables directory</h2>${directory}</section>`)}
<h2 id="decisions">Pending decisions</h2>
${readerTable({
	columns: ['Status', 'Decision'],
	rows: decisions.map(({ status, href, title }) => [
		statusBadge(status, status === 'Open' ? 'question' : 'note'),
		readerLink(href, title),
	]),
	rowHeading: 1,
	empty: 'No decisions need your attention for this project.',
})}
<div hidden>
${milestoneDetails.join('\n')}
${[...members, ...external].map((delivery) => deliveryDetails({ delivery, prerequisites: getPrerequisites(delivery) })).join('\n')}
</div>`;
}
