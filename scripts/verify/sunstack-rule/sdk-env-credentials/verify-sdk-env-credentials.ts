/** Lasting SDK environment-only credential acquisition journey; exit 3 retains native/CLI joins. */
import assert from 'node:assert/strict';
import filesystem from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { record, rows } from '../missing-credential/missing-checks.ts';
import { runSequence } from '../rulebook/rulebook-fixture-support.ts';
import { boundedSdkWait } from '../sdk/sdk-controlled-backend.ts';
import { containedPath, saveSdkEvidence } from '../sdk/sdk-target.ts';
import {
	ENV_PRECEDENCE_CASES,
	FALLBACK_ENV,
	NAMESPACED_ENV,
	requireDataOnlyConfigRefusal,
	requireKeyedGeneralRuleOutcome,
	requireKeyedInspectOutcome,
	requireKeyedRunOutcome,
	requireKeylessGeneralRuleOutcome,
	requireKeylessInspectOutcome,
	requireKeylessRunOutcome,
	requireNoSecretLeak,
	type EnvCaseSpec,
} from './env-credentials-checks.ts';
import {
	judgedRuleNames,
	localRuleNames,
	sourceDigest,
	writeGeneralRulesFixture,
	writeLintFixture,
} from './env-credentials-fixtures.ts';
import { EnvCredentialsBackend } from './env-credentials-http.ts';
import {
	confirmEnvCredentialsTarget,
	envCredentialsTargetSchema,
	loadEnvCredentialsSdk,
	type EnvSdkExports,
	type EnvSdkRulesExports,
} from './env-credentials-target.ts';

const SYNTHETIC_NAMESPACED_TOKEN = 'SYNTHETIC_NAMESPACED_ONLY';
const SYNTHETIC_FALLBACK_TOKEN = 'SYNTHETIC_FALLBACK_ONLY';
const SYNTHETIC_SECRETS = [SYNTHETIC_NAMESPACED_TOKEN, SYNTHETIC_FALLBACK_TOKEN] as const;

const HELP_TEXT = `Verify SDK environment-only credential acquisition across run, model-backed inspect,
direct evaluateRules, and admitted rule-set evaluateRules.
Usage (from monorepo root):
  node scripts/verify/sunstack-rule/sdk-env-credentials/verify-sdk-env-credentials.ts \\
    --target <absolute target JSON: kind "workspace" or "installed"> \\
    --evidence <new absolute directory outside source/consumer>
Target JSON uses envCredentialsTargetSchema in env-credentials-target.ts and pins
exact sourceRoot/commit, SDK index and rules entries, matched native addon SHA-256,
release, contractRevision, and host platform/arch/libc cell.
Refuses inherited SUNSTACK_OPENROUTER_API_KEY and OPENROUTER_API_KEY, disables the
OS credential store in-process so real Keychain is never touched even on a regressed
build, uses synthetic loopback tokens only, never writes raw Authorization headers
to evidence, and restores all touched environment variables on exit.
Exit 3 is expected partial coverage (native OS-store trap, CLI fallback, hosted
inference, and other platform cells remain explicit independent joins). Assertion,
setup, or target drift exits nonzero with failure.json saved.
`;

function applyEnvironment(spec: Pick<EnvCaseSpec, 'namespaced' | 'fallback'>): void {
	if (spec.namespaced === undefined) delete process.env[NAMESPACED_ENV];
	else process.env[NAMESPACED_ENV] = spec.namespaced;
	if (spec.fallback === undefined) delete process.env[FALLBACK_ENV];
	else process.env[FALLBACK_ENV] = spec.fallback;
}

async function runSdkCall(
	sdk: EnvSdkExports,
	configuration: unknown,
	root: string,
	label: string,
): Promise<unknown> {
	const controller = new AbortController();
	const pending = sdk.run(configuration, {
		root,
		scope: { kind: 'all' },
		signal: controller.signal,
	});
	try {
		return await boundedSdkWait(pending, label);
	} finally {
		controller.abort();
		await boundedSdkWait(Promise.allSettled([pending]), `${label} settlement`);
	}
}

