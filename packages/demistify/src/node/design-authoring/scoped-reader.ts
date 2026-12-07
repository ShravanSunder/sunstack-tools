import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parse, type DefaultTreeAdapterMap } from 'parse5';

import { isDecision } from '../../core/decision-record.ts';
import { readerEntityVisuals } from '../../core/icons.ts';
import type { InitiativeView } from '../../core/initiative-view.ts';
import {
	milestonePrerequisites,
	type AuthoredReader,
	type MilestoneRecord,
} from '../../core/scoped-reader-view.ts';
import type { NavigationPage } from '../../core/shared-navigation.ts';
import { documentFragmentIds } from '../check.ts';
import type { NavigationRegistry } from './design-navigation.ts';

export function readerPagePath(root: string, href: string): string {
	const file = resolve(root, href);
	const child = relative(root, file);
	if (
		!child ||
		isAbsolute(href) ||
		href.includes('\\') ||
		!href.endsWith('.html') ||
		child === '..' ||
		child.startsWith(`..${sep}`)
	)
		throw new Error(`Reader page must stay inside the initiative: ${href}.`);
	return file;
}

export function readerPageHref(root: string, path: string): string {
	return relative(root, readerPagePath(root, path)).split(sep).map(encodeURIComponent).join('/');
}

export function projectReaderMetadata(
	root: string,
	reader: AuthoredReader,
): { directories: AuthoredReader['directories']; workLogs: AuthoredReader['workLogs'] } {
	return {
		directories: {
			projects: readerPageHref(root, reader.directories.projects),
			milestones: readerPageHref(root, reader.directories.milestones),
			decisions: readerPageHref(root, reader.directories.decisions),
			workLogs: readerPageHref(root, reader.directories.workLogs),
		},
		workLogs: reader.workLogs.map((log) =>
			Object.assign({}, log, {
				page: readerPageHref(root, log.page),
				...(log.fullAccount && { fullAccount: readerPageHref(root, log.fullAccount) }),
				entries: log.entries.map((entry) =>
					Object.assign({}, entry, {
						evidence: entry.evidence.map((evidence) => ({
							page: readerPageHref(root, evidence.page),
							fragment: evidence.fragment,
						})),
					}),
				),
			}),
		),
	};
}

export function projectMilestonePages(
	root: string,
	milestones: readonly MilestoneRecord[],
): MilestoneRecord[] {
	return milestones.map((record) =>
		record.overview
			? Object.assign({}, record, { overview: readerPageHref(root, record.overview) })
			: record,
	);
}

export function validateMilestoneRecords(
	milestones: readonly MilestoneRecord[],
	deliverables: InitiativeView['deliverables'],
): void {
	const byId = new Map(milestones.map((record) => [record.id, record]));
	if (byId.size !== milestones.length) throw new Error('Duplicate milestone ID.');
	const complete = new Set<string>();
	const visiting = new Set<string>();
	function visit(id: string): void {
		if (complete.has(id)) return;
		if (visiting.has(id)) throw new Error(`Milestone prerequisite cycle at ${id}.`);
		const record = byId.get(id);
		if (!record) throw new Error(`Unknown milestone prerequisite ${id}.`);
		visiting.add(id);
		for (const parent of milestonePrerequisites(record)) visit(parent);
		visiting.delete(id);
		complete.add(id);
	}
	for (const milestone of milestones) {
		if (
			new Set(milestonePrerequisites(milestone)).size !== milestonePrerequisites(milestone).length
		)
			throw new Error(`${milestone.id}: duplicate milestone prerequisite.`);
		if (milestone.after && milestone.prerequisites)
			throw new Error(`${milestone.id}: declare prerequisite membership once.`);
		visit(milestone.id);
		if (new Set(milestone.core).size !== milestone.core.length)
			throw new Error(`Duplicate delivery membership in ${milestone.id}.`);
		for (const id of milestone.core)
			if (deliverables[id]?.kind !== 'core')
				throw new Error(`${milestone.id}: unknown core deliverable ${id}.`);
	}
}

