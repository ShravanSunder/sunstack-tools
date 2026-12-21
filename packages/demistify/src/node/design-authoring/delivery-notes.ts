import { recordRelationships, type DesignRecord } from './schema.ts';

export interface DeliveryCoverage {
	readonly gaps: readonly string[];
	readonly rulesWithoutRealizations: readonly string[];
}

export function realizationNotes(coverage: Iterable<DeliveryCoverage>): string[] {
	const ruleIds = new Set(
		[...coverage].flatMap(({ rulesWithoutRealizations }) => rulesWithoutRealizations),
	);
	return [...ruleIds].map((id): string => `${id}: No realization names this rule.`);
}

const statementWordLimit = 40;
const englishSentences = new Intl.Segmenter('en', { granularity: 'sentence' });

function statementLengthNote(record: DesignRecord): string | undefined {
	if (record.kind === 'choice' || record.kind === 'ruling' || record.kind === 'assumption')
		return undefined;
	const { id, statement } = record;
	const guidance =
		record.kind === 'rule' || record.kind === 'planned-check'
			? 'keep one sentence and move detail to cases.'
			: 'keep one sentence.';
	const wordCount = statement.trim().split(/\s+/u).length;
	if (wordCount > statementWordLimit) return `${id}: statement is ${wordCount} words; ${guidance}`;
	const sentenceCount = [...englishSentences.segment(statement)].length;
	if (sentenceCount > 1) return `${id}: statement has ${sentenceCount} sentences; ${guidance}`;
	return undefined;
}

/** Where a value still holds a `TODO:` placeholder, as dotted field paths (`options.0.title`). */
function placeholderPaths(value: unknown, path: string): string[] {
	if (typeof value === 'string') return value.trimStart().startsWith('TODO:') ? [path] : [];
	if (Array.isArray(value))
		return value.flatMap((item, index) =>
			placeholderPaths(item, path ? `${path}.${index}` : `${index}`),
		);
	if (value && typeof value === 'object')
		return Object.entries(value).flatMap(([key, item]) =>
			placeholderPaths(item, path ? `${path}.${key}` : key),
		);
	return [];
}

/**
 * Records that still hold a `TODO:` placeholder, as `initiative add` scaffolds them. The
 * scaffold is a valid tree so it can be filled in place; these warnings keep an unfilled one
 * from passing unnoticed.
 */
export function placeholderWarnings(records: readonly DesignRecord[]): string[] {
	return records.flatMap((record): string[] => {
		const paths = placeholderPaths(record, '');
		return paths.length
			? [
					`${record.id}: still holds a TODO: placeholder in ${paths.join(', ')}; replace it with the real text.`,
				]
			: [];
	});
}

export function designCheckNotes(
	records: readonly DesignRecord[],
	delivery: { readonly coverage: ReadonlyMap<string, DeliveryCoverage> },
): string[] {
	const unservedNeeds = new Set<string>();
	for (const record of records) if (record.kind === 'need') unservedNeeds.add(record.id);
	for (const record of records) {
		if (record.kind !== 'rule') continue;
		for (const { relation, targetId } of recordRelationships(record)) {
			if (relation === 'serves') unservedNeeds.delete(targetId);
		}
	}
	const notes = [
		...[...unservedNeeds].map((id): string => `${id}: No rule serves this need.`),
		...realizationNotes(delivery.coverage.values()),
	];
	for (const record of records) {
		const note = statementLengthNote(record);
		if (note) notes.push(note);
		const weight =
			record.kind === 'assumption'
				? record.weight
				: (record.kind === 'choice' || record.kind === 'ruling') &&
					  record.authority.state === 'agent-decided'
					? record.authority.weight
					: undefined;
		if (!weight || weight === 'design') continue;
		const dependentCount = records.filter((candidate) =>
			recordRelationships(candidate).some(({ targetId }) => targetId === record.id),
		).length;
		if (dependentCount >= 3)
			notes.push(
				`${record.id}: ${dependentCount} records depend on this ${weight} item. Review its weight.`,
			);
	}
	return notes.length ? ['Design notes', ...notes.map((note): string => `  ${note}`)] : [];
}
