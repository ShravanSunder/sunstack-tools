import { expect, test } from 'vitest';

import {
	directoryFilterSchema,
	directoryOptionCount,
	directoryRowMatches,
	readDirectoryFilters,
	writeDirectoryFilters,
} from './directory-filters.ts';

const config = directoryFilterSchema.parse({
	facets: [
		{
			key: 'project',
			label: 'Project',
			icon: 'folder',
			options: [
				{ value: 'sessions', label: 'Sessions' },
				{ value: 'wakes', label: 'Wakes' },
			],
		},
		{ key: 'milestone', label: 'Milestone', icon: 'flag', options: [{ value: 'M2', label: 'M2' }] },
	],
	rows: [
		{ facets: { project: ['sessions', 'wakes'], milestone: ['M2'] }, date: '2026-12-02' },
		{ facets: { project: ['sessions'], milestone: [] } },
		{ facets: { project: ['wakes'], milestone: ['M2'] }, date: '2026-12-03' },
	],
	date: true,
});

test('opens a project and milestone scoped directory directly from the URL and intersects facets', (): void => {
	const selected = readDirectoryFilters(
		config,
		new URLSearchParams('project=sessions&milestone=M2'),
	);
	expect(config.rows.map((row) => directoryRowMatches(row, selected))).toEqual([
		true,
		false,
		false,
	]);
});

test('inclusive dates exclude historical unknown dates and clearing filters preserves unrelated URL state', (): void => {
	const query = new URLSearchParams('project=sessions&from=2026-12-02&to=2026-12-02&comment=abc');
	const selected = readDirectoryFilters(config, query);
	expect(config.rows.map((row) => directoryRowMatches(row, selected))).toEqual([
		true,
		false,
		false,
	]);
	expect(writeDirectoryFilters(config, query, new Map()).toString()).toBe('comment=abc');
});

test('rejects malformed facet definitions and retains stale query values', (): void => {
	expect(
		directoryFilterSchema.safeParse({
			...config,
			rows: [{ facets: { project: ['unregistered'] } }],
		}).success,
	).toBe(false);
	const selected = readDirectoryFilters(
		config,
		new URLSearchParams('project=unknown&from=not-a-date'),
	);
	expect([...selected]).toEqual([
		['project', ['unknown']],
		['from', ['not-a-date']],
	]);
	expect(config.rows.some((row) => directoryRowMatches(row, selected))).toBe(false);
});

test('repeated values are OR within a facet, AND across facets, and round trip on reload', (): void => {
	const query = new URLSearchParams('project=sessions&project=wakes&milestone=M2&project=wakes');
	const selected = readDirectoryFilters(config, query);
	expect(config.rows.map((row) => directoryRowMatches(row, selected))).toEqual([true, false, true]);
	expect(writeDirectoryFilters(config, query, selected).toString()).toBe(
		'project=sessions&project=wakes&milestone=M2',
	);
});

test('facet counts are evaluated against the other selected facets', (): void => {
	const selected = readDirectoryFilters(
		config,
		new URLSearchParams('project=sessions&milestone=M2'),
	);
	expect(directoryOptionCount(config, selected, 'project', 'wakes')).toBe(2);
	expect(directoryOptionCount(config, selected, 'project', 'sessions')).toBe(1);
});

test('contradictory date bounds match no records and preserve the original bounds', (): void => {
	const selected = readDirectoryFilters(
		config,
		new URLSearchParams('from=2026-12-05&to=2026-12-01'),
	);
	expect(config.rows.some((row) => directoryRowMatches(row, selected))).toBe(false);
	expect(writeDirectoryFilters(config, new URLSearchParams(), selected).toString()).toBe(
		'from=2026-12-05&to=2026-12-01',
	);
});

test('Last hour matches only records with a timestamp in the rolling hour', (): void => {
	const now = Date.parse('2026-12-06T12:00:00Z');
	const selected = readDirectoryFilters(
		config,
		new URLSearchParams('range=last-hour&from=2026-12-05'),
	);
	const matches = (timestamp?: string): boolean =>
		directoryRowMatches(
			{ facets: {}, date: '2026-12-06', ...(timestamp && { timestamp }) },
			selected,
			now,
		);
	expect(matches('2026-12-06T06:00:00-05:00')).toBe(true);
	expect(matches('2026-12-06T10:59:59Z')).toBe(false);
	expect(matches('2026-12-06T12:01:00Z')).toBe(false);
	expect(matches()).toBe(false);
	expect(
		writeDirectoryFilters(config, new URLSearchParams('from=2026-12-05'), selected).toString(),
	).toBe('range=last-hour');
});

test('longer presets include date-only records on the lower boundary', (): void => {
	const now = new Date(2026, 4, 31, 12).getTime();
	const matches = (date: string, range: string): boolean =>
		directoryRowMatches(
			{ facets: {}, date },
			readDirectoryFilters(config, new URLSearchParams({ range })),
			now,
		);
	expect(matches('2026-05-29', 'last-2-days')).toBe(true);
	expect(matches('2026-05-28', 'last-2-days')).toBe(false);
	expect(matches('2026-04-30', 'last-month')).toBe(true);
	expect(matches('2026-04-29', 'last-month')).toBe(false);
	expect(matches('2026-06-01', 'last-month')).toBe(false);
});
