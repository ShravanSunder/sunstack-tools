import { z } from 'zod';

import { subjectIcons } from './subject-icons.ts';

const filterOptionSchema = z.strictObject({
	value: z.string().min(1),
	label: z.string().min(1),
});
const filterFacetSchema = z.strictObject({
	key: z.enum(['project', 'milestone', 'scope', 'authority', 'status', 'lead']),
	label: z.string().min(1),
	icon: z.enum(subjectIcons),
	options: z.array(filterOptionSchema),
});
const directoryRowSchema = z.strictObject({
	facets: z.record(z.string(), z.array(z.string())),
	date: z.iso.date().optional(),
});
export const directoryFilterSchema = z
	.strictObject({
		facets: z.array(filterFacetSchema),
		rows: z.array(directoryRowSchema),
		date: z.boolean(),
	})
	.superRefine(({ facets, rows }, context): void => {
		const seen = new Set<string>();
		for (const facet of facets) {
			if (seen.has(facet.key))
				context.addIssue({ code: 'custom', message: `Duplicate directory facet ${facet.key}.` });
			seen.add(facet.key);
			const values = new Set(facet.options.map(({ value }) => value));
			if (values.size !== facet.options.length)
				context.addIssue({
					code: 'custom',
					message: `Invalid or duplicate options for ${facet.key}.`,
				});
			for (const [index, row] of rows.entries()) {
				if ((row.facets[facet.key] ?? []).some((value) => !values.has(value)))
					context.addIssue({
						code: 'custom',
						message: `Unknown ${facet.key} value in row ${index + 1}.`,
					});
			}
		}
		for (const row of rows)
			if (Object.keys(row.facets).some((key) => !seen.has(key)))
				context.addIssue({
					code: 'custom',
					message: 'Directory row contains an undeclared facet.',
				});
	});
export type DirectoryFilterData = z.infer<typeof directoryFilterSchema>;
export type DirectoryFilterState = ReadonlyMap<string, readonly string[]>;
export type DirectoryFacet = DirectoryFilterData['facets'][number];

export function readDirectoryFilters(
	data: DirectoryFilterData,
	query: URLSearchParams,
): Map<string, string[]> {
	const selected = new Map<string, string[]>();
	for (const facet of data.facets) {
		const values = [...new Set(query.getAll(facet.key).filter(Boolean))];
		if (values.length) selected.set(facet.key, values);
	}
	if (data.date)
		for (const key of ['from', 'to']) {
			const date = query.get(key);
			if (date) selected.set(key, [date]);
		}
	return selected;
}

export function directoryDateIsValid(value: string): boolean {
	return z.iso.date().safeParse(value).success;
}

export function directoryRowMatches(
	row: DirectoryFilterData['rows'][number],
	selected: DirectoryFilterState,
): boolean {
	for (const [key, values] of selected) {
		if (!values.length) continue;
		if (key === 'from' || key === 'to') {
			const date = z.iso.date().safeParse(values[0]);
			if (
				!date.success ||
				!row.date ||
				(key === 'from' ? row.date < date.data : row.date > date.data)
			)
				return false;
		} else if (!values.some((value) => row.facets[key]?.includes(value))) return false;
	}
	return true;
}

export function directoryOptionCount(
	data: DirectoryFilterData,
	selected: DirectoryFilterState,
	key: string,
	value: string,
): number {
	const candidate = new Map(selected);
	candidate.set(key, [value]);
	return data.rows.filter((row) => directoryRowMatches(row, candidate)).length;
}

export function writeDirectoryFilters(
	data: DirectoryFilterData,
	query: URLSearchParams,
	selected: DirectoryFilterState,
): URLSearchParams {
	const next = new URLSearchParams(query);
	const keys = [...data.facets.map(({ key }) => key), ...(data.date ? ['from', 'to'] : [])];
	for (const key of keys) next.delete(key);
	for (const key of keys)
		for (const value of [...new Set(selected.get(key) ?? [])].toSorted()) next.append(key, value);
	return next;
}
