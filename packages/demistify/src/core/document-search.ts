import { z } from 'zod';

import { mapKindSchema } from './map-kind.ts';
import { subjectIcons } from './subject-icons.ts';

function navigableHref(value: string): boolean {
	try {
		return ['http:', 'https:', 'file:'].includes(
			new URL(value, 'https://document.invalid/').protocol,
		);
	} catch {
		return false;
	}
}

/** The authoring index and browser share one destination shape; document content owns its labels. */
export const searchDestinationSchema = z.strictObject({
	kind: z.enum(['page', 'heading', 'walkthrough', 'journey', 'map']),
	mapKind: mapKindSchema.optional(),
	icon: z.enum(subjectIcons).optional(),
	title: z.string().min(1),
	pageTitle: z.string().min(1),
	ancestors: z.array(z.string().min(1)).readonly(),
	href: z.string().min(1).refine(navigableHref, 'Search destinations must be document links.'),
	description: z.string().optional(),
	searchContext: z.string().optional(),
});
export const documentSearchIndexSchema = z.array(searchDestinationSchema).readonly();
export type SearchDestination = z.infer<typeof searchDestinationSchema>;
export type SearchScope = 'all' | 'pages' | 'walkthroughs';

function searchWords(value: string): string {
	return value
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLocaleLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/** Joined spellings can start at a word boundary and span consecutive words in one field. */
function matchesSearchTerm(text: string, term: string): boolean {
	if (text.includes(term)) return true;
	if (!text.includes(' ')) return false;
	const joined = text.replaceAll(' ', '');
	let offset = 0;
	for (const word of text.split(' ')) {
		if (joined.startsWith(term, offset)) return true;
		offset += word.length;
	}
	return false;
}

/** Exact and title matches precede ancestry matches; an empty query preserves document order. */
export function searchDocumentDestinations(
	entries: readonly SearchDestination[],
	query: string,
	scope: SearchScope,
): readonly SearchDestination[] {
	const normalized = searchWords(query);
	const terms = normalized.split(' ').filter(Boolean);
	return entries
		.flatMap((entry, index): { entry: SearchDestination; rank: number; index: number }[] => {
			if (scope === 'pages' && entry.kind !== 'page') return [];
			if (scope === 'walkthroughs' && entry.kind !== 'walkthrough' && entry.kind !== 'journey')
				return [];
			const title = searchWords(entry.title);
			const ownContext = [entry.description, entry.searchContext];
			const context = (
				entry.kind === 'map' ? ownContext : [entry.pageTitle, ...entry.ancestors, ...ownContext]
			).map((field) => searchWords(field ?? ''));
			const titleMatches = terms.every((term): boolean => matchesSearchTerm(title, term));
			if (
				!titleMatches &&
				!terms.every(
					(term): boolean =>
						matchesSearchTerm(title, term) ||
						context.some((field): boolean => matchesSearchTerm(field, term)),
				)
			)
				return [];
			const rank = !normalized
				? 0
				: title === normalized
					? 100
					: title.startsWith(normalized)
						? 80
						: titleMatches
							? 60
							: 20;
			return [{ entry, rank, index }];
		})
		.toSorted((first, second): number => second.rank - first.rank || first.index - second.index)
		.map((match): SearchDestination => match.entry);
}