async function inspectSdkCall(
	sdk: EnvSdkExports,
	configuration: unknown,
	root: string,
	label: string,
): Promise<unknown> {
	const controller = new AbortController();
	const pending = sdk.inspect(configuration, {
		root,
		scope: { kind: 'all' },
		signal: controller.signal,
	});
	try {
		return await boundedSdkWait(pending, label);
	} finally {
		controller.abort();
		await boundedSdkWait(Promise.allSettled([pending]), `${label} settlement`);
	}
}

async function loadLintConfig(
	sdk: EnvSdkExports,
	directory: string,
	label: string,
): Promise<unknown> {
	const loaded = record(await boundedSdkWait(sdk.load({ directory }), label));
	assert.equal(loaded['kind'], 'loaded', `${label}: expected loaded configuration`);
	return loaded['value'];
}

async function exerciseEntryPoints(options: {
	readonly sdk: EnvSdkExports;
	readonly rules: EnvSdkRulesExports;
	readonly backend: EnvCredentialsBackend;
	readonly evidence: string;
}): Promise<Record<string, unknown>> {
	const { sdk, rules, backend, evidence } = options;
	const fixtureRoot = path.join(evidence, 'fixtures');
	const lintRoot = path.join(fixtureRoot, 'lint');
	const selectionRoot = path.join(fixtureRoot, 'lint-selection');
	const generalRoot = path.join(fixtureRoot, 'general-rules');

	writeLintFixture(lintRoot, backend.endpoint, 'mechanical');
	writeLintFixture(selectionRoot, backend.endpoint, 'selection');
	const general = writeGeneralRulesFixture(generalRoot, backend.endpoint);

	applyEnvironment({ namespaced: undefined, fallback: undefined });
	const mechanicalConfig = await loadLintConfig(sdk, lintRoot, 'load mechanical');
	const selectionConfig = await loadLintConfig(sdk, selectionRoot, 'load selection');

	// Keyless controls must succeed without any environment key and zero HTTP.
	const keylessBefore = backend.captures.length;
	const mechanicalOutcome = record(
		await runSdkCall(sdk, mechanicalConfig, lintRoot, 'mechanical baseline run'),
	);
	assert.equal(mechanicalOutcome['kind'], 'completed', 'Mechanical baseline must complete keyless');
	const mechanicalBaseline = record(mechanicalOutcome['report']);

	const staticInspectOutcome = record(
		await inspectSdkCall(sdk, mechanicalConfig, lintRoot, 'keyless static inspect'),
	);
	assert.equal(staticInspectOutcome['kind'], 'inspected', 'Static inspect must succeed keyless');
	assert.ok(rows(record(staticInspectOutcome['report'])['pieces']).length > 0);

	// Rewrite the same lint root for mixed rules so authored rulebook origins match exactly.
	writeLintFixture(lintRoot, backend.endpoint, 'mixed');
	const mixedConfig = await loadLintConfig(sdk, lintRoot, 'load mixed');

	const checkOutcome = record(await boundedSdkWait(sdk.check(mixedConfig), 'keyless check'));
	assert.equal(checkOutcome['kind'], 'valid', 'Static check must succeed keyless');

	const evidenceOutcome = record(
		await boundedSdkWait(rules.inspectEvidence(general.evidencePlan), 'keyless inspectEvidence'),
	);
	assert.equal(evidenceOutcome['kind'], 'prepared', 'inspectEvidence must succeed keyless');

	const directPreview = record(
		await boundedSdkWait(rules.prepareRules(general.directInput), 'keyless direct prepareRules'),
	);
	assert.equal(directPreview['kind'], 'ready_single', 'Direct prepareRules must succeed keyless');

	const admittedLoad = record(
		await boundedSdkWait(rules.loadRuleSet(general.loadRequest), 'keyless loadRuleSet'),
	);
	assert.equal(admittedLoad['kind'], 'ready', 'loadRuleSet must succeed keyless');
	const admittedRuleSet = admittedLoad['ruleSet'];

	const admittedPreview = record(
		await boundedSdkWait(
			rules.prepareRules(admittedRuleSet, general.boundInvocation),
			'keyless admitted prepareRules',
		),
	);
	assert.equal(
		admittedPreview['kind'],
		'ready_single',
		'Admitted prepareRules must succeed keyless',
	);

	const preAbort = new AbortController();
	preAbort.abort();
	const cancelledRun = record(
		await boundedSdkWait(
			sdk.run(mixedConfig, { root: lintRoot, scope: { kind: 'all' }, signal: preAbort.signal }),
			'keyless pre-aborted run',
		),
	);
	assert.equal(cancelledRun['kind'], 'cancelled', 'Pre-aborted run must stay cancelled');

	// Data-only configuration: secret/env fields must be refused as unknown_field.
	const capturedConfig = record(record(mixedConfig)['configuration']);
	const decisionModel = record(capturedConfig['decision_model']);
	const withSecretField = {
		...capturedConfig,
		decision_model: { ...decisionModel, api_key: 'SYNTHETIC_FORBIDDEN_CONFIG_KEY' },
	};
	const configRefusal = await boundedSdkWait(sdk.check(withSecretField), 'data-only config check');
	requireDataOnlyConfigRefusal(configRefusal, 'decision_model.api_key');

	assert.equal(backend.captures.length, keylessBefore, 'Keyless controls dispatched HTTP');

	// Matrix across all 4 SDK inference entry points.
	const matrixSummary: Record<string, unknown> = {};
	await runSequence(ENV_PRECEDENCE_CASES, async (spec) => {
		applyEnvironment(spec);
		const caseSummary: Record<string, unknown> = {};

		// 1. sdk.run (mixed mechanical + judged)
		const runStart = backend.captures.length;
		const runOutcome = await runSdkCall(sdk, mixedConfig, lintRoot, `run:${spec.name}`);
		const runCaptures = backend.captures.slice(runStart);
		requireNoSecretLeak(runOutcome, SYNTHETIC_SECRETS, `run:${spec.name}`);
		if (spec.expectedAuth === 'missing') {
			requireKeylessRunOutcome({
				outcome: runOutcome,
				mechanicalBaseline,
				localNames: localRuleNames,
				judgedNames: judgedRuleNames,
				expectedFindings: 1,
				expectedSha256: sourceDigest,
				captures: runCaptures,
				label: `run:${spec.name}`,
			});
		} else {
			requireKeyedRunOutcome({
				outcome: runOutcome,
				captures: runCaptures,
				expectedAuth: spec.expectedAuth,
				label: `run:${spec.name}`,
			});
		}
		caseSummary['run'] = {
			kind: record(runOutcome)['kind'],
			requests: runCaptures.length,
			authLabels: runCaptures.map((item) => item.authorizationLabel),
		};

		// 2. sdk.inspect (model-backed selection)
		const inspectStart = backend.captures.length;
		const inspectOutcome = await inspectSdkCall(
			sdk,
			selectionConfig,
			selectionRoot,
			`inspect:${spec.name}`,
		);
		const inspectCaptures = backend.captures.slice(inspectStart);
		requireNoSecretLeak(inspectOutcome, SYNTHETIC_SECRETS, `inspect:${spec.name}`);
		if (spec.expectedAuth === 'missing') {
			requireKeylessInspectOutcome({
				outcome: inspectOutcome,
				captures: inspectCaptures,
				label: `inspect:${spec.name}`,
			});
		} else {
			requireKeyedInspectOutcome({
				outcome: inspectOutcome,
				captures: inspectCaptures,
				expectedAuth: spec.expectedAuth,
				label: `inspect:${spec.name}`,
			});
		}
		caseSummary['inspect'] = {
			kind: record(inspectOutcome)['kind'],
			requests: inspectCaptures.length,
			authLabels: inspectCaptures.map((item) => item.authorizationLabel),
		};

		// 3. @sunstack/sdk/rules direct evaluateRules
		const directStart = backend.captures.length;
		const directOutcome = await boundedSdkWait(
			rules.evaluateRules(general.directInput),
			`evaluateRules(direct):${spec.name}`,
		);
		const directCaptures = backend.captures.slice(directStart);
		requireNoSecretLeak(directOutcome, SYNTHETIC_SECRETS, `evaluateRules(direct):${spec.name}`);
		if (spec.expectedAuth === 'missing') {
			requireKeylessGeneralRuleOutcome({
				outcome: directOutcome,
				captures: directCaptures,
				label: `evaluateRules(direct):${spec.name}`,
			});
		} else {
			requireKeyedGeneralRuleOutcome({
				outcome: directOutcome,
				captures: directCaptures,
				expectedAuth: spec.expectedAuth,
				label: `evaluateRules(direct):${spec.name}`,
			});
		}
		caseSummary['evaluateRulesDirect'] = {
			kind: record(directOutcome)['kind'],
			requests: directCaptures.length,
			authLabels: directCaptures.map((item) => item.authorizationLabel),
		};

		// 4. @sunstack/sdk/rules admitted rule-set evaluateRules
		const admittedStart = backend.captures.length;
		const admittedOutcome = await boundedSdkWait(
			rules.evaluateRules(admittedRuleSet, general.boundInvocation),
			`evaluateRules(admitted):${spec.name}`,
		);
		const admittedCaptures = backend.captures.slice(admittedStart);
		requireNoSecretLeak(admittedOutcome, SYNTHETIC_SECRETS, `evaluateRules(admitted):${spec.name}`);
		if (spec.expectedAuth === 'missing') {
			requireKeylessGeneralRuleOutcome({
				outcome: admittedOutcome,
				captures: admittedCaptures,
				label: `evaluateRules(admitted):${spec.name}`,
			});
		} else {
			requireKeyedGeneralRuleOutcome({
				outcome: admittedOutcome,
				captures: admittedCaptures,
				expectedAuth: spec.expectedAuth,
				label: `evaluateRules(admitted):${spec.name}`,
			});
		}
		caseSummary['evaluateRulesAdmitted'] = {
			kind: record(admittedOutcome)['kind'],
			requests: admittedCaptures.length,
			authLabels: admittedCaptures.map((item) => item.authorizationLabel),
		};

		matrixSummary[spec.name] = caseSummary;
	});

	return {
		keylessControls: {
			mechanicalRun: mechanicalOutcome['kind'],
			check: checkOutcome['kind'],
			staticInspect: staticInspectOutcome['kind'],
			inspectEvidence: evidenceOutcome['kind'],
			directPreview: directPreview['kind'],
			admittedLoad: admittedLoad['kind'],
			admittedPreview: admittedPreview['kind'],
			preAbortedRun: cancelledRun['kind'],
			dataOnlyConfigRefusal: record(configRefusal)['kind'],
		},
		matrix: matrixSummary,
	};
}