export function validateDecisionApplicability(
	view: InitiativeView,
	milestones: readonly MilestoneRecord[],
): void {
	const milestoneIds = new Set(milestones.map((record) => record.id));
	for (const record of view.records)
		if (isDecision(record)) {
			const initiative = record.id.startsWith('initiative/');
			if (record.scope === 'milestone' && (!initiative || !record.appliesTo?.milestones?.length))
				throw new Error(
					`${record.id}: milestone decisions need initiative ownership and explicit milestone applicability.`,
				);
			if (
				(record.scope === 'project' && initiative) ||
				(record.scope === 'initiative' && !initiative)
			)
				throw new Error(`${record.id}: decision scope conflicts with ownership.`);
			for (const project of record.appliesTo?.projects ?? [])
				if (!view.projects[project]) throw new Error(`${record.id}: unknown project ${project}.`);
			for (const milestone of record.appliesTo?.milestones ?? [])
				if (!milestoneIds.has(milestone))
					throw new Error(`${record.id}: unknown milestone ${milestone}.`);
		}
}

function* readerPageElements(
	node: DefaultTreeAdapterMap['node'],
): Generator<DefaultTreeAdapterMap['element']> {
	if ('tagName' in node) yield node;
	if ('childNodes' in node) for (const child of node.childNodes) yield* readerPageElements(child);
}

function* readerPageDeclarations(node: DefaultTreeAdapterMap['node']): Generator<string> {
	for (const element of readerPageElements(node)) {
		const attrs = new Map(element.attrs.map((attr) => [attr.name, attr.value]));
		if (element.tagName === 'meta' && attrs.get('name') === 'demistify-reader-page')
			yield attrs.get('content') ?? '';
		if (
			[
				'ex-projects-directory',
				'ex-milestones-directory',
				'ex-decisions-directory',
				'ex-work-log-directory',
			].includes(element.tagName)
		)
			yield element.tagName;
		if (element.tagName === 'ex-milestone-overview')
			yield `${element.tagName}:${attrs.get('milestone') ?? ''}`;
		if (element.tagName === 'ex-work-log-page')
			yield `${element.tagName}:${attrs.get('log') ?? ''}`;
	}
}
function declaredReaderPage(html: string): string | undefined {
	const declarations = [...readerPageDeclarations(parse(html))];
	if (declarations.length > 1)
		throw new Error('A reader page must declare exactly one standard page identity.');
	return declarations[0];
}

function initiativeNavigationBindingProblem(
	root: string,
	file: string,
	html: string,
	sources: ReadonlySet<string>,
): string | undefined {
	const elements = [...readerPageElements(parse(html))];
	const nav = elements.filter((element) => element.tagName === 'ex-nav');
	const [owner] = nav;
	const source = owner?.attrs.find(({ name }) => name === 'src')?.value;
	const page = relative(root, file);
	if (!owner || nav.length !== 1 || !source?.trim())
		return `${page}: bind exactly one ex-nav to an initiative navigation.generated.json.`;
	let resolved: URL;
	try {
		resolved = new URL(source, pathToFileURL(file));
		if (resolved.search || resolved.hash || !sources.has(fileURLToPath(resolved)))
			return `${page}: ex-nav src must name a generated navigation file for this initiative.`;
	} catch {
		return `${page}: ex-nav src must name a generated navigation file for this initiative.`;
	}
	const nested = [...readerPageElements(owner)];
	if (
		elements.some(
			(element) =>
				element.tagName === 'ex-map' ||
				element.tagName === 'ex-presentation' ||
				(element.tagName === 'base' && element.attrs.some(({ name }) => name === 'href')),
		) ||
		nested.some((element) =>
			element.attrs.some(
				({ name, value }) => name === 'slot' && (value === 'pages' || value === 'presentations'),
			),
		)
	)
		return `${page}: shared navigation cannot be combined with local Pages, Map, Walkthroughs or a base href.`;
	return undefined;
}

