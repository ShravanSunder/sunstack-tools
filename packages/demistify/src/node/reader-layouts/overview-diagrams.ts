import { deliverableStatus } from '../../core/deliverable-status.ts';
import {
	deliveryTitle,
	type OverviewDelivery,
	type OverviewLaterPrerequisite,
} from '../../core/delivery-markup.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { overviewDetails, readerLink, statusBadge } from '../../core/reader-markup.ts';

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

export type DeliveryStatus = (typeof deliverableStatus)[keyof typeof deliverableStatus];

const diagramStatusStyles = [
	'classDef done fill:var(--tone-added-surface),stroke:var(--tone-added)',
	'classDef current fill:var(--tone-note-surface),stroke:var(--accent)',
	'classDef risk fill:var(--tone-risk-surface),stroke:var(--tone-risk)',
	'classDef planned fill:var(--surface-content),stroke:var(--ink-soft)',
];

export function nodeLabel(value: string): string {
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

export function diagramStatus(node: string, tone: DeliveryStatus['tone']): string {
	return `class ${node} ${tone === 'note' ? 'current' : tone}`;
}

export function graph(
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

export function deliveryMilestones({ milestone }: OverviewDelivery): readonly string[] {
	return typeof milestone === 'string' ? [milestone] : milestone;
}

export function milestoneNode(id: string): string {
	// Keep the numbered milestones' existing links and drawer IDs.
	return /^M[0-9]+$/u.test(id)
		? id
		: `milestone_${id.replace(/[^a-z0-9]/giu, (character) => `_${character.codePointAt(0)?.toString(16)}_`)}`;
}

export function groupedDeliveryStatus(deliveries: readonly OverviewDelivery[]): DeliveryStatus {
	const states = deliveries.map(({ record }) => deliverableStatus[record.state].tone);
	if (states.length && states.every((state) => state === 'done')) return deliverableStatus.accepted;
	if (states.includes('note')) return deliverableStatus['implementation-in-progress'];
	if (states.includes('risk')) return deliverableStatus['dependency-blocked'];
	if (states.includes('done')) return deliverableStatus['implementation-in-progress'];
	return deliverableStatus.planned;
}

export function groupStatusBadge(deliveries: readonly OverviewDelivery[]): string {
	const { label, tone } = groupedDeliveryStatus(deliveries);
	return statusBadge(label, tone);
}

export function milestoneNodes(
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

export function projectsByLevel(projects: readonly OverviewProject[]): string[] {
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

export function uniqueLaterPrerequisites(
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

export function scopedGraphLabel(value: string, lineLimit = 42): string {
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

export function laterNode(item: OverviewLaterPrerequisite, lineLimit?: number): string[] {
	return [
		`${item.node}(["${scopedGraphLabel(item.title, lineLimit)}"])`,
		diagramStatus(item.node, 'planned'),
	];
}

export function laterDetails(item: OverviewLaterPrerequisite): string {
	return overviewDetails(
		item.node,
		item.title,
		`${statusBadge('Later', 'planned')}<p>This prerequisite has no active core delivery plan.</p>${item.href ? readerLink(item.href, 'Open project overview') : ''}`,
	);
}

export function scopedDeliveryNode(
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
