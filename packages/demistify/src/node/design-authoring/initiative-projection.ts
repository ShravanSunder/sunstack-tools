import { relative, sep } from 'node:path';

import type { DeliverableView } from '../../core/deliverables-view.ts';
import type { CoreDeliverable, DeliveryEntry, DeliveryViews } from './delivery-model.ts';
import { qualifyRecord } from './record-projection.ts';
import type { DesignRecord } from './schema.ts';

type EvidenceReceipt = NonNullable<CoreDeliverable['verification']>;
type EvidenceOutcome = EvidenceReceipt['outcomes'][string];

export function qualify(name: string, id: string): string {
	return qualifyRecord(name, id);
}

export function rebaseHref(href: string, from: string, to: string): string {
	const prefix = relative(to, from);
	return prefix ? `${prefix.split(sep).map(encodeURIComponent).join('/')}/${href}` : href;
}

function rebaseOutcome<TOutcome extends EvidenceOutcome>(
	receipt: TOutcome,
	href: (href: string) => string,
): TOutcome {
	return 'evidence' in receipt ? { ...receipt, evidence: href(receipt.evidence) } : receipt;
}

export function projectRecord(record: DesignRecord, name: string): DesignRecord {
	const identifier = { id: qualify(name, record.id) };
	const references = (value: string | string[]): string[] =>
		(typeof value === 'string' ? [value] : value).map((id) => qualify(name, id));
	const dependencies = (value: {
		governedBy?: string[] | undefined;
		reliesOn?: string[] | undefined;
	}): { governedBy?: string[]; reliesOn?: string[] } => ({
		...(value.governedBy && { governedBy: references(value.governedBy) }),
		...(value.reliesOn && { reliesOn: references(value.reliesOn) }),
	});
	switch (record.kind) {
		case 'rule':
			return {
				...record,
				...identifier,
				...dependencies(record),
				...(record.serves && { serves: references(record.serves) }),
			};
		case 'realization':
			return {
				...record,
				...identifier,
				...dependencies(record),
				realizes: references(record.realizes),
			};
		case 'planned-check':
			return {
				...record,
				...identifier,
				...dependencies(record),
				checks: references(record.checks),
			};
		case 'choice':
		case 'ruling':
			return {
				...record,
				...identifier,
				...(record.supersedes && { supersedes: qualify(name, record.supersedes) }),
			};
		case 'assumption':
			return { ...record, ...identifier };
		case 'need':
			return { ...record, ...identifier, ...dependencies(record) };
		default:
			return record satisfies never;
	}
}

export function projectEntry(
	entry: DeliveryEntry,
	name: string,
	href: (href: string) => string,
): DeliveryEntry {
	const { deliverable: work } = entry;
	if (work.kind === 'later')
		return { ...entry, deliverable: { ...work, id: qualify(name, work.id) } };
	const ids = (references: readonly string[]): string[] =>
		references.map((id) => qualify(name, id));
	const verification = (receipt: EvidenceReceipt): EvidenceReceipt => ({
		...receipt,
		outcomes: Object.fromEntries(
			Object.entries(receipt.outcomes).map(([id, result]) => [
				qualify(name, id),
				rebaseOutcome(result, href),
			]),
		),
	});
	return {
		blockedBy: ids(entry.blockedBy),
		deliverable: {
			...work,
			id: qualify(name, work.id),
			destination: { ...work.destination, page: href(work.destination.page) },
			scope: {
				...work.scope,
				needs: ids(work.scope.needs),
				rules: ids(work.scope.rules),
				designItems: ids(work.scope.designItems),
				verificationChecks: ids(work.scope.verificationChecks),
			},
			...(work.implementation && {
				implementation: {
					...work.implementation,
					evidence: work.implementation.evidence.map(href),
				},
			}),
			...(work.verification && { verification: verification(work.verification) }),
			verificationHistory: work.verificationHistory.map(verification),
		},
	};
}

export function scopedDeliverables(
	deliverables: Readonly<Record<string, DeliverableView>>,
	name: string,
	href: (href: string) => string,
): DeliveryViews {
	const output: Record<string, DeliverableView> = {};
	const destinations: DeliveryViews['destinations'][number][] = [];
	const destination = <TLink extends { page: string }>(link: TLink): TLink => ({
		...link,
		page: href(link.page),
	});
	for (const [id, entry] of Object.entries(deliverables)) {
		if (!id.startsWith(`${name}/`)) continue;
		if (entry.kind === 'later') {
			output[id] = entry;
			continue;
		}
		const { links, implementation, verification, progress } = entry;
		const plan = destination(links.plan);
		const recordLink = (link: (typeof links.rules)[number]): typeof link =>
			link.destination ? { ...link, destination: destination(link.destination) } : link;
		destinations.push(plan);
		output[id] = {
			...entry,
			links: {
				plan,
				rules: links.rules.map(recordLink),
				designItems: links.designItems.map(recordLink),
				governingItems: links.governingItems.map(recordLink),
				verificationChecks: links.verificationChecks.map(recordLink),
			},
			implementation: { ...implementation, evidence: implementation.evidence.map(href) },
			verification: {
				...verification,
				checks: verification.checks.map((check): typeof check => {
					if (check.state === 'passed')
						return { ...check, outcome: rebaseOutcome(check.outcome, href) };
					if (check.state === 'failed')
						return { ...check, outcome: rebaseOutcome(check.outcome, href) };
					if (check.state === 'stale')
						return { ...check, outcome: rebaseOutcome(check.outcome, href) };
					return check;
				}),
				...(verification.history && {
					history: verification.history.map((receipt) =>
						Object.assign({}, receipt, {
							outcomes: Object.fromEntries(
								Object.entries(receipt.outcomes).map(([key, result]) => [
									key,
									rebaseOutcome(result, href),
								]),
							),
						}),
					),
				}),
			},
			progress:
				progress.state === 'accepted'
					? {
							...progress,
							acceptance: { ...progress.acceptance, evidence: href(progress.acceptance.evidence) },
						}
					: progress,
		};
	}
	return { deliverables: output, destinations, evidence: [] };
}
