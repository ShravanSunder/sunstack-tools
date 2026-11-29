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
