import {
	defineDesign,
	defineNeed,
	defineRule,
	defineRealization,
	defineCheck,
} from './design-sdk.generated.ts';
export default defineDesign({
	pages: [
		{ id: 'home', title: 'Engine property tests', href: 'index.html', icon: 'test-tube' },
		{
			id: 'requirements',
			title: 'Why change the tests',
			href: 'requirements.html',
			icon: 'target',
		},
		{
			id: 'specification',
			title: 'What the proof must retain',
			href: 'specification.html',
			icon: 'article',
		},
		{
			id: 'program',
			title: 'How the tests are organized',
			href: 'program-design.html',
			icon: 'git-branch',
		},
		{
			id: 'verification',
			title: 'How we challenge the tests',
			href: 'verification.html',
			icon: 'shield-check',
		},
	],
	mapGroups: [],
	records: [
		defineNeed({
			id: 'U1',
			statement:
				'Maintainers get wider engine input coverage with fewer separately maintained example-test functions.',
		}),
		defineNeed({
			id: 'U2',
			statement:
				'A verifier can select current native, CLI and installed SDK proof without following stale paths or treating old receipts as current.',
		}),
		defineRule({
			id: 'R1',
			statement:
				'Each generated test checks one observable contract against an independent exact oracle across its documented input domain.',
			serves: 'U1',
			cases: [
				{
					given: 'request limits, accounting policy or provider ceiling vary',
					expect:
						'exact native admission outcome and payload agree with widened integer arithmetic',
				},
				{
					given: 'Unicode, empty or hostile strings',
					expect: 'projection and matching return the defined exact result or the defined refusal',
				},
			],
		}),
		defineRule({
			id: 'R2',
			statement:
				'An example test leaves only after its unique cases are retained by a sensitive survivor on the same target and schedule.',
			serves: 'U1',
			cases: [
				{ given: 'process or cross-language behavior', expect: 'keep the real CLI/SDK journey' },
				{
					given: 'pure helper example duplicates the generated owner',
					expect: 'carry its boundary pins into that owner before removal',
				},
			],
		}),
		defineRule({
			id: 'R3',
			statement:
				'Verification guidance points to current owners and records native, controlled, installed and hosted proof separately.',
			serves: 'U2',
			cases: [
				{
					given: 'a historical matrix or count',
					expect: 'label its source revision rather than impose it on a current candidate',
				},
				{
					given: 'a current route',
					expect: 'its paths and command owners exist and a live pass or explicit gap is retained',
				},
			],
		}),
		defineRealization({
			id: 'M1',
			statement:
				'Pinned hegeltest is a dev dependency of evidence and decisions only; adjacent test modules own budget, JSON/raw, HTML and token properties.',
			realizes: ['R1', 'R2'],
		}),
		defineRealization({
			id: 'M2',
			statement:
				'Keep parser, dispatch, source-span, saved-report and installed SDK boundary regressions; update only the scoped native/SDK verification guidance and add one manual current-contract route.',
			realizes: ['R2', 'R3'],
		}),
		defineCheck({
			id: 'V1',
			statement:
				'Generated owners cover full-width accounting and Unicode strings, plus preserved exact edge pins, with recorded case counts and shrinking.',
			checks: 'R1',
			journey: 'Hegel properties through the existing Cargo/nextest runner',
			unverified: 'Unbounded allocations and exhaustive schedules are not claimed.',
			cases: [
				{ given: '5000 generated cases per property', expect: 'exact oracle agreement' },
				{
					given: 'zero, exact cap, one-over and u64 overflow',
					expect: 'each boundary pin runs every invocation',
				},
				{
					given: 'a deliberate wrong implementation',
					expect: 'the owning property fails for the intended value',
				},
			],
		}),
		defineCheck({
			id: 'V2',
			statement:
				'A separate adversarial reader derives missing properties without seeing the tests, and the resulting properties pass the Hegel-review checklist.',
			checks: ['R1', 'R2'],
			journey: 'Fresh property survey and sensitivity review',
			unverified: 'Review is not a provider execution claim.',
			cases: [
				{
					given: 'implementation and contract only',
					expect: 'independent surface/input inventory',
				},
				{
					given: 'a missed grounded property',
					expect: 'implement it or record a concrete disposition',
				},
				{
					given: 'the final tests',
					expect: 'no narrowed generator, weak oracle or untested variant is silently accepted',
				},
			],
		}),
		defineCheck({
			id: 'V3',
			statement:
				'Current native gates, selected real CLI regressions and the installed SDK consumer remain green, and each maintained recipe is exercised on a pinned target.',
			checks: ['R2', 'R3'],
			journey: 'Workspace gates, existing process tests and fresh SDK consumer',
			unverified: 'Hosted inference and unrelated historical journeys remain outside this change.',
			cases: [
				{
					given: 'full workspace candidate',
					expect: 'all selected retained regressions execute with exit0',
				},
				{
					given: 'fresh SDK wrapper/addon',
					expect: 'matching contract and real mechanical controls',
				},
				{
					given: 'updated recipe',
					expect: 'existing commands and paths resolve and its scoped live pass is recorded',
				},
			],
		}),
	],
});
