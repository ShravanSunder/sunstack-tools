import {
	deliveryTitle,
	decisionActorField,
	decisionRecord,
	readerEntityVisuals,
	recordRegistrationScript,
	renderDecisionsPage,
	renderInitiativeOverview,
	renderOverviewDelivery,
	renderProjectOverview,
	renderProjectOverviewLinks,
	renderReaderPage,
	renderWorkLog,
} from '@sunstack/demistify/reader-layouts';

import { escapeHtml } from './html-document.ts';
import { decisionQuestion, readerDemoRecords, retentionLink } from './reader-demo-records.ts';

const navigation = 'navigation.json';
const library = '/experiments/islands/';
const retentionScope = [
	{ label: 'Session recovery', icon: readerEntityVisuals.project.icon },
	{ label: 'M2', icon: readerEntityVisuals.milestone.icon },
] as const;
const explanation = `<p>The retention window determines whether a returning reader can resume from a saved result.</p>
<ex-mermaid label="Reconnect after a session result is saved"><script type="text/plain">
flowchart LR
  Reconnect["Reader reconnects"] --> Available{"Within retention window?"}
  Available -->|Yes| Resume["Resume from saved result"]
  Available -->|No| Start["Start a new session"]
</script></ex-mermaid>`;
const options = {
	day: { summary: 'A reader can resume through the next day. Results expire sooner.' },
	week: {
		summary: 'A reader can resume for seven days. The result remains stored longer.',
		details: '<p>The expiry check must cover a reconnect after the seventh day.</p>',
	},
};

function decisionPage(
	settled: boolean,
): ReturnType<typeof renderDecisionsPage> & { readonly html: string } {
	const title = `Retention decision ${settled ? 'after' : 'before'} the answer`;
	const other = settled
		? '<a href="decisions.html">Before the answer</a>'
		: '<a href="decisions-settled.html">After the answer</a>';
	const record = decisionRecord.parse({
		id: 'D1',
		kind: 'choice',
		question: decisionQuestion,
		options: [
			{ id: 'day', title: 'One day' },
			{ id: 'week', title: 'Seven days' },
		],
		recommended: 'none',
		authority: settled
			? {
					state: 'owner-decided',
					sourceKind: 'owner-words',
					decidedOn: '2026-11-26',
					source: { href: '#retention-source', excerpt: 'Keep the result for one day.' },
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
			rationale: 'A reader can resume work that has been reported complete.',
			decidedOn: '2026-11-26',
			weight: 'design',
		},
	});
	const page = renderDecisionsPage([
		{ record, explanation, options, scopeChips: retentionScope },
		{
			record: ordering,
			scopeChips: [
				...retentionScope,
				{ label: 'Working Lead not recorded', icon: readerEntityVisuals.lead.icon },
			],
			explanation:
				'<p>Persisting first makes the acknowledged result available after reconnect. <a href="full-account.html#entry-order">Read the ordering decision.</a></p>',
		},
	]);
	const content = `<p>Two snapshots show how the same illustrative choice moves from open to settled. ${other}</p>
${page.markup}
<h2 id="retention-source">Decision source</h2>
<p><a href="full-account.html#entry-retention">Read the retention evidence in the full account.</a></p>`;
	return {
		...page,
		html: renderReaderPage({
			title,
			content,
			library,
			navigation,
			records: 'records.generated.js',
		}),
	};
}

