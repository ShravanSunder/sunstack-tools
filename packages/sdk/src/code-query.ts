import type { AstMatcher } from './contracts/ast-grep.ts';
import type * as Contracts from './contracts/contracts.ts';
import type { BindingResolution, NativeCallCancellation } from './native-binding.ts';
import { installedBindingSources, resolveBinding } from './native-binding.ts';
import type { CallOptions, SdkFailure } from './public-types.ts';
import { deepFreeze, type DeepReadonly } from './readonly-values.ts';
import { describeRejection, selectSignal, withCancellation } from './sdk-calls.ts';
import { afterDispatch, beforeDispatch } from './sdk-failures.ts';
import { encodeForNative } from './wire-encoding.ts';

export type CodeSelector = { readonly language: AstMatcher['language'] } & (
	| { readonly pattern: string; readonly rule?: never }
	| { readonly rule: AstMatcher['rule']; readonly pattern?: never }
);

export interface CodeQuery {
	readonly root: string;
	readonly files: readonly string[];
	readonly match: CodeSelector;
	readonly limits?: Readonly<Contracts.QueryLimits>;
}
export type CodeMatch = DeepReadonly<Contracts.CodeMatch>;
export type QueryOutcome =
	| DeepReadonly<Contracts.QueryOutcome>
	| { readonly kind: 'failed'; readonly failure: SdkFailure };

type QueryMethod = (json: string, cancellation: NativeCallCancellation) => Promise<string>;
function isQueryMethod(value: unknown): value is QueryMethod {
	return typeof value === 'function';
}
function record(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function count(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}
function capture(value: unknown): boolean {
	return (
		record(value) &&
		typeof value['text'] === 'string' &&
		count(value['byte_start']) &&
		count(value['byte_end']) &&
		value['byte_start'] <= value['byte_end'] &&
		Buffer.byteLength(value['text']) === value['byte_end'] - value['byte_start']
	);
}
function validReply(value: unknown): value is Contracts.QueryOutcome {
	if (!record(value)) return false;
	if (value['kind'] === 'invalid') return typeof value['reason'] === 'string';
	if (value['kind'] === 'cancelled') return true;
	const limits = value['limits'];
	if (
		!record(limits) ||
		!['max_files', 'max_file_bytes', 'max_total_bytes', 'max_matches'].every(
			(key) => count(limits[key]) && limits[key] > 0,
		)
	)
		return false;
	if (value['kind'] === 'no_files') return true;
	if (
		!count(value['files_scanned']) ||
		!count(limits['max_files']) ||
		value['files_scanned'] > limits['max_files']
	)
		return false;
	if (value['kind'] === 'incomplete') return typeof value['reason'] === 'string';
	return (
		value['kind'] === 'complete' &&
		value['files_scanned'] > 0 &&
		Array.isArray(value['matches']) &&
		count(limits['max_matches']) &&
		value['matches'].length <= limits['max_matches'] &&
		value['matches'].every(
			(hit: unknown) =>
				record(hit) &&
				capture(hit) &&
				typeof hit['path'] === 'string' &&
				hit['path'].length > 0 &&
				typeof hit['content_identity'] === 'string' &&
				/^[0-9a-f]{64}$/u.test(hit['content_identity']) &&
				count(hit['line']) &&
				hit['line'] > 0 &&
				record(hit['captures']) &&
				Object.values(hit['captures']).every(capture),
		)
	);
}

let resolved: BindingResolution | undefined;

/** Query source files without a project or model. Offsets refer to the original UTF-8 bytes. */
export async function query(request: CodeQuery, options?: CallOptions): Promise<QueryOutcome> {
	const signal = selectSignal(options);
	if (signal.kind === 'rejected') return { kind: 'invalid', reason: signal.message };
	let json: string;
	try {
		if (signal.signal?.aborted) return { kind: 'cancelled' };
		const { match, ...scope } = request;
		const { language, pattern, rule, ...extra } = match;
		if (
			(pattern === undefined) === (rule === undefined) ||
			Object.keys(extra).length > 0 ||
			(pattern !== undefined && (typeof pattern !== 'string' || !pattern.trim()))
		)
			return {
				kind: 'invalid',
				reason: 'Supply a language and exactly one nonempty pattern or rule.',
			};
		const wire = encodeForNative({
			...scope,
			language,
			rule: pattern === undefined ? rule : { pattern },
		});
		if (wire.kind === 'rejected') return { kind: 'invalid', reason: wire.message };
		json = wire.json;
		resolved ??= resolveBinding(installedBindingSources());
	} catch (error) {
		return { kind: 'invalid', reason: describeRejection(error) };
	}
	if (resolved.kind === 'failed') return resolved;
	const { binding } = resolved;
	const method: unknown = Reflect.get(binding, 'queryCode');
	if (!isQueryMethod(method))
		return {
			kind: 'failed',
			failure: beforeDispatch(
				'contract_mismatch',
				'Install the matching addon with code query support.',
			),
		};
	let reply: string;
	try {
		reply = await withCancellation(binding, signal.signal, (cancellation) =>
			method.call(binding, json, cancellation),
		);
	} catch (error) {
		return {
			kind: 'failed',
			failure: afterDispatch('native_call_failed', describeRejection(error)),
		};
	}
	try {
		const value: unknown = JSON.parse(reply);
		if (validReply(value)) return deepFreeze(value);
	} catch {
		/* The native reply could not be decoded. */
	}
	return {
		kind: 'failed',
		failure: afterDispatch('native_reply_invalid', 'Invalid code query reply.'),
	};
}
