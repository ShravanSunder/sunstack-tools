import { directoryFilterSchema } from '../core/directory-filters.ts';
import { parseMarkdownSource } from '../core/markdown-source.ts';
import {
	parseBreakdownValue,
	parseProgressValue,
	type BreakdownPartInput,
	type BreakdownValue,
	type ProgressValue,
} from '../core/small-parts.ts';
import { normalizeIslandText } from '../core/source-text.ts';
import { parseCode } from '../render/code-lines.ts';
import { renderThemedDiagram } from '../render/diagram.ts';
import { hasGraphEdges } from '../render/graph-source.ts';
import { renderChoiceTitle } from '../render/markdown-content.ts';
import {
	attributeMap,
	isHtmlElement,
	textContentOf,
	walkElements,
	type HtmlElement,
} from './html-ast.ts';

export interface ElementReportInput {
	readonly element: HtmlElement;
	readonly severity: 'error' | 'warning';
	readonly rule: string;
	readonly message: string;
	readonly attribute?: string;
}

export type ReportElementFinding = (input: ElementReportInput) => void;

export interface LocationFinding {
	readonly line: number;
	readonly column: number;
	readonly severity: 'error' | 'warning';
	readonly rule: string;
	readonly message: string;
}

/** CSS the author may write: layout only; the library owns colour, borders, type and shadows. */
const layoutProperty =
	/^(display|grid|gap|row-gap|column-gap|flex|order|align|justify|place|position|inset|top|right|bottom|left|width|height|min-|max-|margin|padding|overflow|z-index|aspect-ratio|box-sizing|container)/;

/** Elements whose bare text is Markdown. */
const markdownHosts = new Set([
	'ex-document',
	'section',
	'ex-card',
	'ex-callout',
	'ex-tree',
	'ex-region',
	'details',
]);

function assertNever(value: never): never {
	throw new Error(`Unhandled validation reason: ${JSON.stringify(value)}`);
}

export function cssProblems(css: string): string[] {
	return css
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.split(/[;{}]/)
		.map((declaration): string => declaration.split(':')[0]?.trim().toLowerCase() ?? '')
		.filter(
			(property): boolean =>
				/^[a-z-]+$/.test(property) && !property.startsWith('--') && !layoutProperty.test(property),
		);
}

function progressProblemMessage(
	result: Extract<ProgressValue, { readonly kind: 'invalid' }>,
	label: string,
	value: string | null,
	max: string | null,
): string {
	const exact = max === null ? `value="${value ?? ''}"` : `${value ?? ''}/${max}`;
	switch (result.reason) {
		case 'missing-total':
			return `<ex-progress> ${label}: ${exact} needs a total.`;
		case 'not-integer':
			return `<ex-progress> ${label}: ${exact} needs finite whole-number values.`;
		case 'negative':
			return `<ex-progress> ${label}: ${exact} cannot be negative.`;
		case 'exceeds-total':
			return `<ex-progress> ${label}: ${exact} is inconsistent because the count exceeds its total.`;
		default:
			return assertNever(result.reason);
	}
}

interface BreakdownProblemInput {
	readonly result: Extract<BreakdownValue, { readonly kind: 'invalid' }>;
	readonly parts: readonly BreakdownPartInput[];
	readonly scale: string | null;
	readonly max: string | null;
	readonly unit: string;
}

function breakdownProblemMessage({
	result,
	parts,
	scale,
	max,
	unit,
}: BreakdownProblemInput): string {
	const exactParts = parts.map((part): string =>
		part.value === null
			? `${part.label || 'Unnamed phase'}: value missing`
			: `${part.label || 'Unnamed phase'}: ${part.value} ${unit}`,
	);
	switch (result.reason) {
		case 'missing-parts':
			return '<ex-breakdown> needs one to three direct <data> phase values with non-empty names.';
		case 'invalid-value':
			return `<ex-breakdown> phase values must be finite and non-negative: ${exactParts.join('; ')}.`;
		case 'invalid-series':
			return '<ex-breakdown> needs one to three phases, each with a series from 1 to 3.';
		case 'duplicate-phase':
			return '<ex-breakdown> phase names and series values must be unique.';
		case 'invalid-scale':
			return scale === 'elapsed'
				? `<ex-breakdown> elapsed max="${max ?? ''}" must be finite and positive.`
				: `<ex-breakdown> scale="${scale ?? ''}" must be share or elapsed.`;
		case 'exceeds-scale':
			return `<ex-breakdown> elapsed values ${exactParts.join(' + ')} exceed max="${max ?? ''}" ${unit}.`;
		default:
			return assertNever(result.reason);
	}
}

