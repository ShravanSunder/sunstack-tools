import {
	renderInitiativeOverview,
	renderOverviewDelivery,
	renderProjectOverview,
} from '@sunstack/demistify/reader-layouts';
import { parse } from 'parse5';
import { expect, test } from 'vitest';

import { readerDemoPages } from './reader-demo-pages.ts';
import { readerDemoRecords } from './reader-demo-records.ts';

function byId(html: string, id: string): string {
	const document = parse(html, { sourceCodeLocationInfo: true });
	const nodes: (typeof document.childNodes)[number][] = [...document.childNodes];
	while (nodes.length) {
		const node = nodes.pop();
		if (!node || !('childNodes' in node)) continue;
		if (
			'attrs' in node &&
			node.attrs.some((attribute) => attribute.name === 'id' && attribute.value === id)
		) {
			const location = node.sourceCodeLocation;
			if (location) return html.slice(location.startOffset, location.endOffset);
		}
		nodes.push(...node.childNodes);
	}
	throw new Error(`Missing generated layout ${id}`);
}

test('a changed delivery reaches the initiative and project graph, directory and drawers', (): void => {
	const original = readerDemoPages();
	const accepted = readerDemoPages(true);
	const originalProject = original['project.html'] ?? '';
	const acceptedProject = accepted['project.html'] ?? '';
	const originalInitiative = original['index.html'] ?? '';
	const acceptedInitiative = accepted['index.html'] ?? '';

	expect(byId(originalProject, 'delivery-diagram')).toContain('class Resume current');
	expect(byId(acceptedProject, 'delivery-diagram')).toContain('class Resume done');
	expect(byId(originalProject, 'directory-table')).toContain('In progress');
	expect(byId(acceptedProject, 'directory-table')).not.toContain('In progress');
	expect(byId(originalProject, 'Resume')).toContain('value="0" max="1"');
	expect(byId(acceptedProject, 'Resume')).toContain('value="1" max="1"');
	expect(byId(originalInitiative, 'M2')).toContain('value="0" max="2"');
	expect(byId(acceptedInitiative, 'M2')).toContain('value="1" max="2"');
	expect(byId(acceptedProject, 'Resume')).toContain('full-account.html#entry-retention');
	expect(byId(originalInitiative, 'project-directory-table')).toContain('Blocked');
	expect(byId(acceptedInitiative, 'project-directory-table')).not.toContain('Blocked');
	expect(original['full-account.html']).toContain('The expiry check remains pending.');
	expect(accepted['full-account.html']).toContain('The expiry check passed');
});

test('a prerequisite loaded from a separate snapshot is rendered once under its own project', (): void => {
	const { milestones, projects } = readerDemoRecords();
	const recovery = projects[0];
	if (!recovery) throw new Error('Missing Recovery project');
	const cards = structuredClone(projects.flatMap(({ deliveries }) => deliveries));
	const html = renderProjectOverview({
		project: recovery,
		milestones,
		deliveries: cards,
		decisions: [],
	});

	expect(html.match(/<ex-overview-details id="Save"/gu)).toHaveLength(1);
	expect(byId(html, 'delivery-diagram')).toContain('Save --> Resume');
});

test('a group with accepted and planned deliveries shows partial progress', (): void => {
	const { milestones, projects } = readerDemoRecords();
	const project = projects[0];
	const accepted = project?.deliveries[0];
	const toPlan = project?.deliveries[1];
	if (!project || !accepted || !toPlan) throw new Error('Missing example deliveries');
	const planned = {
		...toPlan,
		milestone: accepted.milestone,
		record: { ...toPlan.record, state: 'planned' },
	} as const;
	const html = renderInitiativeOverview({
		milestones,
		projects: [{ ...project, deliveries: [accepted, planned] }],
		decisions: [],
		workLogs: [],
	});

	expect(byId(html, 'project-map')).toContain('class Recovery current');
	expect(byId(html, 'milestone-chain')).toContain('class M1 current');
	expect(byId(html, 'project-directory-table')).toContain('In progress');
	expect(byId(html, 'M1')).toContain('In progress');
});

test('verification badges use readable labels for non-passing outcomes', (): void => {
	const delivery = readerDemoRecords().projects[0]?.deliveries[0];
	if (!delivery) throw new Error('Missing example delivery');
	const record = {
		...delivery.record,
		verification: {
			checks: [
				{
					id: 'V1',
					state: 'failed',
					outcome: {
						kind: 'failed',
						observation: 'Mismatch',
						evidence: 'full-account.html#entry-save',
					},
				},
				{
					id: 'V2',
					state: 'stale',
					reason: 'An earlier build',
					outcome: {
						kind: 'passed',
						observation: 'Matched',
						evidence: 'full-account.html#entry-save',
					},
				},
				{
					id: 'V3',
					state: 'blocked',
					reason: 'No restart fixture',
					outcome: { kind: 'blocked', reason: 'No restart fixture' },
				},
			],
		},
	} as const;
	const html = renderOverviewDelivery({
		delivery: {
			...delivery,
			record: { ...record, verification: { checks: [...record.verification.checks] } },
		},
		prerequisites: [],
	});

	for (const label of ['Failed', 'Older build', 'Blocked'])
		expect(html).toContain(`tone="risk">${label}</ex-badge>`);
});

test('a delivery with no tasks and checks keeps descriptive empties without gauges or tables', (): void => {
	const delivery = readerDemoRecords().projects[0]?.deliveries[0];
	if (!delivery) throw new Error('Missing example delivery');
	const record = {
		...delivery.record,
		implementation: { ...delivery.record.implementation, issues: [] },
		verification: { checks: [] },
		blockedBy: [],
	};
	const html = renderOverviewDelivery({ delivery: { ...delivery, record }, prerequisites: [] });
	expect(html).toContain('No prerequisites.');
	expect(html).toContain('No implementation tasks are recorded');
	expect(html).toContain('No verification checks are recorded');
	expect(html).not.toContain('<table>');
	expect(html).not.toContain('<ex-progress');
	expect(html).toContain('Open deliverable');
});
