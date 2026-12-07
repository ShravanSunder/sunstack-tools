import { describe, expect, it } from 'vitest';

import {
	FALLBACK_ENV,
	NAMESPACED_ENV,
	requireAuthorizedRequests,
	requireDataOnlyConfigRefusal,
	requireKeyedGeneralRuleOutcome,
	requireKeyedInspectOutcome,
	requireKeyedRunOutcome,
	requireKeylessGeneralRuleOutcome,
	requireKeylessInspectOutcome,
	requireKeylessRunOutcome,
	requireNoSecretLeak,
	requireSdkMissingCredentialFeedback,
} from './env-credentials-checks.ts';
import type { CapturedAuthorizedRequest } from './env-credentials-http.ts';

function sampleCapture(
	authorizationLabel: CapturedAuthorizedRequest['authorizationLabel'],
): CapturedAuthorizedRequest {
	return {
		raw: '{"questions":{}}',
		body: { questions: {} },
		authorizationPresent: authorizationLabel !== 'absent',
		authorizationLabel,
	};
}

function mechanicalBaseline(): Record<string, unknown> {
	return {
		results: [
			{
				id: 1n,
				name: 'local_rule',
				outcome: 'finding',
				text_sha256: 'a'.repeat(64),
				payload: 'original',
			},
		],
		findings: [{ id: 1n, rule: 'local_rule', message: 'Local mechanical finding.' }],
	};
}

function validKeylessRunOutcome(): {
	kind: string;
	report: Record<string, unknown>;
} {
	return {
		kind: 'incomplete',
		report: {
			status: { kind: 'incomplete' },
			results: [
				{
					id: 10n,
					name: 'local_rule',
					outcome: 'finding',
					text_sha256: 'a'.repeat(64),
					payload: 'original',
				},
				{
					id: 11n,
					name: 'judged_rule',
					outcome: 'unavailable',
					text_sha256: 'a'.repeat(64),
					reason: { kind: 'credential_unavailable' },
					request_ids: [],
					answers: {},
				},
			],
			findings: [{ id: 10n, rule: 'local_rule', message: 'Local mechanical finding.' }],
			filter_answers: [],
			selections: [],
			incomplete: [],
			unavailable_counts: {
				rule_pieces: 1n,
				filter_folders: 0n,
				selection_candidates: 0n,
				evidence_scopes: 0n,
			},
			requests: [],
			usage: {
				model_requests: 0n,
				input_tokens: 0n,
				output_tokens: 0n,
				cost_usd: 0,
				cost_reported_requests: 0n,
				cost_missing_requests: 0n,
			},
			diagnostics: [
				{
					code: 'credential_missing',
					message: `OpenRouter credential is missing. Set ${NAMESPACED_ENV} or ${FALLBACK_ENV}; SDK calls do not read Keychain.`,
				},
			],
		},
	};
}

describe('missing-credential SDK feedback oracle', () => {
	it.each([
		`Set ${NAMESPACED_ENV} or ${FALLBACK_ENV}. SDK calls do not read Keychain.`,
		`OpenRouter credential missing. Provide ${NAMESPACED_ENV} or ${FALLBACK_ENV}; SDK calls never access macOS Keychain or OS credential stores.`,
		`No key found. Set ${NAMESPACED_ENV} or ${FALLBACK_ENV} (Keychain is not read by SDK calls).`,
	])('accepts materially different allowed feedback phrasing: %s', (message) => {
		expect(() => requireSdkMissingCredentialFeedback([message], 'allowed')).not.toThrow();
	});

	it.each([
		['empty', []],
		['only fallback var', [`Set ${FALLBACK_ENV}. SDK calls do not read Keychain.`]],
		['only namespaced var', [`Set ${NAMESPACED_ENV}. SDK calls do not read Keychain.`]],
		['missing no-Keychain statement', [`Set ${NAMESPACED_ENV} or ${FALLBACK_ENV}.`]],
		[
			'old CLI Keychain save advice',
			[
				`OpenRouter credential is missing. Set ${NAMESPACED_ENV} or ${FALLBACK_ENV} or run sunstack credentials save. SDK calls do not read Keychain.`,
			],
		],
		[
			'keychain approval advice',
			[
				`Set ${NAMESPACED_ENV} or ${FALLBACK_ENV}. SDK calls do not read Keychain. Run from a terminal to approve store access.`,
			],
		],
	])('rejects wrong feedback (%s)', (_caseName, messages) => {
		expect(() => requireSdkMissingCredentialFeedback(messages, 'wrong')).toThrow();
	});
});

describe('authorization and secret-leak oracles', () => {
	it('accepts matching Authorization label and rejects mismatched or missing requests', () => {
		expect(() =>
			requireAuthorizedRequests([sampleCapture('namespaced')], 'namespaced', 'ok'),
		).not.toThrow();
		expect(() => requireAuthorizedRequests([], 'namespaced', 'empty')).toThrow();
		expect(() =>
			requireAuthorizedRequests([sampleCapture('fallback')], 'namespaced', 'wrong-precedence'),
		).toThrow();
		expect(() =>
			requireAuthorizedRequests([sampleCapture('unexpected')], 'namespaced', 'unexpected'),
		).toThrow();
		expect(() =>
			requireAuthorizedRequests([sampleCapture('absent')], 'fallback', 'absent'),
		).toThrow();
	});

	it('rejects synthetic secret leaks in returned outcomes', () => {
		expect(() =>
			requireNoSecretLeak({ status: 'clean', count: 1n }, ['SYNTHETIC_SECRET_1'], 'clean'),
		).not.toThrow();
		expect(() =>
			requireNoSecretLeak(
				{ diagnostics: [{ message: 'Used SYNTHETIC_SECRET_1' }] },
				['SYNTHETIC_SECRET_1'],
				'leaked',
			),
		).toThrow();
	});
});

