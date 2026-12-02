import {
	deliverableViewSchema,
	type CoreDeliverableView,
	type OverviewDelivery,
	type OverviewMilestone,
	type OverviewProject,
} from '@sunstack/demistify/reader-layouts';

interface DemoDelivery {
	readonly id: string;
	readonly node: string;
	readonly milestone: string;
	readonly page: string;
	readonly fragment: string;
	readonly title: string;
	readonly summary: string;
	readonly blockedBy?: readonly string[];
	readonly tasks: CoreDeliverableView['implementation']['issues'];
	readonly checks: CoreDeliverableView['verification']['checks'];
	readonly verification: CoreDeliverableView['links']['verificationChecks'];
	readonly acceptanceEvidence?: string;
	readonly waitingFor?: string;
	readonly prerequisites?: OverviewDelivery['prerequisites'];
}

function delivery(input: DemoDelivery): OverviewDelivery {
	const reason =
		input.waitingFor ??
		(input.acceptanceEvidence
			? 'Accepted in the illustrative recovery build.'
			: 'Implementation and verification are underway.');
	const progressState = input.acceptanceEvidence ? 'accepted' : 'implementation-in-progress';
	const state = input.waitingFor ? 'dependency-blocked' : progressState;
	const record = deliverableViewSchema.parse({
		kind: 'core',
		id: input.id,
		title: input.title,
		state,
		reasons: [reason],
		blockedBy: input.blockedBy ?? [],
		progress: input.acceptanceEvidence
			? {
					state: progressState,
					reason,
					acceptance: {
						deliverableId: input.id,
						build: 'sample-01',
						evidence: input.acceptanceEvidence,
					},
				}
			: { state: progressState, reason },
		implementation: { issues: input.tasks, evidence: [] },
		verification: { checks: input.checks },
		links: {
			plan: { page: input.page, fragment: input.fragment },
			rules: [],
			designItems: [],
			verificationChecks: input.verification,
		},
	});
	if (record.kind !== 'core') throw new Error(`${input.id}: expected a core deliverable`);
	return {
		node: input.node,
		milestone: input.milestone,
		record,
		summary: input.summary,
		...(input.prerequisites && { prerequisites: input.prerequisites }),
	};
}

export const decisionQuestion = 'How long should a saved result be retained?';
export const retentionLink = { title: `D1 · ${decisionQuestion}`, href: 'decisions.html#D1' };
const restartCheck = {
	id: 'V1',
	label: 'Result survives an illustrative restart',
	evidence: 'full-account.html#entry-save',
	observation: 'The same result ID and body were available after restart.',
};
const expiryCheck = {
	id: 'V2',
	label: 'Expired result starts a new session',
	evidence: 'full-account.html#entry-retention',
	reason: 'The reconnect expiry check is pending the retention decision.',
};

export function readerDemoRecords(resumeAccepted = false): {
	readonly milestones: readonly OverviewMilestone[];
	readonly projects: readonly OverviewProject[];
	readonly observed: typeof restartCheck;
	readonly outstanding: typeof expiryCheck;
} {
	const save = delivery({
		id: 'recovery/DEL-01',
		node: 'Save',
		milestone: 'M1',
		page: 'deliverables.html',
		fragment: 'save-result',
		title: 'Save the result',
		summary:
			'Persist one result per completion before acknowledging it. The verification example reopens the saved record after a restart.',
		acceptanceEvidence: restartCheck.evidence,
		tasks: [
			{ id: 'T1', title: 'Persist the completed result before acknowledgment', state: 'closed' },
		],
		checks: [
			{
				id: restartCheck.id,
				state: 'passed',
				outcome: {
					kind: 'passed',
					observation: restartCheck.observation,
					evidence: restartCheck.evidence,
				},
			},
		],
		verification: [{ id: restartCheck.id, label: restartCheck.label }],
	});
	const resume = delivery({
		id: 'recovery/DEL-02',
		node: 'Resume',
		milestone: 'M2',
		page: 'deliverables.html',
		fragment: 'resume-session',
		title: 'Resume the session',
		summary:
			'Look up the last completed result on reconnect. If the result has expired, start a new session.',
		blockedBy: [save.record.id],
		...(resumeAccepted && { acceptanceEvidence: expiryCheck.evidence }),
		tasks: [
			{ id: 'T2', title: 'Read the saved result on reconnect', state: 'closed' },
			{ id: 'T3', title: 'Handle result expiry', state: resumeAccepted ? 'closed' : 'open' },
		],
		checks: resumeAccepted
			? [
					{
						id: expiryCheck.id,
						state: 'passed',
						outcome: {
							kind: 'passed',
							observation: 'Expiry offered a new session in the changed-record test.',
							evidence: expiryCheck.evidence,
						},
					},
				]
			: [{ id: expiryCheck.id, state: 'missing', reason: expiryCheck.reason }],
		verification: [
			{
				id: expiryCheck.id,
				label: expiryCheck.label,
				destination: { page: 'full-account.html', fragment: 'entry-retention' },
			},
		],
		prerequisites: resumeAccepted ? [] : [retentionLink],
	});
	const pilot = delivery({
		id: 'pilot/DEL-01',
		node: 'Probe',
		milestone: 'M2',
		page: 'pilot-deliverables.html',
		fragment: 'verify-pilot',
		title: 'Verify the recovery pilot',
		summary:
			'Exercise a reconnect against the saved-result path and record the limits of the pilot.',
		blockedBy: [resume.record.id],
		...(!resumeAccepted && {
			waitingFor:
				'Waiting for DEL-02 · Resume the session to be accepted. The pilot needs both reconnect outcomes: the client resumes from a retained result and starts a new session after expiry. The retention choice still needs an answer before the expiry check can run.',
		}),
		tasks: [{ id: 'T4', title: 'Run the reconnect fixture', state: 'open' }],
		checks: [],
		verification: [],
	});
	return {
		milestones: [
			{
				id: 'M1',
				title: 'Saved result',
				summary: 'The session retains its last completed result.',
			},
			{
				id: 'M2',
				title: 'Recovery pilot',
				after: 'M1',
				summary: 'Session recovery and Pilot verification contribute to the reconnect pilot.',
			},
		],
		projects: [
			{
				id: 'Recovery',
				level: 0,
				title: 'Session recovery',
				href: 'project.html',
				summary: 'Save the result and make it available on reconnect.',
				deliveries: [save, resume],
			},
			{
				id: 'Pilot',
				level: 1,
				title: 'Pilot verification',
				href: 'pilot.html',
				after: 'Recovery',
				summary: 'Observe reconnect behavior and record what the pilot covers.',
				deliveries: [pilot],
			},
		],
		observed: restartCheck,
		outstanding: expiryCheck,
	};
}
