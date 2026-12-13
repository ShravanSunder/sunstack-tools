import type { CodeMatch, CodeSelector } from './code-query.ts';
import type { CodeCapture } from './contracts/contracts.ts';

// The caller initializes @ast-grep/wasm and supplies its grammar assets. Only
// this parser boundary sees JS string indices or owns live Wasm handles.
interface WasmPosition {
	readonly index: number;
	free(): void;
}
interface WasmRange {
	readonly start: WasmPosition;
	readonly end: WasmPosition;
	free(): void;
}
interface WasmNode {
	range(): WasmRange;
	getMatch(name: string): WasmNode | undefined;
	getMultipleMatches(name: string): WasmNode[];
	free(): void;
}
interface WasmRoot {
	root(): { findAll(matcher: unknown): WasmNode[]; free(): void };
	free(): void;
}

export interface WasmParser {
	parse(language: string, text: string): WasmRoot;
}

function indices(node: WasmNode): [number, number] {
	const range = node.range();
	const start = range.start;
	const end = range.end;
	try {
		return [start.index, end.index];
	} finally {
		start.free();
		end.free();
		range.free();
	}
}

// Compute the prefix lengths once. Encoding every prefix separately makes a
// dense file quadratic and can translate a character index into the wrong byte.
function positions(text: string): { offsets: Uint32Array; lines: Uint32Array } {
	const offsets = new Uint32Array(text.length + 1);
	const lines = new Uint32Array(text.length + 1);
	let bytes = 0;
	let index = 0;
	let line = 1;
	for (const character of text) {
		offsets[index] = bytes;
		lines[index] = line;
		const scalar = character.codePointAt(0) ?? 0;
		bytes += scalar < 128 ? 1 : scalar < 2048 ? 2 : scalar < 65536 ? 3 : 4;
		index += character.length;
		if (character === '\n') line++;
	}
	offsets[index] = bytes;
	lines[index] = line;
	return { offsets, lines };
}

function captureNames(match: CodeSelector): Set<string> {
	// Wasm exposes lookup by name, but no iterator over the bindings. Ask for
	// every possible variable, retaining only bindings returned by ast-grep.
	const names = new Set<string>();
	// Only strings can contain capture names. Keep bigint positions intact
	// for the parser and omit them from this search.
	const serialized = JSON.stringify(match, (_key, value: unknown) =>
		typeof value === 'bigint' ? undefined : value,
	);
	for (const group of serialized.matchAll(/\$+([A-Z][A-Z_0-9]*)/gu))
		if (group[1]) names.add(group[1]);
	return names;
}

interface MatchRequest {
	readonly parser: WasmParser;
	readonly match: CodeSelector;
	readonly text: string;
	readonly path: string;
	readonly identity: string;
	readonly remaining: number;
}

export function selectMatches(request: MatchRequest): CodeMatch[] | undefined {
	const { parser, match, text, path, identity, remaining } = request;
	const tree = parser.parse('typescript', text);
	try {
		const root = tree.root();
		try {
			const hits = root.findAll(match.pattern ?? { rule: match.rule });
			try {
				if (hits.length > remaining) return undefined;
				if (!hits.length) return [];
				const { offsets, lines } = positions(text);
				const names = captureNames(match);
				function slice(start: number, end: number): CodeCapture {
					const byteStart = offsets[start];
					const byteEnd = offsets[end];
					if (
						byteStart === undefined ||
						byteEnd === undefined ||
						!lines[start] ||
						!lines[end] ||
						end < start
					)
						throw new RangeError('Invalid parser range');
					return { text: text.slice(start, end), byte_start: byteStart, byte_end: byteEnd };
				}
				const matches: CodeMatch[] = [];
				for (const hit of hits) {
					const captures: Record<string, CodeCapture> = {};
					for (const name of names) {
						const single = hit.getMatch(name);
						if (single) {
							try {
								captures[name] = slice(...indices(single));
							} finally {
								single.free();
							}
						} else {
							const sequence = hit.getMultipleMatches(name);
							try {
								const first = sequence[0];
								const last = sequence.at(-1);
								if (first && last) captures[name] = slice(indices(first)[0], indices(last)[1]);
							} finally {
								for (const item of sequence) item.free();
							}
						}
					}
					const [start, end] = indices(hit);
					const line = lines[start];
					if (!line) throw new RangeError('Invalid parser line');
					matches.push({ path, content_identity: identity, line, ...slice(start, end), captures });
				}
				return matches;
			} finally {
				for (const hit of hits) hit.free();
			}
		} finally {
			root.free();
		}
	} finally {
		tree.free();
	}
}
