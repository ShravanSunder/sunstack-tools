/** Independent semantic oracles for SDK environment-only credential acquisition. */
import assert from 'node:assert/strict';

import {
	integer,
	record,
	requireLocalParity,
	requireUnavailableCounts,
	requireUnavailableResults,
	requireZeroDispatch,
	rows,
	status,
	text,
} from '../missing-credential/missing-checks.ts';
import type { AuthorizationLabel, CapturedAuthorizedRequest } from './env-credentials-http.ts';

export const NAMESPACED_ENV = 'SUNSTACK_OPENROUTER_API_KEY';
export const FALLBACK_ENV = 'OPENROUTER_API_KEY';

export interface EnvCaseSpec {
	readonly name: string;
	readonly namespaced: string | undefined;
	readonly fallback: string | undefined;
	readonly expectedAuth: 'namespaced' | 'fallback' | 'missing';
}

export const ENV_PRECEDENCE_CASES: readonly EnvCaseSpec[] = [
	{
		name: 'namespaced-only',
		namespaced: 'SYNTHETIC_NAMESPACED_ONLY',
		fallback: undefined,
		expectedAuth: 'namespaced',
	},
	{
		name: 'fallback-only',
		namespaced: undefined,
		fallback: 'SYNTHETIC_FALLBACK_ONLY',
		expectedAuth: 'fallback',
	},
	{
		name: 'namespaced-wins',
		namespaced: 'SYNTHETIC_NAMESPACED_ONLY',
		fallback: 'SYNTHETIC_FALLBACK_ONLY',
		expectedAuth: 'namespaced',
	},
	{
		name: 'blank-namespaced-falls-back',
		namespaced: '  \t\n ',
		fallback: 'SYNTHETIC_FALLBACK_ONLY',
		expectedAuth: 'fallback',
	},
	{
		name: 'both-absent',
		namespaced: undefined,
		fallback: undefined,
		expectedAuth: 'missing',
	},
	{
		name: 'both-blank',
		namespaced: ' \t ',
		fallback: '\n  ',
		expectedAuth: 'missing',
	},
];

const NO_KEYCHAIN_PATTERNS: readonly RegExp[] = [
	/(?:do not|don't|does not|doesn't|never|not)\s+(?:read|use|access|consult|check|fall\s+back\s+to|load(?:\s+from)?)\b[^.\n]*\bkeychain\b/iu,
	/\bkeychain\b[^.\n]*(?:not\s+(?:read|used|accessed|consulted|supported)|never\s+(?:read|used|accessed|consulted)|disabled)/iu,
];

const FORBIDDEN_CLI_KEYCHAIN_ADVICE: readonly RegExp[] = [
	/\bsunstack\s+credentials\s+save\b/iu,
	/\bapprove\s+(?:store|keychain)\s+access\b/iu,
	/\bneed\s+keychain\s+approval\b/iu,
];

export function serializeExactJson(value: unknown): string {
	return JSON.stringify(value, (_key, item: unknown) =>
		typeof item === 'bigint' ? item.toString() : item,
	);
}

/** Reject any appearance of synthetic secret values in returned SDK outcomes or diagnostics. */
export function requireNoSecretLeak(
	value: unknown,
	syntheticSecrets: readonly string[],
	label: string,
): void {
	const serialized = serializeExactJson(value);
	for (const secret of syntheticSecrets) {
		assert.ok(secret.trim().length > 0, 'Empty secret in leak check');
		assert.ok(!serialized.includes(secret), `${label}: leaked credential value in output`);
	}
}

/** Every captured request in a keyed slice must carry the exact expected synthetic Authorization label. */
export function requireAuthorizedRequests(
	captures: readonly CapturedAuthorizedRequest[],
	expected: Exclude<AuthorizationLabel, 'absent' | 'unexpected'>,
	label: string,
): void {
	assert.ok(captures.length > 0, `${label}: expected at least one real loopback HTTP request`);
	for (const capture of captures) {
		assert.equal(capture.authorizationPresent, true, `${label}: request lacked Authorization`);
		assert.equal(
			capture.authorizationLabel,
			expected,
			`${label}: expected ${expected} Authorization header, saw ${capture.authorizationLabel}`,
		);
	}
}

const NAMESPACED_ENV_PATTERN = /(?<![A-Z0-9_])SUNSTACK_OPENROUTER_API_KEY(?![A-Z0-9_])/u;
const FALLBACK_ENV_PATTERN = /(?<![A-Z0-9_])OPENROUTER_API_KEY(?![A-Z0-9_])/u;

/** Missing-credential SDK feedback must name both env vars, state SDK does not read Keychain, and omit CLI Keychain-approval advice. */
export function requireSdkMissingCredentialFeedback(
	messages: readonly string[],
	label: string,
): void {
	const actionable = messages.filter((message) => {
		const hasBothVars = NAMESPACED_ENV_PATTERN.test(message) && FALLBACK_ENV_PATTERN.test(message);
		const statesNoKeychain = NO_KEYCHAIN_PATTERNS.some((pattern) => pattern.test(message));
		return hasBothVars && statesNoKeychain;
	});
	assert.ok(
		actionable.length > 0,
		`${label}: missing actionable SDK credential feedback naming ${NAMESPACED_ENV}, ${FALLBACK_ENV}, and no-Keychain behavior`,
	);
	for (const message of messages) {
		for (const forbidden of FORBIDDEN_CLI_KEYCHAIN_ADVICE) {
			assert.ok(
				!forbidden.test(message),
				`${label}: SDK feedback must not instruct Keychain save/approval: ${message}`,
			);
		}
	}
}