export async function validateInitiativeNavigationBindings(
	root: string,
	registry: NavigationRegistry,
	sources: ReadonlySet<string>,
	read: (file: string) => Promise<string>,
): Promise<void> {
	const failures: string[] = [];
	for (const file of registry.keys()) {
		// Bound peak memory when checking a collection of large rendered readers.
		// oxlint-disable-next-line no-await-in-loop
		const problem = initiativeNavigationBindingProblem(root, file, await read(file), sources);
		if (problem) failures.push(problem);
	}
	if (failures.length) throw new Error(`Initiative navigation bindings:\n${failures.join('\n')}`);
}

interface ReaderValidation {
	readonly reader: AuthoredReader;
	readonly milestones: readonly MilestoneRecord[];
	readonly view: InitiativeView;
	readonly root: string;
	readonly read: (file: string) => Promise<string>;
}

export async function validateReaderRecords({
	reader,
	milestones,
	view,
	root,
	read,
}: ReaderValidation): Promise<void> {
	const milestoneIds = new Set(milestones.map((record) => record.id));
	const recordIds = new Map(view.records.map((record) => [record.id, record]));
	const rolePages = [
		{ page: reader.directories.projects, role: 'ex-projects-directory', legacy: false },
		{ page: reader.directories.milestones, role: 'ex-milestones-directory', legacy: false },
		{ page: reader.directories.decisions, role: 'ex-decisions-directory', legacy: false },
		{ page: reader.directories.workLogs, role: 'ex-work-log-directory', legacy: false },
		...milestones.flatMap((milestone) =>
			milestone.overview
				? [
						{
							page: milestone.overview,
							role: `ex-milestone-overview:${milestone.id}`,
							legacy: false,
						},
					]
				: [],
		),
		...reader.workLogs.map((log) => ({
			page: log.page,
			role: `ex-work-log-page:${log.id}`,
			legacy: true,
		})),
	];
	await Promise.all(
		rolePages.map(async ({ page, role, legacy }) => {
			const declared = declaredReaderPage(await read(readerPagePath(root, page)));
			if ((declared || !legacy) && declared !== role)
				throw new Error(
					`${page}: expected ${role}, found ${declared ?? 'no standard page declaration'}.`,
				);
		}),
	);
	const logIds = new Set<string>();
	const fragments = new Map<string, Promise<ReadonlySet<string>>>();
	const targets: { page: string; fragment: string }[] = [];
	async function requireFragment(page: string, fragment: string): Promise<void> {
		const file = readerPagePath(root, page);
		let ids = fragments.get(file);
		if (!ids) {
			ids = read(file).then((html) => documentFragmentIds(html));
			fragments.set(file, ids);
		}
		if (!(await ids).has(fragment))
			throw new Error(`Missing work log or evidence target ${page}#${fragment}.`);
	}
	for (const log of reader.workLogs) {
		if (logIds.has(log.id)) throw new Error(`Duplicate work log ID ${log.id}.`);
		logIds.add(log.id);
		for (const project of [
			...log.projects,
			...(log.scope.kind === 'project' ? [log.scope.project] : []),
		])
			if (!view.projects[project]) throw new Error(`${log.id}: unknown project ${project}.`);
		for (const milestone of [
			...log.milestones,
			...(log.scope.kind === 'milestone' ? [log.scope.milestone] : []),
		])
			if (!milestoneIds.has(milestone))
				throw new Error(`${log.id}: unknown milestone ${milestone}.`);
		if (new Set(log.entries.map((entry) => entry.id)).size !== log.entries.length)
			throw new Error(`${log.id}: duplicate work log entry ID.`);
		for (const entry of log.entries) {
			targets.push({ page: log.page, fragment: entry.id });
			for (const project of entry.projects ?? [])
				if (!view.projects[project])
					throw new Error(`${log.id}/${entry.id}: unknown project ${project}.`);
			for (const milestone of entry.milestones ?? [])
				if (!milestoneIds.has(milestone))
					throw new Error(`${log.id}/${entry.id}: unknown milestone ${milestone}.`);
			for (const reference of entry.references) {
				const record = recordIds.get(reference.id);
				const known =
					reference.kind === 'decision'
						? isDecision(record) && Boolean(record?.destination)
						: reference.kind === 'check'
							? record?.kind === 'planned-check' && Boolean(record.destination)
							: view.deliverables[reference.id]?.kind === 'core';
				if (!known)
					throw new Error(`${log.id}/${entry.id}: unknown ${reference.kind} ${reference.id}.`);
			}
			targets.push(...entry.evidence);
		}
	}
	await Promise.all(targets.map(({ page, fragment }) => requireFragment(page, fragment)));
}