export function checkProgressElement(
	element: HtmlElement,
	attributes: ReadonlyMap<string, string>,
	report: ReportElementFinding,
): void {
	const value = attributes.get('value') ?? null;
	const max = attributes.get('max') ?? null;
	const result = parseProgressValue(value, max);
	if (result.kind === 'invalid')
		report({
			element,
			severity: 'error',
			rule: 'small-parts',
			message: progressProblemMessage(result, attributes.get('label') ?? '', value, max),
			attribute: value === null ? 'max' : 'value',
		});
}

export function checkBreakdownElement(
	element: HtmlElement,
	attributes: ReadonlyMap<string, string>,
	report: ReportElementFinding,
): void {
	const children = element.childNodes.filter(isHtmlElement);
	for (const child of children)
		if (child.tagName !== 'data')
			report({
				element: child,
				severity: 'error',
				rule: 'small-parts',
				message: 'Only direct <data> children can supply breakdown phases.',
			});
	const parts = children
		.filter((child): boolean => child.tagName === 'data')
		.map((child): BreakdownPartInput => {
			const childAttributes = attributeMap(child);
			return {
				label: textContentOf(child).trim(),
				value: childAttributes.get('value') ?? null,
				series: childAttributes.get('series') ?? null,
			};
		});
	const scale = attributes.get('scale') ?? null;
	const max = attributes.get('max') ?? null;
	const unit = attributes.get('unit') ?? '';
	const result = parseBreakdownValue(parts, scale, max);
	if (result.kind === 'invalid')
		report({
			element,
			severity: 'error',
			rule: 'small-parts',
			message: breakdownProblemMessage({ result, parts, scale, max, unit }),
			attribute: scale === 'elapsed' ? 'max' : 'scale',
		});
}

export function checkCodeElement(
	element: HtmlElement,
	attributes: ReadonlyMap<string, string>,
	report: ReportElementFinding,
): void {
	const children = element.childNodes.filter(isHtmlElement);
	const carrier = children.find(
		(child): boolean => child.tagName === 'script' || child.tagName === 'template',
	);
	const lines = normalizeIslandText(carrier ? textContentOf(carrier) : '').split('\n');
	const diff =
		attributes.get('lang') === 'diff' || lines.some((line): boolean => line.startsWith('@@'));
	const files = parseCode(lines, diff, Number.parseInt(attributes.get('start') ?? '1', 10) || 1);
	for (const note of children.filter((child): boolean => child.tagName === 'ex-note')) {
		const noteAttributes = attributeMap(note);
		const line = Number.parseInt(noteAttributes.get('line') ?? '', 10);
		const named = noteAttributes.get('file');
		if (files.length > 1 && !named) {
			report({
				element: note,
				severity: 'error',
				rule: 'note',
				message: `This diff has ${files.length} files; add file="…" to say which one line="${line}" is in.`,
			});
			continue;
		}
		const inFiles = files.filter((file): boolean => !named || file.path?.endsWith(named) === true);
		if (named && inFiles.length === 0) {
			report({
				element: note,
				severity: 'error',
				rule: 'note',
				message: `file="${named}" is not a file in this diff (${files.map((file) => file.path ?? '?').join(', ')}).`,
				attribute: 'file',
			});
			continue;
		}
		const numbers = inFiles.flatMap((file): number[] =>
			file.lines.flatMap((codeLine): number[] =>
				codeLine.number === undefined ? [] : [codeLine.number],
			),
		);
		if (!numbers.includes(line))
			report({
				element: note,
				severity: 'error',
				rule: 'note',
				message: `line="${noteAttributes.get('line') ?? ''}" is not a row of this code; rows are ${Math.min(...numbers)}–${Math.max(...numbers)}${diff ? ' (every row counts, removed lines included; a @@ header restarts at its + number)' : ''}.`,
				attribute: 'line',
			});
	}
}

