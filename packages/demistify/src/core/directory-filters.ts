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
	timestamp: z.iso.datetime({ offset: true }).optional(),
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

export const directoryDatePresets = {
	'last-hour': { label: 'Last hour', hours: 1 },
	'last-day': { label: 'Last day', hours: 24 },
	'last-2-days': { label: 'Last 2 days', hours: 48 },
	'last-3-days': { label: 'Last 3 days', hours: 72 },
	'last-week': { label: 'Last week', hours: 168 },
	'last-2-weeks': { label: 'Last 2 weeks', hours: 336 },
	'last-month': { label: 'Last month', hours: undefined },
} as const;
export type DirectoryDatePreset = keyof typeof directoryDatePresets;

export function isDirectoryDatePreset(value: string): value is DirectoryDatePreset {
	return Object.hasOwn(directoryDatePresets, value);
}

const dateKeys = ['range', 'from', 'to'] as const;
type DirectoryRow = DirectoryFilterData['rows'][number];

function localDateKey(timestamp: number): string {
	const date = new Date(timestamp);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function calendarMonthBefore(now: number): number {
	const date = new Date(now);
	const day = date.getDate();
	date.setDate(1);
	date.setMonth(date.getMonth() - 1);
	const monthLength = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
	date.setDate(Math.min(day, monthLength));
	return date.getTime();
}

function matchesRelativeDate(row: DirectoryRow, value: string | undefined, now: number): boolean {
	if (!value || !isDirectoryDatePreset(value)) return false;
	const hours = directoryDatePresets[value].hours;
	const start = hours === undefined ? calendarMonthBefore(now) : now - hours * 3_600_000;
	if (row.timestamp) {
		const time = Date.parse(row.timestamp);
		return start <= time && time <= now;
	}
	return (
		value !== 'last-hour' &&
		!!row.date &&
		localDateKey(start) <= row.date &&
		row.date <= localDateKey(now)
	);
}

export function readDirectoryFilters(
	data: DirectoryFilterData,
	query: URLSearchParams,
): Map<string, string[]> {
	const selected = new Map<string, string[]>();
	for (const facet of data.facets) {
		const values = [...new Set(query.getAll(facet.key).filter(Boolean))];
		if (values.length) selected.set(facet.key, values);
	}
	const range = data.date ? query.get('range') : null;
	if (range) selected.set('range', [range]);
	else if (data.date)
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
	row: DirectoryRow,
	selected: DirectoryFilterState,
	now = Date.now(),
): boolean {
	for (const [key, values] of selected) {
		if (!values.length) continue;
		if (key === 'range') {
			if (!matchesRelativeDate(row, values[0], now)) return false;
		} else if (key === 'from' || key === 'to') {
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
	now = Date.now(),
): number {
	const candidate = new Map(selected);
	candidate.set(key, [value]);
	return data.rows.filter((row) => directoryRowMatches(row, candidate, now)).length;
}

export function writeDirectoryFilters(
	data: DirectoryFilterData,
	query: URLSearchParams,
	selected: DirectoryFilterState,
): URLSearchParams {
	const next = new URLSearchParams(query);
	const keys = [...data.facets.map(({ key }) => key), ...(data.date ? dateKeys : [])];
	for (const key of keys) next.delete(key);
	for (const key of keys)
		for (const value of [...new Set(selected.get(key) ?? [])].toSorted()) next.append(key, value);
	return next;
}
