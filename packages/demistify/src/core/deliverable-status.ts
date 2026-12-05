import type { CoreDeliverableView } from './deliverables-view.ts';
import type { ToneName } from './tone-names.ts';

const notStarted = { label: 'Not started', tone: 'planned' } as const;
const inProgress = { label: 'In progress', tone: 'note' } as const;
const blocked = { label: 'Blocked', tone: 'risk' } as const;
const done = { label: 'Done', tone: 'done' } as const;

export const deliverableStatus = {
	planned: notStarted,
	'implementation-in-progress': inProgress,
	'awaiting-verification': inProgress,
	'ready-for-acceptance': inProgress,
	'design-blocked': blocked,
	'verification-blocked': blocked,
	'verification-failed': blocked,
	'dependency-blocked': blocked,
	paused: blocked,
	accepted: done,
} satisfies Record<CoreDeliverableView['state'] | 'paused', { label: string; tone: ToneName }>;

export function isDeliverableStatus(state: string): state is keyof typeof deliverableStatus {
	return Object.hasOwn(deliverableStatus, state);
}

export const checkStateLabels = {
	missing: 'No result',
	stale: 'Older build',
	passed: 'Passed',
	failed: 'Failed',
	blocked: 'Blocked',
} satisfies Record<CoreDeliverableView['verification']['checks'][number]['state'], string>;
