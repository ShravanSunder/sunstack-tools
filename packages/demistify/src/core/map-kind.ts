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

/** Reader-facing labels and subject icons for stable generated group keys. */
export const deliveryMapGroups = {
	needs: { title: 'Requirements', icon: 'users' },
	rules: { title: 'Specification', icon: 'book-open' },
	realizations: { title: 'Program Design', icon: 'stack' },
	checks: { title: 'Verification Design', icon: 'test-tube' },
	governance: { title: 'Decisions', icon: 'git-branch' },
} as const;
