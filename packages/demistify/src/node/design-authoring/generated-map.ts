import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

import typescript from 'typescript';

import { readerEntityVisuals } from '../../core/icons.ts';
import type { InitiativeView, ProjectRecord } from '../../core/initiative-view.ts';
import { deliveryMapGroups } from '../../core/map-kind.ts';
import { milestoneRecordsSchema, type MilestoneRecord } from '../../core/scoped-reader-view.ts';
import type { NavigationTarget, SharedMapNode } from '../../core/shared-navigation.ts';
import type { NavigationRegistry } from './design-navigation.ts';
import { readLiteral } from './read-design.ts';

export async function readMapMilestones(
	root: string,
	read: (file: string) => Promise<string>,
): Promise<readonly MilestoneRecord[]> {
	const file = join(root, 'milestones.ts');
	const text = await read(file).catch((error: unknown): string | undefined => {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
		throw error;
	});
	if (text === undefined) return [];
	const source = typescript.createSourceFile(file, text, typescript.ScriptTarget.ES2022, true);
	for (const statement of source.statements) {
		if (typescript.isExportAssignment(statement) && !statement.isExportEquals)
			return milestoneRecordsSchema.parse(readLiteral(statement.expression, source));
		if (!typescript.isVariableStatement(statement)) continue;
		const declaration = statement.declarationList.declarations.find(
			(item) => typescript.isIdentifier(item.name) && item.name.text === 'milestones',
		);
		if (declaration?.initializer)
			return milestoneRecordsSchema.parse(readLiteral(declaration.initializer, source));
	}
	throw new Error(`${file}: declare a literal milestones array.`);
}

interface MapInputs {
	readonly root: string;
	readonly registry: NavigationRegistry;
	readonly view: InitiativeView;
	readonly milestones: readonly MilestoneRecord[];
	readonly homeFragments: ReadonlySet<string>;
	readonly guides: ReadonlyMap<string, readonly SharedMapNode[]>;
}
type MapNode = SharedMapNode & {
	readonly id: string;
	readonly kind: NonNullable<SharedMapNode['kind']>;
};
type Destination = { readonly page: string; readonly fragment?: string | undefined };

const typeIcons = {
	need: readerEntityVisuals.requirements.icon,
	rule: readerEntityVisuals.specification.icon,
	realization: readerEntityVisuals.program.icon,
	'planned-check': readerEntityVisuals.verification.icon,
	choice: readerEntityVisuals.decision.icon,
	ruling: readerEntityVisuals.decision.icon,
	assumption: 'key',
} as const satisfies Record<ProjectRecord['kind'], SharedMapNode['icon']>;

const recordKinds = {
	need: 'need',
	rule: 'rule',
	realization: 'realization',
	'planned-check': 'check',
	choice: 'decision',
	ruling: 'decision',
	assumption: 'assumption',
} as const satisfies Record<ProjectRecord['kind'], MapNode['kind']>;

function group(
	id: string,
	title: string,
	children: readonly SharedMapNode[],
	icon: SharedMapNode['icon'] = 'folder',
): MapNode[] {
	return children.length
		? [
				{
					id: `group:${id}`,
					kind: 'group',
					title,
					count: children.length,
					icon,
					children: [...children],
				},
			]
		: [];
}

function deliveryGroup(
	deliverableId: string,
	key: keyof typeof deliveryMapGroups,
	children: readonly SharedMapNode[],
): MapNode[] {
	const { title, icon } = deliveryMapGroups[key];
	return group(`${deliverableId}:${key}`, title, children, icon);
}

function status(state: string): SharedMapNode['status'] {
	if (state === 'later') return undefined;
	if (state === 'accepted') return 'Done';
	if (state.endsWith('-blocked') || state === 'verification-failed') return 'Blocked';
	return state === 'planned' ? 'Not started' : 'In progress';
}

function reference(parent: string, original: MapNode): MapNode {
	return {
		...original,
		id: `ref:${parent}:${original.id}`,
		ref: original.id,
		children: [],
	};
}

function guideNodes(nodes: readonly SharedMapNode[], parent: string): MapNode[] {
	const occurrences = new Map<string, number>();
	return nodes.map((node) => {
		const signature = JSON.stringify([
			node.title,
			node.description,
			node.target?.page,
			node.target?.fragment,
		]);
		const hash = createHash('sha256').update(signature).digest('hex').slice(0, 20);
		const count = (occurrences.get(hash) ?? 0) + 1;
		occurrences.set(hash, count);
		const id = `guide:${parent}:${hash}${count > 1 ? `:${count}` : ''}`;
		return { ...node, id, kind: 'guide', children: guideNodes(node.children, id) };
	});
}

