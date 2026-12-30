import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import * as wasm from '@ast-grep/wasm';
import { createPortableQuery, forbid } from '@sunstack/sdk/portable';

assert.deepEqual(readdirSync(new URL('./node_modules/@sunstack/', import.meta.url)), ['sdk']);
const query = createPortableQuery(wasm);
const encoder = new TextEncoder();
const text = '/* 🌳 café */\r\nfetch(a,); fetch("🌿");\nfetch(\n  new URL(path, base)\n);';
const path = 'src/panel.ts';
const sources = [
	{ path, bytes: encoder.encode(text) },
	{ path: 'src/client.ts', bytes: encoder.encode('fetch(ok);') },
];
const match = { language: 'TypeScript', pattern: 'fetch($ARG)' } as const;
await wasm.initializeTreeSitter();
assert.deepEqual(await query({ sources, match }), {
	kind: 'invalid',
	reason: 'unsupported_language',
});
const cappedScope = { sources, match, limits: { max_files: 1 } };
assert.deepEqual(await query(cappedScope), { kind: 'invalid', reason: 'unsupported_language' });
await wasm.registerDynamicLanguage({
	typescript: {
		libraryPath: fileURLToPath(
			import.meta.resolve('tree-sitter-typescript/tree-sitter-typescript.wasm'),
		),
	},
});
assert.deepEqual(await query({ ...cappedScope, sources: [...sources, ...sources] }), {
	kind: 'invalid',
	reason: 'invalid_source',
});
assert.deepEqual(
	await query({
		...cappedScope,
		match: { language: 'TypeScript', rule: { kind: 'missing_syntax_node_kind' } },
	}),
	{ kind: 'invalid', reason: 'invalid_selector' },
);
const tooMany = await query(cappedScope);
assert.equal(tooMany.kind, 'incomplete');
assert.equal(tooMany.reason, 'evidence_limit');
const pending = query({ sources, match });
sources[0]?.bytes.fill(0);
const result = await pending;
assert.equal(result.kind, 'complete');
assert.equal(result.files_scanned, 2);
assert.deepEqual(
	result.matches.map((hit) => hit.captures['ARG']?.text),
	['ok', 'a', '"🌿"', 'new URL(path, base)'],
);
const policy = forbid(result, { message: 'Use the client.', except: ['src/client.ts'] });
assert.equal(policy.kind, 'complete');
assert.deepEqual(
	policy.findings.map((hit) => [hit.path, hit.line]),
	[
		[path, 2],
		[path, 2],
		[path, 3],
	],
);
const bytes = Buffer.from(text);
for (const hit of policy.findings) {
	assert.equal(hit.content_identity, createHash('sha256').update(bytes).digest('hex'));
	const argument = hit.captures['ARG'];
	assert.ok(argument);
	for (const span of [hit, argument])
		assert.equal(bytes.subarray(span.byte_start, span.byte_end).toString(), span.text);
}
assert.equal((await query({ match, sources: [] })).kind, 'no_files');
const source = {
	path,
	bytes: encoder.encode('fetch /* x */ (a); client.fetch(b); fetch(); fetch(a,b);'),
};
assert.equal((await query({ match, sources: [source, source] })).kind, 'invalid');
assert.equal(
	(await query({ match, sources: [{ path: '../outside', bytes: source.bytes }] })).kind,
	'invalid',
);
const structured = await query({
	sources: [source],
	match: {
		language: 'TypeScript',
		rule: {
			kind: 'call_expression',
			all: [
				{ has: { field: 'function', kind: 'identifier', regex: '^fetch$' } },
				{
					has: {
						field: 'arguments',
						kind: 'arguments',
						has: { nthChild: 1n, pattern: '$ARG' },
						not: { has: { nthChild: 2 } },
					},
				},
			],
		},
	},
});
assert.equal(structured.kind, 'complete');
assert.deepEqual(
	structured.matches.map((hit) => hit.captures['ARG']?.text),
	['a'],
);
const sequence = await query({
	sources: [{ path, bytes: encoder.encode('fetch(a, /* x */ b);') }],
	match: { language: 'TypeScript', pattern: 'fetch($$$ARGS)' },
});
assert.equal(sequence.kind, 'complete');
assert.equal(sequence.matches[0]?.captures['ARGS']?.text, 'a, /* x */ b');
const badBytes = await query({ sources: [{ path, bytes: Uint8Array.of(255) }], match });
assert.equal(badBytes.kind, 'incomplete');
assert.equal(badBytes.reason, 'unsupported_encoding');
const capped = await query({ sources: [{ path, bytes }], match, limits: { max_matches: 2 } });
assert.equal(capped.kind, 'incomplete');
assert.equal(capped.reason, 'selector_limit');
assert.equal(forbid(capped, { message: 'Ban' }).kind, 'incomplete');
const abort = new AbortController();
const cancelled = query({ sources: [source], match }, { signal: abort.signal });
abort.abort();
assert.equal((await cancelled).kind, 'cancelled');
process.stdout.write('Portable query passed without a Sunstack native addon.\n');
