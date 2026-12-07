import { z } from 'zod';

import { readerEntityVisuals } from './icons.ts';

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
	needs: { title: 'Requirements', icon: readerEntityVisuals.requirements.icon },
	rules: { title: 'Specification', icon: readerEntityVisuals.specification.icon },
	realizations: { title: 'Program Design', icon: readerEntityVisuals.program.icon },
	checks: { title: 'Verification Design', icon: readerEntityVisuals.verification.icon },
	governance: { title: 'Decisions', icon: readerEntityVisuals.decision.icon },
} as const;
