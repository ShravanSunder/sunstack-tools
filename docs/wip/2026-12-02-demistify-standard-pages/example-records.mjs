import {
	decisionQuestion,
	readerDemoRecords,
} from '../../../apps/demistify-poc/src/experiment-builders/reader-demo-records.ts';
import {
	decisionActorField,
	decisionRecord,
	deliverableViewSchema,
} from '../../../packages/demistify/src/node/reader-layouts/index.ts';

export function loadExampleRecords(after, includeAcceptance = after) {
	const { projects, milestones, observed, outstanding } = readerDemoRecords(false);
	const acceptance =
		after && includeAcceptance
			? {
					deliverableId: 'recovery/DEL-02',
					acceptedBy: 'Sample release reviewer',
					acceptedOn: '2026-11-26',
					build: 'sample-01',
					entry: 'entry-acceptance',
				}
			: undefined;
	const projectRecords = structuredClone(projects);
	if (after) {
		const delivery = projectRecords
			.flatMap((project) => project.deliveries)
			.find(({ record }) => record.id === 'recovery/DEL-02');
		if (!delivery) throw new Error('The example needs the registered recovery delivery.');
		const reason = acceptance
			? 'Accepted in the sample recovery build.'
			: 'Expiry was verified. Acceptance is pending.';
		const progress = acceptance
			? {
					state: 'accepted',
					reason,
					acceptance: {
						deliverableId: acceptance.deliverableId,
						build: acceptance.build,
						evidence: `full-account.html#${acceptance.entry}`,
					},
				}
			: { state: 'ready-for-acceptance', reason };
		const { record } = delivery;
		delivery.prerequisites = [];
		delivery.record = deliverableViewSchema.parse({
			...record,
			state: progress.state,
			reasons: [reason],
			progress,
			implementation: {
				...record.implementation,
				issues: record.implementation.issues.map((task) =>
					Object.assign({}, task, { state: 'closed' }),
				),
			},
			verification: {
				...record.verification,
				checks: [
					{
						id: outstanding.id,
						state: 'passed',
						outcome: {
							kind: 'passed',
							observation: 'Reconnect offered a new session after expiry.',
							evidence: outstanding.evidence,
						},
					},
				],
			},
		});
		if (acceptance) {
			const dependent = projectRecords
				.flatMap((project) => project.deliveries)
				.find(({ record: candidate }) => candidate.blockedBy.includes(record.id));
			if (!dependent) throw new Error('The sample pilot must declare its dependency on recovery.');
			const nextStep = 'Ready to exercise the reconnect fixture for the pilot.';
			dependent.record = deliverableViewSchema.parse({
				...dependent.record,
				state: dependent.record.progress.state,
				reasons: [nextStep],
				progress: { ...dependent.record.progress, reason: nextStep },
			});
		}
	}
	projectRecords.push({
		id: 'Planning',
		level: 1,
		title: 'Rollout planning',
		summary: 'Define the work for a wider rollout after the pilot.',
		href: 'planning.html',
		deliveries: [],
	});
	const retention = decisionRecord.parse({
		id: 'D1',
		kind: 'choice',
		question: decisionQuestion,
		options: [
			{ id: 'day', title: 'One day' },
			{ id: 'week', title: 'Seven days' },
		],
		recommended: 'none',
		authority: after
			? {
					state: 'owner-decided',
					sourceKind: 'owner-words',
					decidedOn: '2026-11-26',
					source: {
						href: 'full-account.html#entry-retention',
						excerpt: 'Keep the result for one day.',
					},
					chosen: 'day',
					decision: 'Keep the result for one day.',
				}
			: { state: 'owner-open' },
	});
	const ordering = decisionRecord.parse({
		id: 'D2',
		kind: 'ruling',
		statement: 'Acknowledge completion after saving the result.',
		authority: {
			state: 'agent-decided',
			sourceKind: 'author',
			[decisionActorField]: { alias: 'Recovery lead', role: 'lead' },
			rationale: 'The reader can resume work that was reported complete.',
			decidedOn: '2026-11-26',
			weight: 'design',
		},
	});
	const entries = [
		{
			id: 'entry-save',
			title: 'Restart observation',
			observation: observed.observation,
			limit: 'Expiry was outside this check.',
		},
		{
			id: 'entry-order',
			title: 'Completion ordering',
			observation: 'The writer persists the result before acknowledging completion.',
			limit: 'The extra write is on the completion path.',
		},
		{
			id: 'entry-retention',
			title: 'Retention decision and expiry check',
			observation: after
				? 'The recorded answer is one day. After expiry, the reconnect fixture offered a new session.'
				: 'The retention choice is open. No expiry observation is recorded yet.',
			limit: 'This fixture does not measure production traffic.',
			decision: 'D1',
		},
		...(acceptance
			? [
					{
						id: acceptance.entry,
						title: 'Acceptance of DEL-02',
						observation: `${acceptance.acceptedBy} accepted DEL-02 for build ${acceptance.build} on ${acceptance.acceptedOn} after inspecting the expiry evidence.`,
						limit: 'This is a separate acceptance record for the fictional fixture.',
						evidence: 'entry-retention',
					},
				]
			: []),
	];
	return {
		initiative: { title: 'Session handoff initiative' },
		projects: projectRecords,
		milestones,
		decisions: [
			{ project: 'Recovery', record: retention },
			{ project: 'Recovery', record: ordering },
		],
		entries,
		workLog: {
			title: 'Session recovery work log',
			verificationHeading: 'Recovery checks',
			date: '2026-11-26',
			cutoff: after ? '26 November, 13:00 UTC' : '26 November, 11:00 UTC',
			path: 'work-log.html',
			updates: [
				{
					title: acceptance ? 'Recovery delivery accepted' : 'Saved result survives restart',
					summary: acceptance
						? 'The expiry check has evidence and DEL-02 has a separate acceptance record. Pilot verification is next.'
						: 'Reconnect still needs a retention answer and an expiry observation.',
					target: 'deliverables.html#resume-session',
					entry: acceptance?.entry ?? 'entry-save',
				},
			],
		},
		checks: [
			{
				id: observed.id,
				label: observed.label,
				status: 'passed',
				observation: observed.observation,
				entry: 'entry-save',
			},
			{
				id: outstanding.id,
				label: outstanding.label,
				status: after ? 'passed' : 'pending',
				observation: after ? 'Reconnect offered a new session after expiry.' : outstanding.reason,
				entry: 'entry-retention',
			},
		],
		acceptance,
	};
}