export function checkDirectoryFiltersElement(
	element: HtmlElement,
	elements: readonly HtmlElement[],
	report: ReportElementFinding,
): void {
	if (elements.filter((item) => item.tagName === 'ex-directory-filters').length > 1)
		report({
			element,
			severity: 'error',
			rule: 'directory-filters',
			message: 'Use one directory filter per page.',
		});
	try {
		const filterSource = element.childNodes
			.filter(isHtmlElement)
			.find(
				(child) =>
					child.tagName === 'script' && attributeMap(child).get('type') === 'application/json',
			);
		const data = directoryFilterSchema.parse(
			JSON.parse(filterSource ? textContentOf(filterSource) : 'null'),
		);
		const rows = [...walkElements(element)].filter(
			(child) =>
				child.tagName === 'tr' &&
				child.parentNode &&
				isHtmlElement(child.parentNode) &&
				child.parentNode.tagName === 'tbody',
		);
		if (rows.length !== data.rows.length)
			throw new Error('Directory rows and filter records must match.');
	} catch (error) {
		report({
			element,
			severity: 'error',
			rule: 'directory-filters',
			message: error instanceof Error ? error.message : 'Invalid directory filter data.',
		});
	}
}

export interface ChoiceOptionCheckInput {
	readonly element: HtmlElement;
	readonly parent: HtmlElement | undefined;
	readonly attributes: ReadonlyMap<string, string>;
	readonly recordOption: boolean;
	readonly report: ReportElementFinding;
}

export function checkChoiceOptionElement({
	element,
	parent,
	attributes,
	recordOption,
	report,
}: ChoiceOptionCheckInput): void {
	if (parent?.tagName !== 'ex-choice')
		report({
			element,
			severity: 'error',
			rule: 'choice',
			message: 'An ex-option must be a direct child of ex-choice.',
		});
	if (recordOption && !attributes.get('data-option')?.trim())
		report({
			element,
			severity: 'error',
			rule: 'choice',
			message: 'A record-bound option needs a nonempty data-option.',
		});
	const summaries = element.childNodes
		.filter(isHtmlElement)
		.filter(
			(child): boolean =>
				child.tagName === 'template' && attributeMap(child).get('slot') === 'summary',
		);
	if (summaries.length !== 1 || !summaries[0] || !textContentOf(summaries[0]).trim())
		report({
			element,
			severity: 'error',
			rule: 'choice',
			message: 'An option needs one nonempty template slot="summary".',
		});
	if (!recordOption || attributes.has('title')) {
		try {
			renderChoiceTitle(attributes.get('title') ?? '');
		} catch (error) {
			report({ element, severity: 'error', rule: 'choice-title', message: String(error) });
		}
	}
}

export interface IslandSourceCheckInput {
	readonly element: HtmlElement;
	readonly sourceType: 'text/plain' | 'text/markdown';
	readonly report: ReportElementFinding;
}

export function checkIslandSourceElement({
	element,
	sourceType,
	report,
}: IslandSourceCheckInput): void {
	const name = element.tagName;
	const children = element.childNodes.filter(isHtmlElement);
	const script = children.find((child): boolean => child.tagName === 'script');
	const stray = children.filter(
		(child): boolean =>
			child.tagName !== 'script' && child.tagName !== 'template' && child.tagName !== 'ex-note',
	);
	if (!script && stray.length > 0)
		report({
			element,
			severity: 'error',
			rule: 'source',
			message: `<${name}> text was read as HTML (<${stray[0]?.tagName ?? ''}>); put it in <script type="${sourceType}">…</script>.`,
		});
	const type = script ? attributeMap(script).get('type') : undefined;
	if (script && attributeMap(script).has('data-ex-markdown-source') && name === 'ex-markdown') {
		try {
			parseMarkdownSource(textContentOf(script));
		} catch {
			report({
				element: script,
				severity: 'error',
				rule: 'markdown-source',
				message: 'Invalid embedded Markdown source.',
			});
		}
	} else if (script && type !== sourceType)
		report({
			element: script,
			severity: 'warning',
			rule: 'source',
			message: `Use <script type="${sourceType}"> inside <${name}>.`,
		});
}