describe('SDK entry-point outcome oracles', () => {
	it('accepts valid keyless run outcome with run-local ID variation and rejects regressions', () => {
		const valid = validKeylessRunOutcome();
		expect(() =>
			requireKeylessRunOutcome({
				outcome: valid,
				mechanicalBaseline: mechanicalBaseline(),
				localNames: ['local_rule'],
				judgedNames: ['judged_rule'],
				expectedFindings: 1,
				expectedSha256: 'a'.repeat(64),
				captures: [],
				label: 'valid-run',
			}),
		).not.toThrow();

		const droppedLocal = structuredClone(valid);
		droppedLocal.report['findings'] = [];
		expect(() =>
			requireKeylessRunOutcome({
				outcome: droppedLocal,
				mechanicalBaseline: mechanicalBaseline(),
				localNames: ['local_rule'],
				judgedNames: ['judged_rule'],
				expectedFindings: 1,
				expectedSha256: 'a'.repeat(64),
				captures: [],
				label: 'dropped-local',
			}),
		).toThrow();

		const noDiagnostic = structuredClone(valid);
		noDiagnostic.report['diagnostics'] = [];
		expect(() =>
			requireKeylessRunOutcome({
				outcome: noDiagnostic,
				mechanicalBaseline: mechanicalBaseline(),
				localNames: ['local_rule'],
				judgedNames: ['judged_rule'],
				expectedFindings: 1,
				expectedSha256: 'a'.repeat(64),
				captures: [],
				label: 'no-diagnostic',
			}),
		).toThrow();

		expect(() =>
			requireKeylessRunOutcome({
				outcome: valid,
				mechanicalBaseline: mechanicalBaseline(),
				localNames: ['local_rule'],
				judgedNames: ['judged_rule'],
				expectedFindings: 1,
				expectedSha256: 'a'.repeat(64),
				captures: [sampleCapture('fallback')],
				label: 'dispatched-http',
			}),
		).toThrow();
	});

	it('validates keyed and keyless inspect and general-rule outcomes', () => {
		expect(() =>
			requireKeyedRunOutcome({
				outcome: { kind: 'completed', report: { usage: { model_requests: 1n } } },
				captures: [sampleCapture('namespaced')],
				expectedAuth: 'namespaced',
				label: 'keyed-run',
			}),
		).not.toThrow();
		expect(() =>
			requireKeyedRunOutcome({
				outcome: { kind: 'incomplete', report: { usage: { model_requests: 0n } } },
				captures: [sampleCapture('namespaced')],
				expectedAuth: 'namespaced',
				label: 'incomplete-keyed-run',
			}),
		).toThrow();

		const validInspect = {
			kind: 'invalid',
			diagnostics: [
				{
					code: 'credential_missing',
					message: `Set ${NAMESPACED_ENV} or ${FALLBACK_ENV}; SDK calls do not read Keychain.`,
				},
			],
		};
		expect(() =>
			requireKeylessInspectOutcome({ outcome: validInspect, captures: [], label: 'inspect' }),
		).not.toThrow();
		expect(() =>
			requireKeylessInspectOutcome({
				outcome: { ...validInspect, report: {} },
				captures: [],
				label: 'inspect-with-report',
			}),
		).toThrow();
		expect(() =>
			requireKeyedInspectOutcome({
				outcome: { kind: 'inspected', report: {} },
				captures: [sampleCapture('fallback')],
				expectedAuth: 'fallback',
				label: 'keyed-inspect',
			}),
		).not.toThrow();

		const validGeneral = {
			kind: 'invalid',
			diagnostics: {
				items: [
					{
						code: 'invalid_configuration',
						guidance: `Set ${NAMESPACED_ENV} or ${FALLBACK_ENV}; SDK calls do not read Keychain.`,
					},
				],
			},
		};
		expect(() =>
			requireKeylessGeneralRuleOutcome({ outcome: validGeneral, captures: [], label: 'general' }),
		).not.toThrow();
		expect(() =>
			requireKeylessGeneralRuleOutcome({
				outcome: { kind: 'complete_report', report: {} },
				captures: [],
				label: 'general-completed',
			}),
		).toThrow();
		expect(() =>
			requireKeyedGeneralRuleOutcome({
				outcome: { kind: 'complete_report', report: {} },
				captures: [sampleCapture('namespaced')],
				expectedAuth: 'namespaced',
				label: 'keyed-general',
			}),
		).not.toThrow();
	});

	it('requires data-only configuration refusal via unknown_field', () => {
		expect(() =>
			requireDataOnlyConfigRefusal(
				{ kind: 'invalid', diagnostics: [{ code: 'unknown_field', message: 'unknown field' }] },
				'refused',
			),
		).not.toThrow();
		expect(() =>
			requireDataOnlyConfigRefusal({ kind: 'valid', summary: {} }, 'accepted'),
		).toThrow();
	});
});
