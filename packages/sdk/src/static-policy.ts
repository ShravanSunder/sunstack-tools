import type { CodeMatch, QueryOutcome } from './code-query.ts';
import { deepFreeze } from './readonly-values.ts';

export interface StaticPolicy {
	readonly message: string;
	/** Exact source paths relative to the query root. */
	readonly except?: readonly string[];
}
export type PolicyOutcome =
	| Exclude<QueryOutcome, { kind: 'complete' }>
	| {
			readonly kind: 'complete';
			readonly files_scanned: number;
			readonly findings: readonly (CodeMatch & { readonly message: string })[];
	  };

/** Apply a static ban to a completed query without repeating discovery or parsing. */
export function forbid(result: QueryOutcome, policy: StaticPolicy): PolicyOutcome {
	const message = policy?.message;
	const { except: exceptions = [] } = policy ?? {};
	if (
		typeof message !== 'string' ||
		!message.trim() ||
		Object.keys(policy).some((key) => key !== 'message' && key !== 'except') ||
		!Array.isArray(exceptions) ||
		exceptions.some(
			(path: unknown) =>
				typeof path !== 'string' ||
				path.includes('\\') ||
				path.split('/').some((part) => !part || part === '.' || part === '..'),
		)
	) {
		return {
			kind: 'invalid',
			reason: 'Supply a nonempty message and exact relative exception paths.',
		};
	}
	if (result.kind !== 'complete') return result;
	const exempt = new Set(exceptions);
	return deepFreeze({
		kind: 'complete' as const,
		files_scanned: result.files_scanned,
		findings: result.matches
			.filter((hit) => !exempt.has(hit.path))
			.map((hit) => Object.assign({ message }, hit)),
	});
}
