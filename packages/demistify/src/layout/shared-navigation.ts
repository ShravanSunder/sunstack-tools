import type { SearchDestination } from '../core/document-search.ts';
import { deliveryMapGroups } from '../core/map-kind.ts';
import {
	navigationTargetHref,
	sharedMapReference,
	sharedNavigationSchema,
	type SharedMapNode,
	type SharedNavigation,
} from '../core/shared-navigation.ts';
import { installRoutes, walkthroughAddressKeys, type Route } from './route.ts';
import { createSharedMap } from './shared-map.ts';

export interface LoadedNavigation {
	readonly navigation: SharedNavigation;
	readonly sourceUrl: string;
}

interface MapSearchAncestry {
	readonly labels: readonly string[];
	readonly project?: string | undefined;
	readonly deliverable?: string | undefined;
}

/** Index full destinations and keep generated result paths to the owning project and deliverable. */
export function sharedMapDestinations(source: LoadedNavigation): readonly SearchDestination[] {
	const entries: SearchDestination[] = [];
	const indexedRecords = new Set<string>();
	function visit(
		nodes: readonly SharedMapNode[],
		path: readonly number[],
		ancestry: MapSearchAncestry,
	): void {
		for (const [index, node] of nodes.entries()) {
			if (node.ref) continue;
			const position = [...path, index];
			const recordId = node.id?.startsWith('record:') ? node.id.split(':').at(-1) : undefined;
			if (recordId) {
				if (indexedRecords.has(recordId)) continue;
				indexedRecords.add(recordId);
			}
			const localRecordId = recordId?.split('/').at(-1);
			const milestoneId =
				node.kind === 'milestone' ? node.id?.replace(/^milestone:/, '') : undefined;
			entries.push({
				kind: 'map',
				mapKind: node.kind,
				title: localRecordId ? `${localRecordId} · ${node.title}` : node.title,
				description: node.description,
				searchContext: [milestoneId, node.searchContext].filter(Boolean).join(' ') || undefined,
				icon: node.icon,
				pageTitle: ancestry.project ?? 'Map',
				ancestors: node.kind
					? [ancestry.project, ancestry.deliverable].filter((label) => label !== undefined)
					: ancestry.labels,
				href:
					node.target && !node.children.length
						? navigationTargetHref(source.navigation, node.target, source.sourceUrl)
						: `#${encodeURIComponent(sharedMapReference(position, node.id))}`,
			});
			const ownsGuides = node.kind === 'group' && node.id?.startsWith('group:guides:');
			visit(node.children, position, {
				labels: [...ancestry.labels, node.title],
				project: node.kind === 'project' || ownsGuides ? node.title : ancestry.project,
				deliverable:
					node.kind === 'deliverable' ? node.id?.split('/').at(-1) : ancestry.deliverable,
			});
		}
	}
	visit(source.navigation.map, [], { labels: [] });
	return entries;
}

export function hierarchicalSearchPages(
	source: LoadedNavigation,
): readonly SearchDestination[] | undefined {
	const { pages } = source.navigation;
	if (!pages.some((page) => page.parent !== undefined)) return undefined;
	const entries: SearchDestination[] = [];
	function visit(parent: string | undefined, ancestors: readonly string[]): void {
		for (const page of pages) {
			if (page.parent !== parent) continue;
			entries.push({
				kind: 'page',
				title: page.title,
				pageTitle: page.title,
				icon: page.icon,
				ancestors,
				href: new URL(page.href, source.sourceUrl).href,
			});
			visit(page.id, [...ancestors, page.title]);
		}
	}
	visit(undefined, []);
	return entries;
}

const deliveryGroupsByKey = new Map(Object.entries(deliveryMapGroups));

// Bundles published before the menu change still use the same generated group IDs.
function normalizeDeliveryMapGroups(nodes: readonly SharedMapNode[]): void {
	for (const node of nodes) {
		if (node.kind === 'deliverable' && node.id) {
			const groupPrefix = `group:${node.id}:`;
			node.children = node.children.filter((child): boolean => {
				if (child.kind !== 'group' || !child.id?.startsWith(groupPrefix)) return true;
				const key = child.id.slice(groupPrefix.length);
				if (key === 'links' || key === 'work') return false;
				const group = deliveryGroupsByKey.get(key);
				if (group) {
					child.title = group.title;
					child.icon = group.icon;
				}
				return true;
			});
		}
		normalizeDeliveryMapGroups(node.children);
	}
}

