import type { BoundRuleInvocation, EvidencePlanInput } from '../../src/rules.ts';
import { AdapterRegistry, conversation, document } from '../../src/rules.ts';

type SourceContract = { readonly changed: { readonly kind: 'document' } };
type RelatedDeclaration = Extract<
	EvidencePlanInput['declarations'][number]['select'],
	{ kind: 'related_units' }
>;
export const invalidGrouping: RelatedDeclaration['chunk_settings'] = {
	// expect TS2322
	grouping: 'per_seed',
	seed_content: { kind: 'whole_unit' },
	related_content: { kind: 'whole_unit' },
	max_chunk_bytes: 1000n,
};

export const unknownName: BoundRuleInvocation<SourceContract> = {
	inputs: {
		// expect TS2353
		edited: document({ repository: 'app', path: 'sample.ts' }),
	},
	origin: { kind: 'direct' },
};
export const wrongSource: BoundRuleInvocation<SourceContract> = {
	inputs: {
		// expect TS2739
		changed: conversation({ path: 'session.jsonl', format: 'codex_rollout_jsonl' }),
	},
	origin: { kind: 'direct' },
};
export const missingBinding: BoundRuleInvocation<SourceContract> = {
	// expect TS2741
	inputs: {},
	origin: { kind: 'direct' },
};

conversation({
	path: 'session.jsonl',
	// expect TS2322
	format: 'codex_jsonl',
});

const mapping = {
	format: 'example_jsonl',
	discriminator: '/event',
	records: { answer: { kind: 'assistant_message', text: '/body' } },
} as const;
const builtins = AdapterRegistry.builtins();
const registered = builtins.withAdapter(mapping);

// expect TS2322
registered.conversation({ path: '/trace', format: 'missing_jsonl' });
// expect TS2322
builtins.conversation({ path: '/trace', format: 'example_jsonl' });
// expect TS2345
registered.withAdapter(mapping);
// expect TS2322
registered.withAdapter({ ...mapping, format: 'codex_rollout_jsonl' });
registered.withAdapter({
	format: 'invalid_jsonl',
	discriminator: '/event',
	// expect TS2322
	records: { broken: { kind: 'tool_result', text: '/body' } },
});

export function ambiguousRegistration(
	union: 'first_jsonl' | 'second_jsonl',
	wide: string,
	open: `example_${number}`,
): void {
	// expect TS2322
	registered.withAdapter({ ...mapping, format: union });
	// expect TS2322
	registered.withAdapter({ ...mapping, format: wide });
	// expect TS2322
	registered.withAdapter({ ...mapping, format: open });
}

export function invalidSchemas(opaque: Record<string, unknown>): void {
	// expect TS2322
	registered.withAdapter({ ...mapping, format: 'invalid_root', schema: [] });
	// expect TS2322
	registered.withAdapter({ ...mapping, format: 'opaque_schema', schema: opaque });
	registered.withAdapter({
		...mapping,
		format: 'executable_schema',
		// expect TS2322
		schema: { type: 'object', properties: { body: { transform: () => true } } },
	});
	const incompleteMetadata = {
		...opaque,
		'~standard': { version: 1, vendor: 'example', validate: () => true },
	} as const;
	// expect TS2322
	registered.withAdapter({ ...mapping, format: 'missing_converter', schema: incompleteMetadata });
}
