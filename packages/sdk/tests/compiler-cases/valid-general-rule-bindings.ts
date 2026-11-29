import type { EvidencePlanInput, RuleRunProfile } from '../../src/rules.ts';
import { document, evaluateRules, loadRuleSet, prepareRules } from '../../src/rules.ts';

declare const profile: RuleRunProfile;

type RelatedDeclaration = Extract<
	EvidencePlanInput['declarations'][number]['select'],
	{ kind: 'related_units' }
>;
type RelatedNativeQuery = Extract<
	EvidencePlanInput['native_queries'][number]['selector'],
	{ kind: 'related_units' }
>;
const declaredChunks = {
	grouping: 'single_group',
	seed_content: { kind: 'whole_unit' },
	related_content: { kind: 'whole_unit' },
	max_chunk_bytes: 1000n,
} as const satisfies RelatedDeclaration['chunk_settings'];
export const nativeChunks = {
	...declaredChunks,
	grouping: 'per_seed',
} as const satisfies RelatedNativeQuery['chunk_settings'];

const loaded = await loadRuleSet({
	path: 'set.json',
	inputContract: { changed: { kind: 'document' } },
	profile,
});
if (loaded.kind === 'ready') {
	const invocation = {
		inputs: { changed: document({ repository: 'app', path: 'sample.ts' }) },
		origin: { kind: 'direct' },
	} as const;
	await prepareRules(loaded.ruleSet, invocation);
	const result = await evaluateRules(loaded.ruleSet, invocation);
	if (result.kind === 'complete_report') {
		const requests: bigint = result.report.measurements.model_requests;
		void requests;
	}
}
