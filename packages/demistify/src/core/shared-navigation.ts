import { z } from 'zod';

import { searchDestinationSchema } from './document-search.ts';
import { subjectIcons } from './subject-icons.ts';

const navigationId = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/);
const navigationPageId = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*(?:\/[A-Za-z][A-Za-z0-9-]*)?$/);
const navigationIcon = z.enum(subjectIcons);
export const navigationPageSchema = z.strictObject({
	id: navigationPageId,
	title: z.string().min(1),
	href: searchDestinationSchema.shape.href,
	icon: navigationIcon,
	parent: navigationPageId.optional(),
	kind: z
		.enum([
			'home',
			'overview',
			'requirements',
			'specification',
			'program-design',
			'verification-design',
			'decisions',
			'work-log',
			'page',
		])
		.optional(),
});

export const navigationTargetSchema = z.strictObject({
	page: navigationPageId,
	fragment: z.string().min(1).optional(),
});

export const mapKindSchema = z.enum([
	'initiative',
	'milestone',
	'project',
	'deliverable',
	'need',
	'rule',
	'realization',
	'check',
	'decision',
	'assumption',
	'issue',
	'group',
	'guide',
]);

export const sharedMapNodeSchema = z.strictObject({
	id: z.string().min(1).optional(),
	kind: mapKindSchema.optional(),
	ref: z.string().min(1).optional(),
	status: z.enum(['Not started', 'In progress', 'Blocked', 'Done']).optional(),
	title: z.string().min(1),
	description: z.string().min(1).optional(),
	searchContext: z.string().min(1).optional(),
	count: z.number().int().nonnegative().optional(),
	icon: navigationIcon,
	target: navigationTargetSchema.optional(),
	get children(): z.ZodDefault<z.ZodArray<typeof sharedMapNodeSchema>> {
		return z.array(sharedMapNodeSchema).default([]);
	},
});

export const sharedWalkthroughStepSchema = z.strictObject({
	target: navigationTargetSchema.optional(),
	narration: z.string().min(1),
	icon: navigationIcon.optional(),
});

export const sharedWalkthroughSchema = z.strictObject({
	id: navigationId,
	title: z.string().min(1),
	description: z.string().min(1),
	home: navigationPageId.optional(),
	steps: z.array(sharedWalkthroughStepSchema).min(1),
});

/** One source owns collection menus, semantic relationships and ordered explanatory paths. */
export const sharedNavigationSchema = z
	.strictObject({
		version: z.literal(1),
		pages: z.array(navigationPageSchema).min(1),
		map: z.array(sharedMapNodeSchema).default([]),
		walkthroughs: z.array(sharedWalkthroughSchema).default([]),
	})
	.superRefine((navigation, context): void => {
		const pageIds = new Set<string>();
		for (const page of navigation.pages) {
			if (pageIds.has(page.id))
				context.addIssue({ code: 'custom', message: `Duplicate page id: ${page.id}` });
			pageIds.add(page.id);
		}
		if (navigation.pages.some((page) => page.parent !== undefined || page.kind !== undefined)) {
			const roots = navigation.pages.filter((page) => page.parent === undefined);
			if (roots.length !== 1 || roots[0] !== navigation.pages[0]) {
				context.addIssue({
					code: 'custom',
					message: 'A page hierarchy must have exactly one root, listed first.',
					path: ['pages'],
				});
			}
			const parents = new Map(navigation.pages.map((page) => [page.id, page.parent]));
			const checked = new Set<string>();
			for (const page of navigation.pages) {
				if (page.parent !== undefined && !pageIds.has(page.parent)) {
					context.addIssue({
						code: 'custom',
						message: `Unknown page parent: ${page.parent} for ${page.id}`,
					});
				}
				const ancestors = new Set<string>();
				let current: string | undefined = page.id;
				while (current !== undefined && !checked.has(current)) {
					if (ancestors.has(current)) {
						context.addIssue({ code: 'custom', message: `Cycle in page hierarchy at: ${current}` });
						break;
					}
					ancestors.add(current);
					current = parents.get(current);
				}
				for (const ancestor of ancestors) checked.add(ancestor);
			}
		}
		const checkTarget = (target: z.infer<typeof navigationTargetSchema>): void => {
			if (!pageIds.has(target.page))
				context.addIssue({ code: 'custom', message: `Unknown page id: ${target.page}` });
		};
		const mapIds = new Map<string, SharedMapNode>();
		const references: SharedMapNode[] = [];
		const checkNode = (node: z.infer<typeof sharedMapNodeSchema>): void => {
			if (node.target) checkTarget(node.target);
			if (node.id) {
				if (mapIds.has(node.id))
					context.addIssue({ code: 'custom', message: `Duplicate Map node id: ${node.id}` });
				mapIds.set(node.id, node);
			}
			if (node.ref) references.push(node);
			for (const child of node.children) checkNode(child);
		};
		for (const node of navigation.map) checkNode(node);
		for (const node of references) {
			const target = node.ref && mapIds.get(node.ref);
			if (!target || target.ref || node.children.length)
				context.addIssue({
					code: 'custom',
					message: `Invalid Map reference: ${node.id} to ${node.ref}`,
				});
		}
		const routeIds = new Set<string>();
		for (const route of navigation.walkthroughs) {
			if (routeIds.has(route.id))
				context.addIssue({ code: 'custom', message: `Duplicate walkthrough id: ${route.id}` });
			routeIds.add(route.id);
			if (route.home) checkTarget({ page: route.home });
			for (const step of route.steps) if (step.target) checkTarget(step.target);
		}
	});

export type SharedNavigation = z.infer<typeof sharedNavigationSchema>;
export type NavigationPage = z.infer<typeof navigationPageSchema>;
export type SharedMapNode = z.infer<typeof sharedMapNodeSchema>;
export type NavigationTarget = z.infer<typeof navigationTargetSchema>;

/** Private row references connect collection search to the live, filtered Map. */
export function sharedMapReference(path: readonly number[], id?: string): string {
	return `ex-shared-map-${id ?? path.join('-')}`;
}

/** Page paths are resolved beside the shared source, never beside whichever peer is open. */
export function navigationTargetHref(
	navigation: SharedNavigation,
	target: NavigationTarget,
	sourceUrl: string,
): string {
	const page = navigation.pages.find((entry): boolean => entry.id === target.page);
	if (!page) throw new Error(`Unknown page id: ${target.page}`);
	const address = new URL(page.href, sourceUrl);
	if (target.fragment) address.hash = encodeURIComponent(target.fragment);
	return address.href;
}
