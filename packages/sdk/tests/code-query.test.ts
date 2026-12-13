import assert from 'node:assert/strict';
import { test } from 'node:test';

import { query, forbid, type CodeQuery } from '../src/index.ts';
import { ownedDirectory, writeFiles } from './support/sdk-fixtures.ts';

const match = { language: 'TypeScript', pattern: 'fetch($ARG)' } as const;
const files = ['src/**/*.ts'];
// @ts-expect-error A structural rule and a short pattern are alternative selectors.
const conflict: CodeQuery = { root: '/', files, match: { ...match, rule: { kind: 'identifier' } } };

void test('captures are original UTF-8 ranges and policy uses the same snapshot', async (context) => {
	const directory = ownedDirectory('code-query');
	context.after(() => directory.remove());
	const source = '/* 🌐 é */\r\nfetch(\n new URL(path, base)\n); fetch(a,); fetch("🌿");';
	writeFiles(directory.path, { 'src/client.ts': 'fetch(ok);', 'src/panel.ts': source });
	const scope = { root: directory.path, files: [...files, 'src/panel.ts'], match };
	const result = await query(scope);
	assert.equal(result.kind, 'complete');
	assert.equal(result.files_scanned, 2);
	assert.deepEqual(
		result.matches.map((hit) => hit.captures['ARG']?.text),
		['ok', 'new URL(path, base)', 'a', '"🌿"'],
	);
	const bytes = Buffer.from(source);
	for (const hit of result.matches.slice(1)) {
		const argument = hit.captures['ARG'];
		assert.ok(argument);
		assert.equal(bytes.subarray(argument.byte_start, argument.byte_end).toString(), argument.text);
		assert.equal(bytes.subarray(hit.byte_start, hit.byte_end).toString(), hit.text);
		assert.ok(Object.isFrozen(argument));
	}
	writeFiles(directory.path, { 'src/panel.ts': '// removed' });
	const checked = forbid(result, { message: 'Use client', except: ['src/client.ts'] });
	assert.equal(checked.kind, 'complete');
	assert.deepEqual(
		checked.findings.map((hit) => [hit.path, hit.line]),
		[
			['src/panel.ts', 2],
			['src/panel.ts', 4],
			['src/panel.ts', 4],
		],
	);
	assert.equal(forbid(result, { message: 'ban', except: ['../oops'] }).kind, 'invalid');
	const next = await query(scope);
	assert.equal(next.kind, 'complete');
	assert.equal(next.matches.length, 1);
});

void test('scope, limits, cancellation and invalid input stay distinct from zero hits', async (context) => {
	const directory = ownedDirectory('query-state');
	context.after(() => directory.remove());
	writeFiles(directory.path, { 'src/a.ts': 'fetch(one); fetch(two);', 'src/b.ts': '// no calls' });
	const scope = { root: directory.path, files, match };
	assert.equal((await query({ ...conflict, root: directory.path })).kind, 'invalid');
	assert.equal((await query({ ...scope, files: ['../*.ts'] })).kind, 'invalid');
	assert.equal((await query({ ...scope, files: ['missing/*.ts'] })).kind, 'no_files');
	const zero = await query({ ...scope, files: ['src/b.ts'] });
	assert.equal(zero.kind, 'complete');
	assert.equal(zero.files_scanned, 1);
	assert.deepEqual(zero.matches, []);
	const budgets = [
		{ max_files: 1 },
		{ max_matches: 1 },
		{ max_total_bytes: 1 },
		{ max_file_bytes: 1 },
	];
	for (const partial of await Promise.all(budgets.map((limits) => query({ ...scope, limits })))) {
		assert.equal(partial.kind, 'incomplete');
		assert.equal(forbid(partial, { message: 'ban' }).kind, 'incomplete');
	}
	const [aborted, normal] = await Promise.all([
		query(scope, { signal: AbortSignal.abort() }),
		query({ ...scope, limits: { max_matches: 2 } }),
	]);
	assert.equal(aborted.kind, 'cancelled');
	assert.equal(normal.kind, 'complete');
	assert.equal(normal.matches.length, 2);
});

void test('a structural matcher selects the call through a comment and excludes other arities', async (context) => {
	const directory = ownedDirectory('structural-query');
	context.after(() => directory.remove());
	writeFiles(directory.path, {
		'src/a.ts': 'fetch /* x */ (a); client.fetch(b); fetch(); fetch(a,b);',
	});
	const result = await query({
		root: directory.path,
		files,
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
							has: { nthChild: 1, pattern: '$ARG' },
							not: { has: { nthChild: 2 } },
						},
					},
				],
			},
		},
	});
	assert.equal(result.kind, 'complete');
	assert.deepEqual(
		result.matches.map((hit) => hit.text),
		['fetch /* x */ (a)'],
	);
	assert.deepEqual(result.matches[0]?.captures, {
		ARG: { text: 'a', byte_start: 15, byte_end: 16 },
	});
});
