import { isDecision } from '../../core/decision-record.ts';
import type { DeliveryEntry } from './delivery-model.ts';
import { recordRelationships, type DesignRecord } from './schema.ts';

const relatedKind = {
	serves: 'need',
	'governed-by': 'choice',
	'relies-on': 'assumption',
	realizes: 'rule',
	checks: 'rule',
} as const;

export function checkRecordRelationships(
	records: readonly DesignRecord[],
): ReadonlyMap<string, DesignRecord> {
	const recordsById = new Map(records.map((record) => [record.id, record]));
	if (recordsById.size !== records.length) throw new Error('Duplicate design record ID.');
	const replacements = new Map<string, string>();
	for (const record of records) {
		if (record.kind === 'choice') {
			const optionIds = new Set(record.options.map(({ id }) => id));
			if (optionIds.size !== record.options.length)
				throw new Error(`${record.id}: option IDs must be unique.`);
			if (record.recommended !== 'none' && !optionIds.has(record.recommended.option))
				throw new Error(`${record.id}: recommendation names an unknown option.`);
			if (record.authority.state !== 'owner-open' && !optionIds.has(record.authority.chosen))
				throw new Error(`${record.id}: chosen option is unknown.`);
		}
		if (!isDecision(record) || !record.supersedes) continue;
		const previous = recordsById.get(record.supersedes);
		if (!isDecision(previous))
			throw new Error(`${record.id} supersedes an unknown decision: ${record.supersedes}.`);
		if (record.authority.state === 'owner-open')
			throw new Error(
				`${record.id}: settle the owner question before superseding ${record.supersedes}.`,
			);
		if (previous.authority.state !== 'agent-decided' && record.authority.state !== 'owner-decided')
			throw new Error(`${record.id}: only an Owner decision can supersede ${record.supersedes}.`);
		if (replacements.has(record.supersedes))
			throw new Error(`More than one decision supersedes ${record.supersedes}.`);
		replacements.set(record.supersedes, record.id);
	}
	for (const initial of replacements.keys()) {
		const seen = new Set<string>();
		let current: string | undefined = initial;
		while (current) {
			if (seen.has(current))
				throw new Error(`Decision supersession cycle: ${[...seen, current].join(' -> ')}.`);
			seen.add(current);
			current = replacements.get(current);
		}
	}
	for (const record of records) {
		for (const link of recordRelationships(record)) {
			const kind = relatedKind[link.relation];
			const replacement = link.relation === 'governed-by' && replacements.get(link.targetId);
			if (replacement)
				throw new Error(
					`${record.id} uses superseded decision ${link.targetId}. Review ${replacement}.`,
				);
			const target = recordsById.get(link.targetId);
			if (link.relation === 'governed-by' ? !isDecision(target) : target?.kind !== kind)
				throw new Error(
					`${record.id} ${link.relation} must resolve to a ${kind}: ${link.targetId}`,
				);
		}
	}
	for (const record of records) {
		const weight =
			record.kind === 'assumption'
				? record.weight
				: isDecision(record) && record.authority.state === 'agent-decided'
					? record.authority.weight
					: 'design';
		if (weight === 'design') continue;
		const governsRequirement = records.some(
			(dependent) =>
				(dependent.kind === 'need' || dependent.kind === 'rule') &&
				recordRelationships(dependent).some(({ targetId }) => targetId === record.id),
		);
		if (governsRequirement)
			throw new Error(
				`${record.id}: a record that governs a need or rule must have design weight.`,
			);
	}
	return recordsById;
}

export function findQualifiedReference(
	records: readonly DesignRecord[],
	entries: readonly DeliveryEntry[],
): string | undefined {
	return (
		records
			.flatMap((record) => [
				...recordRelationships(record).map(({ targetId }) => targetId),
				...(isDecision(record) && record.supersedes ? [record.supersedes] : []),
			])
			.find((reference): boolean => reference.includes('/')) ??
		entries
			.flatMap(({ blockedBy, deliverable }) => [
				...blockedBy,
				...(deliverable.kind === 'core'
					? [
							...deliverable.scope.needs,
							...deliverable.scope.rules,
							...deliverable.scope.designItems,
							...deliverable.scope.verificationChecks,
						]
					: []),
			])
			.find((reference): boolean => reference.includes('/'))
	);
}