/** Load once at the source boundary; every control receives the same validated meaning. */
export async function loadSharedNavigation(
	reference: string,
	signal: AbortSignal,
): Promise<LoadedNavigation> {
	if (!reference.trim()) throw new Error('Shared navigation needs a JSON source URL.');
	const address = new URL(reference, document.baseURI);
	const response = await fetch(address, { signal, cache: 'no-cache' });
	if (!response.ok) throw new Error(`Navigation request failed: HTTP ${response.status}`);
	const raw: unknown = await response.json();
	const parsed = sharedNavigationSchema.safeParse(raw);
	if (!parsed.success)
		throw new Error(parsed.error.issues.map((issue): string => issue.message).join('; '));
	normalizeDeliveryMapGroups(parsed.data.map);
	return { navigation: parsed.data, sourceUrl: response.url || address.href };
}

export function sharedPageLinks(source: LoadedNavigation): readonly HTMLAnchorElement[] {
	return source.navigation.pages.map((page): HTMLAnchorElement => {
		const link = document.createElement('a');
		link.href = new URL(page.href, source.sourceUrl).href;
		link.textContent = page.title;
		link.setAttribute('icon', page.icon);
		return link;
	});
}

export function sharedWalkthroughDestinations(
	source: LoadedNavigation,
): readonly SearchDestination[] {
	const collectionHome = source.navigation.pages[0];
	if (!collectionHome) return [];
	return source.navigation.walkthroughs.map((route): SearchDestination => {
		const home = source.navigation.pages.find((page) => page.id === route.home) ?? collectionHome;
		const first = route.steps[0];
		if (!first) throw new Error('A Walkthrough needs a first stop.');
		const homeUrl = navigationTargetHref(source.navigation, { page: home.id }, source.sourceUrl);
		const address = new URL(
			first.target
				? navigationTargetHref(source.navigation, first.target, source.sourceUrl)
				: homeUrl,
		);
		address.searchParams.set('ex-tour', homeUrl);
		address.searchParams.set('ex-route', route.id);
		address.searchParams.set('ex-step', '0');
		return {
			kind: 'walkthrough',
			title: route.title,
			description: route.description,
			pageTitle: home.title,
			ancestors: [],
			href: address.href,
		};
	});
}

/** Reuse the existing player and drawer; JSON does not introduce another navigation engine. */
export function mountSharedNavigation(source: LoadedNavigation, scope: HTMLElement): () => void {
	const { navigation, sourceUrl } = source;
	const home = navigation.pages[0];
	if (!home) throw new Error('Shared navigation needs a home page.');
	const here = new URL(location.href);
	here.hash = '';
	for (const key of walkthroughAddressKeys) here.searchParams.delete(key);
	const routes: readonly Route[] = navigation.walkthroughs.map((route): Route => ({
		id: route.id,
		label: route.title,
		description: route.description,
		home: navigationTargetHref(navigation, { page: route.home ?? home.id }, sourceUrl),
		variations: false,
		steps: route.steps.map((step) => {
			if (!step.target)
				return {
					page: undefined,
					targetId: undefined,
					narration: step.narration,
					open: undefined,
					icon: step.icon,
				};
			const address = new URL(navigationTargetHref(navigation, step.target, sourceUrl));
			const fragment = decodeURIComponent(address.hash.slice(1));
			address.hash = '';
			const samePage = address.href === here.href;
			return {
				page: samePage ? undefined : address.href,
				targetId: fragment,
				narration: step.narration,
				open: undefined,
				icon: step.icon,
			};
		}),
	}));
	const map = navigation.map.length ? createSharedMap({ scope, navigation, sourceUrl }) : undefined;
	if (map) scope.append(map);
	const disposeRoutes = installRoutes(routes);
	return (): void => {
		map?.remove();
		disposeRoutes();
	};
}
