import { subjectIconAliases, subjectIcons } from './core/subject-icons.ts';
import { toneAliases, toneNames } from './core/tone-names.ts';
import type { AttributeProblem, AttributeSpec, ElementSpec } from './vocabulary-types.ts';

/** Attributes valid on every element. */
const globalAttributes = new Set([
	'id',
	'class',
	'style',
	'slot',
	'hidden',
	'lang',
	'dir',
	'tabindex',
	'role',
	'title',
	'popover',
]);

const toneNameSet: ReadonlySet<string> = new Set(toneNames);

const islandAttributes: Readonly<Record<string, AttributeSpec>> = {
	layer: {
		description: 'A layer readers can switch on and off (e.g. "proposed").',
		type: { kind: 'text' },
	},
	zoom: {
		description: 'Bare `zoom` adds sidebar and expand buttons; "none" removes them.',
		type: { kind: 'enum', values: ['', 'none'] },
	},
};

/** Common mistakes mapped to the attribute or value that was meant. */
const attributeAliases: Readonly<Record<string, string>> = {
	type: 'tone',
	kind: 'tone',
	variant: 'tone',
	color: 'tone',
	severity: 'tone',
	status: 'tone',
	heading: 'title',
	name: 'title',
	columns: 'cols',
	target: 'to',
	href: 'to',
	language: 'lang',
	'start-line': 'start',
};

function editDistance(first: string, second: string): number {
	const row = Array.from({ length: second.length + 1 }, (_, index): number => index);
	for (let outer = 1; outer <= first.length; outer += 1) {
		let diagonal = row[0] ?? 0;
		row[0] = outer;
		for (let inner = 1; inner <= second.length; inner += 1) {
			const above = row[inner] ?? 0;
			row[inner] = Math.min(
				above + 1,
				(row[inner - 1] ?? 0) + 1,
				diagonal + (first[outer - 1] === second[inner - 1] ? 0 : 1),
			);
			diagonal = above;
		}
	}
	return row[second.length] ?? 0;
}

/** The closest known name within two edits, if exactly one is that close. */
export function closest(name: string, candidates: Iterable<string>): string | undefined {
	const near = Array.from(candidates).filter(
		(candidate): boolean => editDistance(name, candidate) <= 2,
	);
	return near.length === 1 ? near[0] : undefined;
}

function checkAttributeValue(
	name: string,
	value: string,
	spec: AttributeSpec,
): AttributeProblem | undefined {
	const { type } = spec;
	if (type.kind === 'flag' && (value === 'false' || value === 'no'))
		return {
			attribute: name,
			severity: 'warning',
			message: `${name}="${value}" still turns ${name} on; remove the attribute instead.`,
		};
	if (type.kind === 'enum' && !type.values.includes(value)) {
		const aliases: Readonly<Record<string, string>> | undefined =
			type.values === toneNames
				? toneAliases
				: type.values === subjectIcons
					? subjectIconAliases
					: undefined;
		const alias = aliases?.[value];
		const meant = alias ?? closest(value, type.values);
		return {
			attribute: name,
			// A known synonym still works at runtime; it is only worth writing the real name.
			...(alias ? { severity: 'warning' as const } : {}),
			message: meant
				? `${name}="${value}" is not a known ${name}; write ${name}="${meant}".`
				: `${name}="${value}" is not one of: ${type.values.join(', ')}.`,
			...(meant ? { fix: { value: meant } } : {}),
		};
	}
	if (type.kind === 'number') {
		const number = Number(value);
		if (!Number.isInteger(number) || number < type.min || number > type.max)
			return {
				attribute: name,
				message: `${name}="${value}" must be a whole number from ${type.min} to ${type.max}.`,
			};
	}
	if ((type.kind === 'id' || type.kind === 'ids' || spec.required) && value.trim() === '')
		return { attribute: name, message: `${name} is empty.` };
	return undefined;
}

export interface ElementAttributeCheck {
	readonly vocabulary: Readonly<Record<string, ElementSpec>>;
	readonly layoutAttributes: Readonly<Record<string, AttributeSpec>>;
	readonly element: string;
	readonly attributes: ReadonlyMap<string, string>;
	readonly parent: string | undefined;
}

/** Validate one element's attributes against the vocabulary and parent-granted child attributes. */
export function checkElementAttributes({
	vocabulary,
	layoutAttributes,
	element,
	attributes,
	parent,
}: ElementAttributeCheck): AttributeProblem[] {
	const spec = vocabulary[element];
	const granted = parent ? vocabulary[parent]?.childAttributes : undefined;
	const problems: AttributeProblem[] = [];
	if (spec)
		for (const [name, attribute] of Object.entries(spec.attributes))
			if (attribute.required && !attributes.has(name))
				problems.push({ attribute: name, message: `<${element}> needs ${name}="…".` });
			else if (attribute.recommended && !attributes.has(name))
				problems.push({
					attribute: name,
					severity: 'warning',
					message:
						name === 'tone'
							? `<${element}> has no tone, so no ${attributes.has('icon') ? '' : 'icon or '}colour; add tone="…" for its status or kind (timing and location go in tag).`
							: `<${element}> should have ${name}="…".`,
				});
	for (const [name, value] of attributes) {
		if (
			globalAttributes.has(name) ||
			(name.startsWith('data-') && !layoutAttributes[name]) ||
			name.startsWith('aria-')
		)
			continue;
		const known =
			layoutAttributes[name] ??
			granted?.[name] ??
			spec?.attributes[name] ??
			(spec ? islandAttributes[name] : undefined);
		if (known) {
			// The legacy free-form callout type stays valid; only a tone written as type is moved.
			if (element === 'ex-callout' && name === 'type') {
				if (toneNameSet.has(value))
					problems.push({
						attribute: name,
						severity: 'warning',
						message: `Write tone="${value}" instead of type.`,
						fix: { name: 'tone' },
					});
				continue;
			}
			const problem = checkAttributeValue(name, value, known);
			if (problem) problems.push(problem);
			continue;
		}
		if (!spec) continue;
		const names = [...Object.keys(spec?.attributes ?? {}), ...Object.keys(granted ?? {})];
		const alias = attributeAliases[name];
		const meant = alias && names.includes(alias) ? alias : closest(name, names);
		// Moving a value into tone also maps tone synonyms (type="warning" becomes tone="risk").
		const movedValue =
			meant === 'tone' && !toneNameSet.has(value)
				? (toneAliases[value] ?? closest(value, toneNames))
				: undefined;
		const host =
			granted?.[name] === undefined && parent && !spec ? `<${parent}> child` : `<${element}>`;
		problems.push({
			attribute: name,
			message: `${host} has no attribute "${name}".${meant ? ` Use ${meant}.` : ` Known: ${names.join(', ') || 'none'}.`}`,
			...(meant && !attributes.has(meant)
				? { fix: movedValue ? { name: meant, value: movedValue } : { name: meant } }
				: {}),
		});
	}
	return problems;
}