async function main(): Promise<void> {
	const { values } = parseArgs({
		strict: true,
		options: {
			help: { type: 'boolean' },
			target: { type: 'string' },
			evidence: { type: 'string' },
		},
	});
	if (values.help) {
		process.stdout.write(HELP_TEXT);
		return;
	}
	assert.ok(values.target && path.isAbsolute(values.target), 'Supply absolute --target JSON path');
	assert.ok(
		values.evidence && path.isAbsolute(values.evidence),
		'Supply new absolute --evidence directory path',
	);
	const evidence = values.evidence;
	const target = envCredentialsTargetSchema.parse(
		JSON.parse(filesystem.readFileSync(values.target, 'utf8')),
	);
	assert.ok(!containedPath(target.sourceRoot, evidence), 'Evidence must sit outside sourceRoot');
	if (target.kind === 'installed') {
		assert.ok(
			!containedPath(target.consumerRoot, evidence),
			'Evidence must sit outside consumerRoot',
		);
	}
	assert.ok(
		!process.env[NAMESPACED_ENV] && !process.env[FALLBACK_ENV],
		`Refuse inherited ${NAMESPACED_ENV} or ${FALLBACK_ENV}`,
	);
	confirmEnvCredentialsTarget(target);
	filesystem.mkdirSync(evidence, { recursive: false });
	saveSdkEvidence(path.join(evidence, 'target.json'), {
		target,
		node: process.version,
		platform: process.platform,
		arch: process.arch,
	});

	const priorNamespaced = process.env[NAMESPACED_ENV];
	const priorFallback = process.env[FALLBACK_ENV];
	const priorStore = process.env['SUNSTACK_CREDENTIAL_STORE'];
	const backend = new EnvCredentialsBackend({
		namespacedToken: SYNTHETIC_NAMESPACED_TOKEN,
		fallbackToken: SYNTHETIC_FALLBACK_TOKEN,
	});
	let started = false;
	try {
		delete process.env[NAMESPACED_ENV];
		delete process.env[FALLBACK_ENV];
		// Never touch real Keychain even if run against a regressed build; OS-store non-access
		// with store enabled stays an explicit native injected-store-trap join.
		process.env['SUNSTACK_CREDENTIAL_STORE'] = 'off';

		await backend.start();
		started = true;
		const loaded = await loadEnvCredentialsSdk(target);
		saveSdkEvidence(path.join(evidence, 'native-contract.json'), loaded.contract);

		const observations = await exerciseEntryPoints({
			sdk: loaded.sdk,
			rules: loaded.rules,
			backend,
			evidence,
		});
		assert.deepEqual(backend.errors, [], 'Controlled HTTP backend recorded errors');
		confirmEnvCredentialsTarget(target);

		saveSdkEvidence(path.join(evidence, 'observations.json'), observations);
		saveSdkEvidence(path.join(evidence, 'receipt.json'), {
			journey: 'sdk-env-credentials',
			coverage: 'partial',
			targetKind: target.kind,
			sourceCommit: target.commit,
			release: target.release,
			contractRevision: target.contractRevision,
			observed: [
				'public Node SDK run, model-backed inspect, direct evaluateRules, and admitted evaluateRules with fresh matched addon',
				'SUNSTACK_OPENROUTER_API_KEY only, OPENROUTER_API_KEY only, namespaced precedence, blank namespaced fallback, both absent, and both whitespace-only',
				'actionable missing-credential feedback naming both env vars and no-Keychain behavior without CLI Keychain-approval advice',
				'preserved mechanical findings parity, keyless check/static inspect/loadRuleSet/prepareRules/inspectEvidence/pre-abort, data-only config refusal, and zero secret leaks',
			],
			gaps: [
				'native injected OS-store trap/policy proof at provider_credentials and all four SDK host entries with store enabled (including interactive terminal)',
				'CLI lint, exec, and credentials save env precedence and OS-store fallback proof through injected store seam',
				'hosted OpenRouter inference (controlled loopback proves routing and header precedence only)',
				'other platform/architecture cells beyond this host',
			],
		});
		process.stdout.write(`sdk-env-credentials: partial coverage recorded at ${evidence}\n`);
		process.exitCode = 3;
	} catch (error) {
		saveSdkEvidence(path.join(evidence, 'failure.json'), {
			message: error instanceof Error ? error.message : 'Unknown verification failure',
			stack: error instanceof Error ? error.stack : undefined,
		});
		throw error;
	} finally {
		try {
			if (started) await backend.close();
		} finally {
			if (priorNamespaced === undefined) delete process.env[NAMESPACED_ENV];
			else process.env[NAMESPACED_ENV] = priorNamespaced;
			if (priorFallback === undefined) delete process.env[FALLBACK_ENV];
			else process.env[FALLBACK_ENV] = priorFallback;
			if (priorStore === undefined) delete process.env['SUNSTACK_CREDENTIAL_STORE'];
			else process.env['SUNSTACK_CREDENTIAL_STORE'] = priorStore;
			saveSdkEvidence(path.join(evidence, 'controlled-http.json'), {
				captures: backend.captures.map((item) => ({
					authorizationPresent: item.authorizationPresent,
					authorizationLabel: item.authorizationLabel,
					bodyBytes: Buffer.byteLength(item.raw, 'utf8'),
				})),
				errors: backend.errors,
			});
		}
	}
}

void main().catch((error: unknown) => {
	process.stderr.write(
		`SDK env-credentials journey failed: ${error instanceof Error ? error.message : 'unknown error'}\n`,
	);
	process.exitCode = 1;
});
