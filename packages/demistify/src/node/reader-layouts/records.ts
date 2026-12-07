import { parseFragment } from 'parse5';

import { type DecisionRecord } from '../../core/decision-record.ts';
import { type DesignRecordView, type ReaderMetadataChip } from '../../core/design-record-view.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { readerEntityVisuals, readerMetadataIcons } from '../../core/icons.ts';
import type { InitiativeView } from '../../core/initiative-view.ts';
import type { WorkLogRecord } from '../../core/scoped-reader-view.ts';
import { requiredSectionHolds } from '../design-authoring/section-layout.ts';
import {
	readerLink,
	readerSection,
	readerSectionItem,
	readerTable,
	readerColumns,
	readerMetadataChips,
	renderProjectOverviewLinks,
	statusBadge,
} from './markup.ts';
import { decisionDirectoryRecords, decisionScopeChips } from './scoped-directories.ts';

interface DecisionPageItem {
	readonly record: DecisionRecord;
	readonly explanation: string;
	readonly scopeChips?: readonly ReaderMetadataChip[];
	readonly options?: Readonly<
		Record<string, { readonly summary: string; readonly details?: string }>
	>;
}

function decisionLayout({ record, explanation, options }: DecisionPageItem): string {
	const id = escapeHtml(record.id);
	if (record.kind === 'ruling') return explanation;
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
			...(record.kind === 'choice' && { decision: record.id }),
			face: {
				record,
				dependents: [],
				...(item.scopeChips && { scopeChips: [...item.scopeChips] }),
			},
		});
		records.sectionItems?.push({ reference: record.id, holds });
		return `<ex-section-item record="${escapeHtml(record.id)}">${decisionLayout(item)}</ex-section-item>`;
	});
	return {
		markup: `<ex-section id="open-decisions" title="For you to decide" icon="user" tone="question" holds="needs-owner"></ex-section>
<ex-section id="agent-decisions" title="Decided without you" icon="${readerEntityVisuals.decision.icon}" tone="decision" holds="decided-by-agent"></ex-section>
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
			columns: [readerColumns.status, readerColumns.claim, readerColumns.evidence],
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

const logSections = [
	{ id: 'decide', label: 'For you to decide', icon: 'user', tone: 'question' },
	{ id: 'done', label: "What's done", icon: 'shield-check', tone: 'done' },
	{ id: 'next', label: "What's next", icon: 'clock', tone: 'note' },
	{ id: 'changes', label: 'What changed and why', icon: 'git-branch', tone: 'decision' },
	{ id: 'verified', label: 'What was verified', icon: 'test-tube', tone: 'done' },
	{ id: 'unverified', label: 'What remains unverified', icon: 'test-tube', tone: 'risk' },
] as const;

interface TypedWorkLogPage {
	readonly view: InitiativeView;
	readonly log: WorkLogRecord;
	readonly slots: ReadonlyMap<string, string>;
	readonly href: (page: string) => string;
}

function placeWorkLogScope(content: string, scope: readonly ReaderMetadataChip[]): string {
	const heading = parseFragment(content, { sourceCodeLocationInfo: true })
		.childNodes.flatMap((node) =>
			'tagName' in node && node.tagName === 'section' ? node.childNodes : [node],
		)
		.find((node) => 'tagName' in node && /^h[2-6]$/u.test(node.tagName));
	const offset = heading?.sourceCodeLocation?.endOffset ?? 0;
	const chips = readerMetadataChips(
		scope.length ? scope : [{ label: 'Entry scope not recorded' }],
		'',
	);
	return `${content.slice(0, offset)}${chips}${content.slice(offset)}`;
}

export function renderTypedWorkLog({ view, log, slots, href }: TypedWorkLogPage): string {
	const expected = new Set(log.entries.map((entry) => entry.id));
	for (const key of slots.keys())
		if (key !== 'intro' && key !== 'context' && !expected.has(key))
			throw new Error(`${log.id}: unknown entry slot ${key}.`);
	const records = new Map(view.records.map((record) => [record.id, record]));
	const decisions = new Map(decisionDirectoryRecords(view).map((record) => [record.id, record]));
	const projectsByReference = new Map<string, Set<string>>();
	const milestonesByReference = new Map<string, Set<string>>();
	for (const milestone of view.milestones ?? []) {
		for (const id of milestone.core) {
			const delivery = view.deliverables[id];
			if (delivery?.kind !== 'core') continue;
			const project = delivery.id.split('/')[0];
			for (const reference of [id, ...delivery.links.verificationChecks.map((check) => check.id)]) {
				const projects = projectsByReference.get(reference) ?? new Set<string>();
				if (project) projects.add(project);
				projectsByReference.set(reference, projects);
				const milestones = milestonesByReference.get(reference) ?? new Set<string>();
				milestones.add(milestone.id);
				milestonesByReference.set(reference, milestones);
			}
		}
	}
	const renderEntry = (entry: WorkLogRecord['entries'][number]): string => {
		const content = slots.get(entry.id);
		if (!content) throw new Error(`${log.id}: missing entry slot ${entry.id}.`);
		const projects = new Set(entry.projects ?? []);
		const milestones = new Set(entry.milestones ?? []);
		for (const { id, kind } of entry.references) {
			const decision = kind === 'decision' ? decisions.get(id) : undefined;
			const [project] = id.split('/');
			const owningProject = project && Object.hasOwn(view.projects, project) ? [project] : [];
			const linkedProjects = projectsByReference.get(id) ?? [];
			for (const item of decision?.projects ?? [...owningProject, ...linkedProjects])
				projects.add(item);
			for (const item of decision?.milestones ?? milestonesByReference.get(id) ?? [])
				milestones.add(item);
		}
		const scope = decisionScopeChips(view, {
			projects: [...projects],
			milestones: [...milestones],
			...(entry.responsibleLead && { responsibleLead: entry.responsibleLead }),
		});
		if (!projects.size && !milestones.size) scope.push({ label: 'Entry scope not recorded' });
		const links = entry.references.map((reference) => {
			if (reference.kind === 'deliverable') {
				const delivery = view.deliverables[reference.id];
				if (delivery?.kind !== 'core') throw new Error(`Missing delivery ${reference.id}.`);
				return {
					title: `${delivery.id} · ${delivery.title}`,
					href: href(
						`${delivery.links.plan.page}#${encodeURIComponent(delivery.links.plan.fragment)}`,
					),
				};
			}
			const record = records.get(reference.id);
			if (!record?.destination) throw new Error(`Missing record destination ${reference.id}.`);
			return {
				title: `${record.id} · ${record.title}`,
				href: href(`${record.destination.page}#${encodeURIComponent(record.destination.fragment)}`),
			};
		});
		entry.evidence.forEach((evidence, index) =>
			links.push({
				title: `Evidence ${index + 1}`,
				href: href(`${evidence.page}#${encodeURIComponent(evidence.fragment)}`),
			}),
		);
		return `<ex-section-item section="${entry.section}" id="${escapeHtml(entry.id)}">${placeWorkLogScope(content, scope)}${renderProjectOverviewLinks(links, 'Related records and evidence')}</ex-section-item>`;
	};
	const summary = `<p><strong>Date</strong> <time datetime="${escapeHtml(log.date)}">${escapeHtml(log.date)}</time></p>${readerMetadataChips([{ label: `Filed by ${log.lead}`, icon: readerMetadataIcons.lead }], '')}`;
	const sections = logSections
		.map((section) => {
			const entries = log.entries.filter((entry) => entry.section === section.id);
			return readerSection(
				section,
				entries.length ? entries.map(renderEntry).join('\n') : '<p>No entries recorded.</p>',
			);
		})
		.join('\n');
	return `${summary}${log.fullAccount ? renderProjectOverviewLinks([{ title: 'Open full account', href: href(log.fullAccount), icon: 'file' }], 'Full work log account') : ''}${sections}`;
}