export function readerDemoPages(resumeAccepted = false): Readonly<Record<string, string>> {
	const {
		milestones,
		projects: sourceProjects,
		observed,
		outstanding,
	} = readerDemoRecords(resumeAccepted);
	const projects = sourceProjects.map((project) =>
		Object.assign({}, project, {
			deliveries: project.deliveries.map((delivery) =>
				Object.assign({}, delivery, {
					owningProject: { href: project.href, title: project.title },
				}),
			),
		}),
	);
	const deliveries = projects.flatMap((project) => project.deliveries);
	const openDecision = decisionPage(false);
	const settledDecision = decisionPage(true);
	const workLogTitle = 'Session recovery work log';
	const workLogs = [{ href: 'work-log.html', title: workLogTitle, date: '2026-11-26' }];
	const overview = renderInitiativeOverview({
		milestones,
		projects,
		decisions: resumeAccepted
			? []
			: [{ ...retentionLink, status: 'Open', scopeChips: retentionScope }],
		workLogs,
	});
	const initiative = renderReaderPage({
		title: 'Session handoff initiative',
		library,
		navigation,
		content: `<p>Resume an interrupted session from its last saved result. This collection uses illustrative project records.</p>
<p><a href="decisions.html">Decisions</a> · <a href="work-log.html">Work Log</a> · <a href="components.html">Component examples</a></p>${overview}`,
	});
	const designDecision = {
		title: 'D2 · Acknowledge completion after saving the result',
		href: 'decisions.html#D2',
		status: 'Needs review',
	} as const;
	const openRetention = { ...retentionLink, status: 'Open' } as const;
	const projectPages = Object.fromEntries(
		projects.map((project) => [
			project.href,
			renderReaderPage({
				title: `${project.title} project`,
				library,
				navigation,
				content: `<p>${escapeHtml(project.summary)}</p>
${renderProjectOverviewLinks([
	{ href: 'index.html', title: 'Initiative overview', icon: readerEntityVisuals.initiative.icon },
	{ href: 'decisions.html', title: 'Decisions', icon: readerEntityVisuals.decision.icon },
	{ href: 'work-log.html', title: 'Work Log', icon: readerEntityVisuals.workLog.icon },
])}
${renderProjectOverview({
	project,
	milestones,
	deliveries,
	decisions:
		project.id === 'Recovery' ? [...(resumeAccepted ? [] : [openRetention]), designDecision] : [],
})}`,
			}),
		]),
	);
	const deliverablePages = Object.fromEntries(
		projects.map((project) => {
			const [first] = project.deliveries;
			if (!first) throw new Error(`${project.id}: missing a deliverable for the delivery page`);
			const content = project.deliveries
				.map((delivery) => {
					const prerequisites = deliveries.filter((item) =>
						delivery.record.blockedBy.includes(item.record.id),
					);
					return `<h2 id="${escapeHtml(delivery.record.links.plan.fragment)}">${escapeHtml(deliveryTitle(delivery))}</h2>
${renderOverviewDelivery({ delivery, prerequisites, showPlanLink: false })}`;
				})
				.join('\n');
			return [
				first.record.links.plan.page,
				renderReaderPage({
					title: `${project.title} deliverables`,
					library,
					navigation,
					content: `${renderProjectOverviewLinks([{ href: project.href, title: 'Project overview' }])}
${content}`,
				}),
			];
		}),
	);
	const workLog = renderWorkLog({
		decisions: resumeAccepted
			? []
			: [
					{
						title: 'Choose the retention window',
						summary: 'The expiry check waits for a retention window.',
						links: [
							{ ...retentionLink, title: 'Open the choice' },
							{ href: outstanding.evidence, title: 'Read the decision record' },
						],
					},
				],
		delivery: [
			{
				title: 'Save the result before reconnect',
				summary:
					'The saved-result example is complete. The expiry check belongs to the reconnect path.',
				links: [{ href: observed.evidence, title: 'Read the restart observation' }],
			},
		],
		changes: [
			{
				title: 'Record completion after saving',
				summary:
					'The example team moved acknowledgment after the save so a reconnect can find work that was reported complete.',
				links: [{ href: 'full-account.html#entry-order', title: 'Read the ordering decision' }],
			},
		],
		verificationHeading: 'Recovery checks',
		verification: [
			{
				result: 'passed',
				claim: observed.label,
				observation: observed.observation,
				evidence: { href: observed.evidence, title: 'Read the observed result' },
			},
			{
				result: resumeAccepted ? 'passed' : 'pending',
				claim: outstanding.label,
				observation: resumeAccepted
					? 'Reconnect offered a new session after expiry.'
					: outstanding.reason,
				evidence: { href: outstanding.evidence, title: 'Read the outstanding check' },
			},
		],
	});
	return {
		'index.html': initiative,
		...projectPages,
		...deliverablePages,
		'decisions.html': openDecision.html,
		'decisions-settled.html': settledDecision.html,
		'records.generated.js': recordRegistrationScript({
			version: 1,
			pages: {
				'decisions.html': openDecision.records,
				'decisions-settled.html': settledDecision.records,
			},
		}),
		'full-account.html': renderReaderPage({
			title: 'Session recovery full account',
			library,
			navigation,
			content: `<p>Illustrative evidence for the <a href="work-log.html">Session recovery work log</a>.</p>
<h2 id="entry-save">Restart observation</h2>
<p>In the example, result <code>sample-01</code> was recorded before acknowledgment. ${escapeHtml(observed.observation)} The reconnect client was outside this check.</p>
<h2 id="entry-order">Completion ordering</h2>
<p>The example team chose to acknowledge after saving. The extra write is on the completion path, and the acknowledged result is available to the next reader.</p>
<h2 id="entry-retention">Retention decision and expiry check</h2>
<p>The illustrative decision is to keep the result for one day. ${resumeAccepted ? 'The expiry check passed and reconnect offered a new session after expiry.' : 'The expiry check remains pending.'}</p>
<h3>Expiry verification</h3>
<p>Advance the fixture’s clock beyond the recorded retention window, reconnect, and verify that the client offers a new session.</p>`,
		}),
		'work-log.html': renderReaderPage({
			title: workLogTitle,
			library,
			navigation,
			content: `<p>Illustrative work through 26 November. <a href="full-account.html">Open the full account</a>.</p>${workLog}`,
		}),
	};
}