export function scopedNavigationRegistry(
	root: string,
	registry: NavigationRegistry,
	reader: AuthoredReader,
	milestones: readonly MilestoneRecord[],
	projects: InitiativeView['projects'],
	ownedPages: ReadonlyMap<string, string> = new Map(),
): NavigationRegistry {
	const result = new Map(registry);
	const rootPage = result.values().next().value;
	if (!rootPage) throw new Error('Reader directories need an initiative root.');
	const assigned = new Set<string>();
	const projectOverviews = new Set(
		Object.values(projects).flatMap((project) =>
			project.firstPage ? [resolve(root, decodeURIComponent(project.firstPage))] : [],
		),
	);
	const assign = (
		href: string,
		parent: string,
		kind: NonNullable<NavigationPage['kind']>,
		allowedOwner?: string,
		icon?: NavigationPage['icon'],
	): NavigationPage => {
		const file = readerPagePath(root, href);
		const page = result.get(file);
		const owner = ownedPages.get(file);
		if (projectOverviews.has(file) || (owner !== undefined && owner !== allowedOwner))
			throw new Error(`Reader page conflicts with project ownership: ${href}.`);
		if (!page || page.id === rootPage.id)
			throw new Error(`Reader page is not registered or is the initiative root: ${href}.`);
		if (assigned.has(file)) throw new Error(`Multiple canonical reader roles for ${href}.`);
		assigned.add(file);
		const next = { ...page, parent, kind, ...(icon && { icon }) };
		result.set(file, next);
		return next;
	};
	assign(
		reader.directories.projects,
		rootPage.id,
		'page',
		undefined,
		readerEntityVisuals.project.icon,
	);
	const milestonesDirectory = assign(
		reader.directories.milestones,
		rootPage.id,
		'page',
		undefined,
		readerEntityVisuals.milestone.icon,
	);
	const decisionsDirectory = assign(
		reader.directories.decisions,
		rootPage.id,
		'decisions',
		undefined,
		readerEntityVisuals.decision.icon,
	);
	const workLogsDirectory = assign(
		reader.directories.workLogs,
		rootPage.id,
		'work-log',
		undefined,
		readerEntityVisuals.workLog.icon,
	);
	for (const milestone of milestones)
		if (milestone.overview)
			assign(
				milestone.overview,
				milestonesDirectory.id,
				'overview',
				undefined,
				readerEntityVisuals.milestone.icon,
			);
	for (const page of reader.decisionPages)
		assign(page, decisionsDirectory.id, 'decisions', undefined, readerEntityVisuals.decision.icon);
	for (const page of reader.milestonePages)
		assign(page, milestonesDirectory.id, 'page', undefined, readerEntityVisuals.milestone.icon);
	for (const page of reader.workLogPages)
		assign(page, workLogsDirectory.id, 'work-log', undefined, readerEntityVisuals.workLog.icon);
	for (const log of reader.workLogs) {
		const project = log.scope.kind === 'project' ? projects[log.scope.project] : undefined;
		const overview = project?.firstPage
			? result.get(resolve(root, decodeURIComponent(project.firstPage)))
			: undefined;
		if (log.scope.kind === 'project' && !overview)
			throw new Error(`${log.id}: project overview is not registered.`);
		const allowedOwner = log.scope.kind === 'project' ? log.scope.project : undefined;
		const logPage = assign(
			log.page,
			overview?.id ?? workLogsDirectory.id,
			'work-log',
			allowedOwner,
			readerEntityVisuals.workLog.icon,
		);
		if (log.fullAccount) assign(log.fullAccount, logPage.id, 'page', allowedOwner);
	}
	return result;
}
