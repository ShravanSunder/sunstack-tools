// Portable entry point. No Node imports, file discovery, native addon or implicit fetch.
import type { CodeMatch, CodeSelector, QueryOutcome } from './code-query.ts';
import type { QueryLimits } from './contracts/contracts.ts';
import { deepFreeze } from './readonly-values.ts';
import { selectMatches, type WasmParser } from './wasm-matches.ts';

export type { CodeMatch, CodeSelector, QueryOutcome, WasmParser };
export { forbid, type StaticPolicy, type PolicyOutcome } from './static-policy.ts';

export interface PortableSource {
	readonly path: string;
	readonly bytes: Uint8Array;
}

export interface PortableQuery {
	readonly sources: readonly PortableSource[];
	readonly match: CodeSelector;
	readonly limits?: Readonly<QueryLimits>;
}

const defaults: Required<QueryLimits> = {
	max_files: 2000,
	max_file_bytes: 1_048_576,
	max_total_bytes: 67_108_864,
	max_matches: 10_000,
};

function compareBytes(left: Uint8Array, right: Uint8Array): number {
	for (let index = 0; index < Math.min(left.length, right.length); index++) {
		const difference = (left[index] ?? 0) - (right[index] ?? 0);
		if (difference) return difference;
	}
	return left.length - right.length;
}

function sourceList(value: unknown): value is readonly PortableSource[] {
	return Array.isArray(value);
}
function invalid(reason: string): QueryOutcome {
	return { kind: 'invalid', reason };
}

/** Bind an initialized ast-grep Wasm module once. Register its grammar as "typescript". */
export function createPortableQuery(
	parser: WasmParser,
): (request: PortableQuery, options?: { readonly signal?: AbortSignal }) => Promise<QueryOutcome> {
	return async (request, options) => {
		const signal = options?.signal;
		if (signal?.aborted) return { kind: 'cancelled' };
		const limits = { ...defaults, ...request?.limits };
		const incomplete = (reason: string, scanned: number): QueryOutcome => ({
			kind: 'incomplete',
			reason,
			files_scanned: scanned,
			limits,
		});
		if (!sourceList(request?.sources) || !request.match) return invalid('invalid_request');
		if (
			Object.entries(limits).some(
				([key, value]) =>
					!Object.hasOwn(defaults, key) ||
					!Number.isInteger(value) ||
					value < 1 ||
					value > 0xffff_ffff,
			)
		)
			return invalid('invalid_limits');
		if (request.match.language !== 'TypeScript') return invalid('unsupported_language');
		if (
			(request.match.rule === undefined) === (request.match.pattern === undefined) ||
			Object.keys(request.match).some((key) => !['language', 'pattern', 'rule'].includes(key)) ||
			(request.match.pattern !== undefined &&
				(typeof request.match.pattern !== 'string' || !request.match.pattern.trim()))
		)
			return invalid('invalid_selector');
		const overFileLimit = request.sources.length > limits.max_files;
		const encoder = new TextEncoder();
		const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
		const names = new Set<string>();
		const ordered = [];
		for (const source of request.sources) {
			const path = source?.path;
			if (
				typeof path !== 'string' ||
				path.includes('\\') ||
				path.includes('\0') ||
				path.split('/').some((part) => !part || part === '.' || part === '..') ||
				names.has(path) ||
				!(source.bytes instanceof Uint8Array)
			)
				return invalid('invalid_source');
			names.add(path);
			if (!overFileLimit) ordered.push({ path, key: encoder.encode(path), bytes: source.bytes });
		}
		ordered.sort((left, right) => compareBytes(left.key, right.key));
		const matches: CodeMatch[] = [];
		let scanned = 0;
		let total = 0;
		let match: CodeSelector;
		try {
			match = structuredClone(request.match);
			selectMatches({
				parser,
				match,
				text: '',
				path: '',
				identity: '',
				remaining: limits.max_matches,
			});
		} catch (error) {
			return invalid(
				error instanceof Error && error.message.includes('not registered')
					? 'unsupported_language'
					: 'invalid_selector',
			);
		}
		if (overFileLimit) return incomplete('evidence_limit', 0);
		if (!ordered.length) return { kind: 'no_files', limits };
		// Freeze the selected bytes before the first asynchronous digest. A later
		// mutation by the caller must not affect this invocation.
		const inputs = [];
		for (const source of ordered) {
			total += source.bytes.byteLength;
			if (source.bytes.byteLength > limits.max_file_bytes || total > limits.max_total_bytes) break;
			inputs.push({ path: source.path, bytes: new Uint8Array(source.bytes) });
		}
		const digests = await Promise.all(
			inputs.map(async (source) => {
				try {
					const digest = await globalThis.crypto.subtle.digest('SHA-256', source.bytes);
					return Array.from(new Uint8Array(digest), (byte) =>
						byte.toString(16).padStart(2, '0'),
					).join('');
				} catch {
					return null;
				}
			}),
		);
		for (const [index, source] of inputs.entries()) {
			if (signal?.aborted) return { kind: 'cancelled' };
			let text: string;
			try {
				text = decoder.decode(source.bytes);
			} catch {
				return incomplete('unsupported_encoding', scanned);
			}
			const identity = digests[index];
			if (!identity) return incomplete('digest_unavailable', scanned);
			try {
				const found = selectMatches({
					parser,
					match,
					text,
					path: source.path,
					identity,
					remaining: limits.max_matches - matches.length,
				});
				if (!found) return incomplete('selector_limit', scanned);
				for (const hit of found) matches.push(hit);
			} catch {
				return incomplete('parser_unavailable', scanned);
			}
			scanned++;
		}
		if (scanned !== ordered.length) return incomplete('evidence_limit', scanned);
		return deepFreeze({ kind: 'complete' as const, files_scanned: scanned, matches, limits });
	};
}
