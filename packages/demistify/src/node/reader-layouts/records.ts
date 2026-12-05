import { type DecisionRecord } from '../../core/decision-record.ts';
import { type DesignRecordView } from '../../core/design-record-view.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { requiredSectionHolds } from '../design-authoring/section-layout.ts';
import {
	readerLink,
	readerSection,
	readerSectionItem,
	readerTable,
	statusBadge,
} from './markup.ts';

interface DecisionPageItem {
	readonly record: DecisionRecord;
	readonly explanation: string;
	readonly options?: Readonly<
		Record<string, { readonly summary: string; readonly details?: string }>
	>;
}

function decisionLayout({ record, explanation, options }: DecisionPageItem): string {
	const id = escapeHtml(record.id);
	if (record.kind === 'ruling') return `<div id="${id}">${explanation}</div>`;
	const visibleOptions = record.options.map((option) => {
		const detail = options?.[option.id];
		if (!detail) throw new Error(`${record.id}: missing summary for option ${option.id}`);
		return `<ex-option data-option="${escapeHtml(option.id)}" id="${id}--${escapeHtml(option.id)}">
<template slot="summary">${escapeHtml(detail.summary)}</template>
${detail.details ? `<template slot="details">${detail.details}</template>` : ''}
</ex-option>`;
	});
	return `<ex-choice id="${id}"><template data-record-body>${explanation}</template>
${visibleOptions.join('\n')}
</ex-choice>`;
}

interface DecisionsPage {
	readonly markup: string;
	readonly records: DesignRecordView['pages'][string];
}

export function renderDecisionsPage(items: readonly DecisionPageItem[]): DecisionsPage {
	const records: DecisionsPage['records'] = { placements: [], sectionItems: [], trees: [] };
	const body = items.map((item) => {
		const { record } = item;
		const statement = record.kind === 'choice' ? record.question : record.statement;
		const [holds] = requiredSectionHolds(record);
		if (!holds) throw new Error(`${record.id}: no decision section for ${record.authority.state}`);
		records.placements.push({
			reference: record.id,
			statement,
			decision: record.id,
			face: { record, dependents: [] },
		});
		records.sectionItems?.push({ reference: record.id, holds });
		return `<ex-section-item record="${escapeHtml(record.id)}">${decisionLayout(item)}</ex-section-item>`;
	});
	return {
		markup: `<ex-section id="open-decisions" title="For you to decide" icon="user" tone="question" holds="needs-owner"></ex-section>
<ex-section id="agent-decisions" title="Decided without you" icon="git-branch" tone="decision" holds="decided-by-agent"></ex-section>
<ex-section id="settled-decisions" title="You decided" icon="shield-check" tone="done" holds="settled"></ex-section>
${body.join('\n')}`,
		records,
	};
}

interface WorkLogItem {
	readonly title: string;
	readonly summary: string;
	readonly links: readonly { readonly title: string; readonly href: string }[];
}

interface WorkLog {
	readonly decisions: readonly WorkLogItem[];
	readonly delivery: readonly WorkLogItem[];
	readonly changes: readonly WorkLogItem[];
	readonly verificationHeading: string;
	readonly verification: readonly {
		readonly claim: string;
		readonly observation: string;
		readonly result: 'passed' | 'pending' | 'failed';
		readonly evidence: { readonly title: string; readonly href: string };
	}[];
}

function workLogItems(section: string, items: readonly WorkLogItem[]): string {
	return items
		.map((entry) =>
			readerSectionItem(
				section,
				entry.title,
				`
<p>${escapeHtml(entry.summary)} ${entry.links.map(({ href, title }) => readerLink(href, title)).join(' · ')}</p>`,
			),
		)
		.join('\n');
}

export function renderWorkLog(log: WorkLog): string {
	const tones = { passed: 'done', pending: 'planned', failed: 'risk' } as const;
	return `
${readerSection({ id: 'decide', label: 'For you to decide', icon: 'user', tone: 'question' }, workLogItems('decide', log.decisions))}
${readerSection({ id: 'delivery', label: "What's done / what's next", icon: 'clock', tone: 'note' }, workLogItems('delivery', log.delivery))}
${readerSection({ id: 'changes', label: 'What changed and why', icon: 'git-branch', tone: 'decision' }, workLogItems('changes', log.changes))}
${readerSection(
	{
		id: 'verification',
		label: 'What was verified, and what was missed',
		icon: 'test-tube',
		tone: 'note',
	},
	readerSectionItem(
		'verification',
		log.verificationHeading,
		readerTable({
			columns: ['Status', 'Claim', 'Result and evidence'],
			rows: log.verification.map(({ claim, result, observation, evidence }) => [
				statusBadge(result[0]?.toUpperCase() + result.slice(1), tones[result]),
				escapeHtml(claim),
				`${escapeHtml(observation)} ${readerLink(evidence.href, evidence.title)}`,
			]),
			rowHeading: 1,
			empty: 'No checks recorded in this log.',
		}),
	),
)}
`;
}
