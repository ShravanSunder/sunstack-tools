import { basename, relative, sep } from 'node:path';

import { parse, type DefaultTreeAdapterMap } from 'parse5';

import { readerPageKindIcon } from '../../core/icons.ts';
import {
	sharedNavigationSchema,
	type NavigationPage,
	type NavigationTarget,
	type SharedMapNode,
	type SharedNavigation,
} from '../../core/shared-navigation.ts';
import { qualifyRecord } from './record-projection.ts';
import {
	recordLabel,
	type AuthoredMapNode,
	type AuthoredNavigationTarget,
	type DesignCore,
	type DesignRecord,
} from './schema.ts';

export type LocatedNavigationPage = NavigationPage & { readonly file: string };
export type NavigationRegistry = ReadonlyMap<string, NavigationPage>;

export function pageKind(pageId: string): NonNullable<NavigationPage['kind']> {
	switch (pageId) {
		case 'overview':
		case 'requirements':
		case 'specification':
		case 'program-design':
		case 'verification-design':
		case 'decisions':
		case 'work-log':
			return pageId;
		case 'verification':
			return 'verification-design';
		default:
			return pageId.startsWith('worklog-') ? 'work-log' : 'page';
	}
}

function projectHierarchy(pages: readonly NavigationPage[]): NavigationPage[] {
	const root = pages[0];
	if (!root) return [];
	const authoredHierarchy = pages.some((page) => page.parent !== undefined);
	return pages.map((page, index) => {
		const kind = page.kind ?? (index === 0 ? 'overview' : pageKind(page.id));
		return {
			...page,
			kind,
			icon: readerPageKindIcon(kind) ?? page.icon,
			...(!authoredHierarchy && index !== 0 && { parent: root.id }),
		};
	});
}

function pageHref(directory: string, file: string): string {
	return relative(directory, file).split(sep).map(encodeURIComponent).join('/');
}

function readText(node: DefaultTreeAdapterMap['node']): string {
	if ('value' in node) return node.value;
	return 'childNodes' in node ? node.childNodes.map(readText).join('') : '';
}

function heading(node: DefaultTreeAdapterMap['node'], tag: string): string {
	if ('tagName' in node && node.tagName === tag) return readText(node).trim();
	if (!('childNodes' in node)) return '';
	for (const child of node.childNodes) {
		const title = heading(child, tag);
		if (title) return title;
	}
	return '';
}

export function initiativePage(
	root: string,
	file: string,
	html: string,
	home: boolean,
): LocatedNavigationPage {
	const slug = relative(root, file)
		.replace(/\.html$/i, '')
		.replace(/[^A-Za-z0-9-]+/g, '-');
	const id = home ? 'home' : /^[A-Za-z]/.test(slug) ? slug : `page-${slug}`;
	const document = parse(html);
	const kind = home ? 'home' : pageKind(basename(file, '.html'));
	return {
		id,
		title: heading(document, 'h1') || heading(document, 'title') || basename(file, '.html'),
		file,
		href: pageHref(root, file),
		icon: readerPageKindIcon(kind) ?? 'file',
		kind,
	};
}

export function buildNavigationRegistry(
	initiativePages: readonly LocatedNavigationPage[],
	projects: readonly {
		readonly name: string;
		readonly pages: readonly (LocatedNavigationPage & { readonly owned: boolean })[];
	}[],
): NavigationRegistry {
	const registry = new Map<string, NavigationPage>();
	const initiativeHome = initiativePages[0]?.id;
	const firstProject = projects[0];
	const firstOverview = firstProject?.pages[0];
	const rootId =
		initiativeHome ?? (firstOverview && firstProject && `${firstProject.name}/${firstOverview.id}`);
	if (!rootId) return registry;
	for (const [index, { file, ...page }] of initiativePages.entries())
		registry.set(file, { ...page, ...(index > 0 && { parent: rootId }) });
	for (const project of projects) {
		const overview = project.pages[0];
		if (!overview) continue;
		const overviewId = registry.get(overview.file)?.id ?? `${project.name}/${overview.id}`;
		for (const [index, { file, owned, ...page }] of project.pages.entries()) {
			if ((!owned && index > 0) || registry.has(file)) continue;
			const id = `${project.name}/${page.id}`;
			const parent = index === 0 ? rootId : overviewId;
			const kind = index === 0 ? 'overview' : (page.kind ?? pageKind(page.id));
			registry.set(file, {
				...page,
				id,
				kind,
				icon: readerPageKindIcon(kind) ?? page.icon,
				...(id !== rootId && { parent }),
			});
		}
	}
	// A project can declare a link to a peer or to an extra page outside all project directories.
	// Give each file one canonical ID, so current-page matching also works for peers.
	for (const project of projects) {
		const overview = project.pages[0];
		if (!overview) continue;
		for (const { file, owned, ...page } of project.pages) {
			if (owned || registry.has(file)) continue;
			registry.set(file, {
				...page,
				id: `${project.name}/${page.id}`,
				parent: registry.get(overview.file)?.id ?? `${project.name}/${overview.id}`,
				kind: page.kind ?? pageKind(page.id),
			});
		}
	}
	return registry;
}

