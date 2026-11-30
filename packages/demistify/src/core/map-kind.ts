import { z } from 'zod';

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

export type MapKind = z.infer<typeof mapKindSchema>;

/** Stable generated group keys and their reader-facing labels. */
export const deliveryMapGroupTitles = {
	needs: 'Requirements',
	rules: 'Specification',
	realizations: 'Program Design',
	checks: 'Verification Design',
	governance: 'Decisions',
} as const;
