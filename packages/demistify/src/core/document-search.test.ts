import { expect, it } from 'vitest';

import {
	documentSearchIndexSchema,
	searchDocumentDestinations,
	type SearchDestination,
} from './document-search.ts';

const entries: readonly SearchDestination[] = [
	{
		kind: 'page',
		title: 'Summary reference',
		pageTitle: 'Summary reference',
		ancestors: [],
		href: 'reference.html',
	},
	{
		kind: 'heading',
		title: 'Summary',
		pageTitle: 'Architecture',
		ancestors: ['Lookup'],
		href: 'architecture.html#summary',
	},
	{
		kind: 'heading',
		title: 'Summary',
		pageTitle: 'Verification',
		ancestors: ['Expiry'],
		href: 'verification.html#summary',
	},
	{
		kind: 'heading',
		title: 'Résumé',
		pageTitle: 'Architecture',
		ancestors: [],
		href: 'architecture.html#resume',
	},
	{
		kind: 'walkthrough',
		title: 'Review ownership',
		pageTitle: 'Architecture',
		ancestors: [],
		href: 'architecture.html#review',
	},
	{
		kind: 'journey',
		title: 'Checkout',
		pageTitle: 'Screens',
		ancestors: [],
		href: 'screens.html#checkout',
	},
];

it('uses parent context to distinguish equal heading titles and ranks title matches first', (): void => {
	expect(
		searchDocumentDestinations(entries, 'expiry summary', 'all').map((entry): string => entry.href),
	).toEqual(['verification.html#summary']);
	expect(
		searchDocumentDestinations(entries, 'summary', 'all').map((entry): string => entry.href),
	).toEqual(['architecture.html#summary', 'verification.html#summary', 'reference.html']);
	expect(searchDocumentDestinations(entries, 'resume', 'all')[0]?.href).toBe(
		'architecture.html#resume',
	);
	expect(searchDocumentDestinations(entries, 'unrelated needle', 'all')).toEqual([]);
});

it('matches joined spellings across word boundaries without joining unrelated fields', (): void => {
	const destinations = [
		{ title: 'Work Log Directory', pageTitle: 'Initiative', href: 'logs.html' },
		{ title: 'Worklog archive', pageTitle: 'Initiative', href: 'archive.html' },
		{ title: 'Framework logger', pageTitle: 'Initiative', href: 'framework.html' },
		{ title: 'Work', pageTitle: 'Log', href: 'unrelated.html' },
	].map((entry): SearchDestination =>
		Object.assign(entry, { kind: 'page' as const, ancestors: [] }),
	);

	expect(
		searchDocumentDestinations(destinations, 'worklog', 'all').map(({ href }) => href),
	).toEqual(['archive.html', 'logs.html']);
	expect(
		searchDocumentDestinations(destinations, 'worklog directory', 'all').map(({ href }) => href),
	).toEqual(['logs.html']);
	expect(
		searchDocumentDestinations(destinations, 'work log', 'all').map(({ href }) => href),
	).toContain('logs.html');
});

it('keeps page and walkthrough browsing separate, with stable source order', (): void => {
	expect(
		searchDocumentDestinations(entries, '', 'pages').map((entry): string => entry.href),
	).toEqual(['reference.html']);
	expect(
		searchDocumentDestinations(entries, '', 'walkthroughs').map((entry): string => entry.href),
	).toEqual(['architecture.html#review', 'screens.html#checkout']);
});

it('matches generated Map context without a displayed description', (): void => {
	const records = documentSearchIndexSchema.parse([
		{
			kind: 'map',
			title: 'R4 · One identity',
			pageTitle: 'Sessions',
			ancestors: ['Rules'],
			href: 'specification.html#R4',
			searchContext: 'A bound record keeps its address after the end.',
		},
	]);

	const matches = searchDocumentDestinations(records, 'bound record', 'all');

	expect(matches.map(({ href }) => href)).toEqual(['specification.html#R4']);
	expect(matches[0]?.description).toBeUndefined();
	expect(searchDocumentDestinations(records, 'sessions rules', 'all')).toEqual([]);
});

it('rejects malformed or executable destination data instead of enabling a search result', (): void => {
	expect(
		documentSearchIndexSchema.safeParse([{ ...entries[0], href: 'javascript:alert(1)' }]).success,
	).toBe(false);
	expect(documentSearchIndexSchema.safeParse([{ ...entries[0], title: '' }]).success).toBe(false);
	expect(documentSearchIndexSchema.parse(entries)).toHaveLength(6);
});