export function buildGeneratedMap({
	root,
	registry,
	view,
	milestones,
	homeFragments,
	guides,
}: MapInputs): SharedMapNode[] {
	const home = registry.values().next().value;
	if (!home) return [];
	const records = new Map(view.records.map((record) => [record.id, record]));
	const deliverables = Object.values(view.deliverables);
	const mapDeliverables = new Map<string, MapNode>();

	function target(destination: Destination | undefined): NavigationTarget | undefined {
		if (!destination) return undefined;
		const page = registry.get(resolve(root, decodeURIComponent(destination.page)));
		return page ? { page: page.id, fragment: destination.fragment } : undefined;
	}

	function mapRecord(
		parent: string,
		link: {
			readonly id: string;
			readonly label: string;
			readonly destination?: Destination | undefined;
		},
	): MapNode[] {
		const record = records.get(link.id);
		if (!record) return [];
		return [
			{
				id: `record:${parent}:${link.id}`,
				kind: recordKinds[record.kind],
				title: link.label,
				searchContext: record.statement ?? record.question,
				icon: typeIcons[record.kind],
				target: target(link.destination ?? record.destination),
				children: [],
			},
		];
	}

	for (const deliverable of deliverables) {
		const id = `deliverable:${deliverable.id}`;
		const node: MapNode = {
			id,
			kind: 'deliverable',
			title: `${deliverable.id.split('/')[1]} · ${deliverable.title}`,
			icon: readerEntityVisuals.deliverable.icon,
			status: status(deliverable.state),
			target: deliverable.kind === 'core' ? target(deliverable.links.plan) : undefined,
			children: [],
		};
		mapDeliverables.set(deliverable.id, node);
	}

	const milestoneNodes: MapNode[] = milestones.map((milestone) => {
		const id = `milestone:${milestone.id}`;
		const fragment = `ms_${milestone.id}`;
		const node: MapNode = {
			id,
			kind: 'milestone',
			title: milestone.title,
			icon: readerEntityVisuals.milestone.icon,
			target: milestone.overview
				? target({ page: milestone.overview })
				: { page: home.id, ...(homeFragments.has(fragment) && { fragment }) },
			children: [],
		};
		for (const deliverableId of new Set(milestone.core)) {
			const full = mapDeliverables.get(deliverableId);
			if (!full)
				throw new Error(
					`Milestone ${milestone.id} references unknown deliverable ${deliverableId}.`,
				);
			node.children.push(reference(id, full));
		}
		return node;
	});

	for (const deliverable of deliverables) {
		if (deliverable.kind !== 'core') continue;
		const full = mapDeliverables.get(deliverable.id);
		if (!full) continue;
		const { id } = full;
		const { links } = deliverable;
		const needs = new Set(
			links.rules.flatMap(({ id: ruleId }) =>
				(records.get(ruleId)?.relationships ?? []).flatMap(({ relation, targetId }) =>
					relation === 'serves' ? [targetId] : [],
				),
			),
		);
		full.children.push(
			...deliveryGroup(
				id,
				'needs',
				[...needs].flatMap((need) =>
					mapRecord(id, { id: need, label: records.get(need)?.title ?? need }),
				),
			),
			...deliveryGroup(
				id,
				'rules',
				links.rules.flatMap((link) => mapRecord(id, link)),
			),
			...deliveryGroup(
				id,
				'realizations',
				links.designItems.flatMap((link) => mapRecord(id, link)),
			),
			...deliveryGroup(
				id,
				'checks',
				links.verificationChecks.flatMap((link) => mapRecord(id, link)),
			),
			...deliveryGroup(
				id,
				'governance',
				links.governingItems.flatMap((link) => mapRecord(id, link)),
			),
		);
	}

	const projects: SharedMapNode[] = view.order.flatMap((name) => {
		const project = view.projects[name];
		if (!project) return [];
		return [
			{
				id: `project:${name}`,
				kind: 'project',
				title: project.title ?? name,
				searchContext: project.achieves,
				icon: readerEntityVisuals.project.icon,
				status: status(project.state),
				target: project.firstPage ? target({ page: project.firstPage }) : undefined,
				children: [...mapDeliverables].flatMap(([id, node]) =>
					id.startsWith(`${name}/`) ? [node] : [],
				),
			},
		];
	});
	return [
		{
			id: 'initiative',
			kind: 'initiative',
			title: home.title,
			icon: readerEntityVisuals.initiative.icon,
			target: { page: home.id },
			children: [
				...group('milestones', 'Milestones', milestoneNodes, readerEntityVisuals.milestone.icon),
				...group('projects', 'Projects', projects, readerEntityVisuals.project.icon),
				...group(
					'guides',
					'Guides',
					view.order.flatMap((project) =>
						group(
							`guides:${project}`,
							view.projects[project]?.title ?? project,
							guideNodes(guides.get(project) ?? [], project),
						),
					),
				),
			],
		},
	];
}