export function requireKeylessRunOutcome(options: {
	readonly outcome: unknown;
	readonly mechanicalBaseline: unknown;
	readonly localNames: readonly string[];
	readonly judgedNames: readonly string[];
	readonly expectedFindings: number;
	readonly expectedSha256: string;
	readonly captures: readonly CapturedAuthorizedRequest[];
	readonly label: string;
}): void {
	const outcome = record(options.outcome);
	assert.equal(
		outcome['kind'],
		'incomplete',
		`${options.label}: expected incomplete partial run, got ${String(outcome['kind'])}`,
	);
	const report = record(outcome['report']);
	assert.equal(status(report), 'incomplete');
	requireLocalParity({
		mechanical: options.mechanicalBaseline,
		mixed: report,
		names: options.localNames,
		expectedFindings: options.expectedFindings,
		expectedSha256: options.expectedSha256,
	});
	requireUnavailableResults(
		report,
		new Map(options.judgedNames.map((name) => [name, 'credential_unavailable'])),
	);
	requireUnavailableCounts(report);
	requireZeroDispatch(report, options.captures);
	const credentialDiagnostics = rows(report['diagnostics']).filter(
		(entry) => entry['code'] === 'credential_missing',
	);
	assert.ok(
		credentialDiagnostics.length > 0,
		`${options.label}: incomplete run report lacks credential_missing diagnostic`,
	);
	requireSdkMissingCredentialFeedback(
		credentialDiagnostics.map((entry) => text(entry['message'])),
		options.label,
	);
}

export function requireKeyedRunOutcome(options: {
	readonly outcome: unknown;
	readonly captures: readonly CapturedAuthorizedRequest[];
	readonly expectedAuth: 'namespaced' | 'fallback';
	readonly label: string;
}): void {
	const outcome = record(options.outcome);
	assert.equal(
		outcome['kind'],
		'completed',
		`${options.label}: expected completed run, got ${String(outcome['kind'])}`,
	);
	const report = record(outcome['report']);
	assert.ok(
		integer(record(report['usage'])['model_requests']) > 0n,
		`${options.label}: keyed run recorded zero model requests`,
	);
	requireAuthorizedRequests(options.captures, options.expectedAuth, options.label);
}

export function requireKeylessInspectOutcome(options: {
	readonly outcome: unknown;
	readonly captures: readonly CapturedAuthorizedRequest[];
	readonly label: string;
}): void {
	const outcome = record(options.outcome);
	assert.equal(options.captures.length, 0, `${options.label}: keyless inspect dispatched HTTP`);
	assert.equal(
		outcome['kind'],
		'invalid',
		`${options.label}: model-backed keyless inspect must be invalid`,
	);
	assert.ok(!('report' in outcome), `${options.label}: invalid inspect invented a report`);
	const diagnostics = rows(outcome['diagnostics']);
	const credentialDiagnostics = diagnostics.filter(
		(entry) => entry['code'] === 'credential_missing',
	);
	assert.ok(
		credentialDiagnostics.length > 0,
		`${options.label}: keyless model inspect lacked credential_missing diagnostic`,
	);
	requireSdkMissingCredentialFeedback(
		credentialDiagnostics.map((entry) => text(entry['message'])),
		options.label,
	);
}

export function requireKeyedInspectOutcome(options: {
	readonly outcome: unknown;
	readonly captures: readonly CapturedAuthorizedRequest[];
	readonly expectedAuth: 'namespaced' | 'fallback';
	readonly label: string;
}): void {
	const outcome = record(options.outcome);
	assert.equal(
		outcome['kind'],
		'inspected',
		`${options.label}: keyed model inspect must be inspected`,
	);
	requireAuthorizedRequests(options.captures, options.expectedAuth, options.label);
}

export function requireKeylessGeneralRuleOutcome(options: {
	readonly outcome: unknown;
	readonly captures: readonly CapturedAuthorizedRequest[];
	readonly label: string;
}): void {
	const outcome = record(options.outcome);
	assert.equal(
		options.captures.length,
		0,
		`${options.label}: keyless general-rule call dispatched HTTP`,
	);
	assert.equal(
		outcome['kind'],
		'invalid',
		`${options.label}: keyless general-rule call must be invalid`,
	);
	const items = rows(record(outcome['diagnostics'])['items']);
	assert.ok(items.length > 0, `${options.label}: keyless general-rule outcome had no diagnostics`);
	requireSdkMissingCredentialFeedback(
		items.map((entry) => text(entry['guidance'])),
		options.label,
	);
}

export function requireKeyedGeneralRuleOutcome(options: {
	readonly outcome: unknown;
	readonly captures: readonly CapturedAuthorizedRequest[];
	readonly expectedAuth: 'namespaced' | 'fallback';
	readonly label: string;
}): void {
	const outcome = record(options.outcome);
	assert.equal(
		outcome['kind'],
		'complete_report',
		`${options.label}: keyed general-rule evaluation must be complete_report`,
	);
	requireAuthorizedRequests(options.captures, options.expectedAuth, options.label);
}

export function requireDataOnlyConfigRefusal(outcomeValue: unknown, label: string): void {
	const outcome = record(outcomeValue);
	assert.equal(
		outcome['kind'],
		'invalid',
		`${label}: configuration carrying credential field must be refused as invalid`,
	);
	const diagnostics = rows(outcome['diagnostics']);
	assert.ok(
		diagnostics.some((entry) => entry['code'] === 'unknown_field'),
		`${label}: expected unknown_field diagnostic for secret/env configuration field`,
	);
}