export function checkTraceElement(element: HtmlElement, report: ReportElementFinding): void {
	for (const child of element.childNodes.filter(isHtmlElement)) {
		const summaries = child.childNodes
			.filter(isHtmlElement)
			.filter((item): boolean => item.tagName === 'summary');
		if (
			child.tagName !== 'details' ||
			summaries.length !== 1 ||
			!summaries[0] ||
			!textContentOf(summaries[0]).trim()
		)
			report({
				element: child,
				severity: 'error',
				rule: 'trace',
				message: 'A Trace step needs a direct details element with one nonempty summary.',
			});
	}
}

export interface MermaidCheckInput {
	readonly element: HtmlElement;
	readonly attributes: ReadonlyMap<string, string>;
	readonly renderMermaidSvg:
		| ((source: string, options: Record<string, unknown>) => string)
		| undefined;
	readonly readSource?: ((path: string) => Promise<string | undefined>) | undefined;
	readonly report: ReportElementFinding;
}

export async function checkMermaidElement({
	element,
	attributes,
	renderMermaidSvg,
	readSource,
	report,
}: MermaidCheckInput): Promise<void> {
	const script = element.childNodes
		.filter(isHtmlElement)
		.find((child): boolean => child.tagName === 'script');
	const file = attributes.get('src');
	const external = file && readSource ? await readSource(file) : undefined;
	if (file && external === undefined) {
		report({
			element,
			severity: 'warning',
			rule: 'diagram',
			message: `src="${file}" is not a file next to the page; the diagram renders only if a packager supplies it.`,
			attribute: 'src',
		});
		return;
	}
	const diagram = normalizeIslandText(
		external ?? (script ? textContentOf(script) : textContentOf(element)),
	);
	try {
		if (!renderMermaidSvg) return;
		const svg = renderThemedDiagram(renderMermaidSvg, diagram);
		for (const match of svg.matchAll(
			/<g class="subgraph" data-id="([^"]*)"[^>]*>\s*<rect[^>]*width="0"/g,
		))
			report({
				element,
				severity: 'error',
				rule: 'diagram',
				message: `Subgraph "${match[1] ?? ''}" is empty: declare its nodes inside the subgraph block.`,
			});
		if (hasGraphEdges(diagram) && !/class="edge"/.test(svg))
			report({
				element,
				severity: 'error',
				rule: 'diagram',
				message: 'No arrows rendered: check the arrow syntax, e.g. a --> b.',
			});
	} catch (error) {
		report({
			element,
			severity: 'error',
			rule: 'diagram',
			message: `Diagram does not render: ${String(error).replace(/^Error: /, '')}`,
		});
	}
}

/** Catch bare Markdown that an HTML formatter re-wrapped onto a single line. */
export function checkBareMarkdownFormatting(elements: readonly HtmlElement[]): LocationFinding[] {
	const findings: LocationFinding[] = [];
	for (const element of elements) {
		if (!markdownHosts.has(element.tagName)) continue;
		for (const child of element.childNodes) {
			if (!('value' in child) || typeof child.value !== 'string' || isHtmlElement(child)) continue;
			const firstLine = child.sourceCodeLocation?.startLine ?? 1;
			const lines = child.value.split('\n');
			lines.forEach((line, index): void => {
				const place = { line: firstLine + index, column: line.search(/\S/) + 1 };
				const heading = /^\s*#{1,6}\s+(.+)$/.exec(line);
				const next = lines[index + 1]?.trim() ?? '';
				if (heading && next && !next.startsWith('<'))
					findings.push({
						...place,
						severity: 'warning',
						rule: 'markdown',
						message:
							'Put a blank line after each heading; a formatter has joined this heading to the text below it.',
					});
				if (/^\s*[-*+]\s/.test(line) && (line.match(/\s-\s/g) ?? []).length >= 2)
					findings.push({
						...place,
						severity: 'warning',
						rule: 'markdown',
						message:
							'Several list items share one line; a formatter has joined the list. Put each "- item" on its own line.',
					});
			});
		}
	}
	return findings;
}
