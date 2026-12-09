/** Synthetic fixtures for SDK run, model-backed inspect, and direct/admitted general-rule calls. */
import { createHash } from 'node:crypto';
import filesystem from 'node:fs';
import path from 'node:path';

import { writeJson, type JsonObject } from '../rulebook/rulebook-fixture-support.ts';

export const sourceFile = 'docs/one.md';
export const sourceText = 'Synthetic SDK env credential sample.\n';
export const sourceDigest = createHash('sha256').update(sourceText).digest('hex');
export const localRuleNames = ['local_rule'] as const;
export const judgedRuleNames = ['judged_rule'] as const;

export function writeLintFixture(
	root: string,
	endpoint: string,
	mode: 'mechanical' | 'mixed' | 'selection',
): void {
	for (const directory of ['docs', 'evidence/rules']) {
		filesystem.mkdirSync(path.join(root, directory), { recursive: true });
	}
	filesystem.writeFileSync(path.join(root, sourceFile), sourceText);
	filesystem.writeFileSync(path.join(root, 'evidence/sgconfig.yml'), 'ruleDirs: [rules]\n');
	filesystem.writeFileSync(
		path.join(root, 'evidence/rules/paragraph.yml'),
		'id: paragraph\nlanguage: Markdown\nrule: {kind: paragraph}\n',
	);
	const entries: JsonObject = {
		K001: {
			name: 'local_rule',
			evidence: 'paragraph',
			severity: 'error',
			decision: {
				start: 'local',
				steps: {
					local: {
						mechanical_check: { tool: 'regex', field: 'body', pattern: '^NEVER' },
						yes: 'pass',
						['no']: { finding: 'Local mechanical finding.', ['at']: 'body' },
					},
				},
			},
		},
	};
	if (mode !== 'mechanical') {
		entries['K002'] = {
			name: 'judged_rule',
			evidence: 'paragraph',
			severity: 'error',
			questions: {
				verdict: {
					type: 'noul',
					instructions: { check: 'body', task: 'Does this synthetic paragraph comply?' },
				},
			},
			decision: {
				start: 'judge',
				steps: {
					judge: {
						ask: 'verdict',
						yes_at_or_above: 0.8,
						no_at_or_below: 0.2,
						yes: 'pass',
						['no']: { finding: 'Judged finding.' },
						uncertain: 'uncertain',
					},
				},
			},
		};
	}
	const kinds: JsonObject = {
		paragraph: { rule: 'paragraph', fields: { body: { from: 'remainder' } } },
	};
	if (mode === 'selection') {
		kinds['selected'] = {
			rule: 'paragraph',
			fields: { body: { from: 'remainder' } },
			select: {
				question: {
					type: 'noul',
					instructions: { check: 'body', task: 'Select this synthetic paragraph?' },
				},
				yes_at_or_above: 0.8,
				no_at_or_below: 0.2,
			},
		};
	}
	writeJson(path.join(root, 'rules.json'), entries);
	filesystem.writeFileSync(
		path.join(root, 'rulebook.md'),
		Object.keys(entries)
			.map((marker) => `Synthetic rule. <!-- ${marker} -->\n`)
			.join('\n'),
	);
	writeJson(path.join(root, 'sunstack.lint.json'), {
		marker_prefix: 'K',
		check: { files: [sourceFile] },
		decision_model: { model: 'jev-latest', endpoint },
		limits: { max_model_requests: 10, max_concurrent_requests: 1 },
		rulebook: [{ markdown: 'rulebook.md', rules: 'rules.json' }],
		evidence: { ast_grep: 'evidence/sgconfig.yml', kinds },
	});
}

export interface GeneralRulesFixture {
	readonly root: string;
	readonly directInput: Record<string, unknown>;
	readonly loadRequest: Record<string, unknown>;
	readonly boundInvocation: Record<string, unknown>;
	readonly evidencePlan: Record<string, unknown>;
}

export function writeGeneralRulesFixture(root: string, endpoint: string): GeneralRulesFixture {
	filesystem.mkdirSync(root, { recursive: true });
	const sampleFile = 'sample.ts';
	filesystem.writeFileSync(path.join(root, sampleFile), 'console.log("SYNTHETIC_GENERAL");\n');
	writeJson(path.join(root, 'set.json'), {
		schema_version: 1,
		name: 'env-cred-fixture',
		description: 'Synthetic general rules env credential fixture',
		inputs: { subject: { kind: 'document' } },
		applicability: [],
		common_ruleset_instructions: null,
		rule_paths: ['rules.jsonl'],
	});
	filesystem.writeFileSync(
		path.join(root, 'rules.jsonl'),
		`${JSON.stringify({
			rule_id: 'selected',
			evidence: [
				{
					id: 'target',
					input: 'subject',
					select: { kind: 'markdown_units', mode: 'unit', units: ['paragraph'] },
				},
				{
					id: 'ast_matches',
					input: 'subject',
					select: { kind: 'ast_pattern', language: 'TypeScript', pattern: 'console.log($$$ARGS)' },
				},
			],
			target: 'target',
			applicability: [],
			questions: {},
			verdict: {
				kind: 'noul',
				question: { type: 'noul', instructions: 'Check synthetic general rule input' },
				threshold: 0.8,
			},
		})}\n`,
	);
	const subject = { kind: 'document', repository: 'fixture', path: sampleFile };
	const repositories = [
		{
			key: 'fixture',
			root,
			input_paths: [{ kind: 'exact', path: sampleFile }],
			change_scope: { kind: 'full' },
		},
	];
	const profile = {
		definition_root: root,
		repositories,
		discovery: { kind: 'none' },
		package_bindings: [],
		payload_schemas: [],
		cursors: [],
		execution: { speculation: 'off', max_concurrent_requests: 2n },
		limits: {
			max_files: 8n,
			max_file_bytes: 65536n,
			max_total_bytes: 131072n,
			max_matches: 20n,
			max_transcript_bytes: 65536n,
			include_ignored: false,
		},
		backend: { kind: 'jev_openrouter', endpoint, model: 'jev-latest' },
		attempts: {
			attempt_timeout_ms: 4000n,
			retry_count: 0,
			initial_backoff_ms: 100n,
			max_backoff_ms: 1000n,
			max_response_bytes: 65536n,
		},
		request_budget: {
			max_input_tokens: 100000n,
			max_request_bytes: 100000n,
			max_questions: 20n,
			max_requests: 20n,
			safety_margin_tokens: 32n,
			accounting_policy: 'allow_estimated',
		},
	};
	return {
		root,
		directInput: {
			definition_root: root,
			definitions: {
				kind: 'rule_sets',
				rule_sets: [{ path: 'set.json', binding_groups: [{ bindings: { subject } }] }],
			},
			repositories,
			payload_schemas: [],
			cursors: [],
			origin: { kind: 'direct' },
			execution: profile.execution,
			limits: profile.limits,
			backend: profile.backend,
			attempts: profile.attempts,
			request_budget: profile.request_budget,
		},
		loadRequest: {
			path: 'set.json',
			inputContract: { subject: { kind: 'document' } },
			profile,
		},
		boundInvocation: {
			inputs: { subject },
			origin: { kind: 'direct' },
		},
		evidencePlan: {
			repositories,
			sources: { subject },
			payload_schemas: [],
			cursors: [],
			declarations: [
				{
					id: 'selected',
					input: 'subject',
					requirement: 'required',
					select: { kind: 'ast_pattern', language: 'TypeScript', pattern: 'console.log($$$ARGS)' },
				},
			],
			native_queries: [],
			package_bindings: [],
			limits: profile.limits,
			discovery: { kind: 'none' },
		},
	};
}