export function rebaseProjectNavigation(
	directory: string,
	registry: NavigationRegistry,
	navigation?: SharedNavigation,
	localPages: ReadonlyMap<string, string> = new Map(),
): SharedNavigation {
	const home = navigation?.pages[0];
	function targetId(target: NavigationTarget): NavigationTarget {
		const file = localPages.get(target.page);
		const canonical = file && registry.get(file);
		if (!canonical) throw new Error(`No initiative navigation page for ${target.page}.`);
		return { ...target, page: canonical.id };
	}
	function mapNode(node: SharedMapNode): SharedMapNode {
		return {
			...node,
			...(node.target && { target: targetId(node.target) }),
			children: node.children.map(mapNode),
		};
	}
	return sharedNavigationSchema.parse({
		version: 1,
		pages: Array.from(registry, ([file, page]) => ({ ...page, href: pageHref(directory, file) })),
		map: navigation?.map.map(mapNode) ?? [],
		walkthroughs:
			navigation?.walkthroughs.map((route) => ({
				...route,
				...(home && { home: targetId({ page: route.home ?? home.id }).page }),
				steps: route.steps.map((step) => ({
					...step,
					...(step.target && { target: targetId(step.target) }),
				})),
			})) ?? [],
	});
}

interface NavigationRecords {
	readonly source: string;
	readonly records: ReadonlyMap<string, DesignRecord>;
	readonly namespace?: string | undefined;
}

export function compileDesignNavigation(
	design: Pick<DesignCore, 'pages' | 'mapGroups' | 'walkthroughs'>,
	{ source, records, namespace }: NavigationRecords,
	targetForRecord?: (id: string) => NavigationTarget | undefined,
): SharedNavigation {
	function resolveRecord(reference: string): DesignRecord {
		if (!namespace && reference.includes('/'))
			throw new Error(`Qualified reference ${reference} requires demistify initiative check.`);
		const record = records.get(qualifyRecord(namespace, reference));
		if (!record) throw new Error(`${source}: unknown design record ${reference}.`);
		return record;
	}

	function resolveTarget(target: AuthoredNavigationTarget): NavigationTarget | undefined {
		if ('page' in target) return target;
		const record = resolveRecord(target.record);
		return targetForRecord?.(record.id);
	}

	function resolveMapNode(node: AuthoredMapNode): SharedMapNode {
		const { title, target, children, ...label } = node;
		const record = target && 'record' in target ? resolveRecord(target.record) : undefined;
		const resolvedTitle = title ?? (record && recordLabel(record));
		if (!resolvedTitle) throw new Error('A Map node without a record needs a title.');
		const destination = record ? targetForRecord?.(record.id) : target && resolveTarget(target);
		return {
			...label,
			title: resolvedTitle,
			...(destination && { target: destination }),
			children: children.map(resolveMapNode),
		};
	}

	return sharedNavigationSchema.parse({
		version: 1,
		pages: projectHierarchy(design.pages),
		map: design.mapGroups.map(resolveMapNode),
		walkthroughs: (design.walkthroughs ?? []).map(({ id, title, description, steps }) => ({
			id,
			title,
			description,
			steps: steps.map(({ target, narration, icon }) => ({
				narration,
				icon,
				target: resolveTarget(target),
			})),
		})),
	});
}
