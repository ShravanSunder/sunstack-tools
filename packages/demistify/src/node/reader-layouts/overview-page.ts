import { randomUUID } from 'node:crypto';
import { readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

import { parse, serializeOuter, type DefaultTreeAdapterMap } from 'parse5';

import { localDeliveryHref } from '../../core/deliverables-view.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { parseInitiativeView } from '../../core/initiative-view.ts';
import { projectOverviewFilename } from '../../core/project-overview-view.ts';
import { checkHtml, formatFindings } from '../check.ts';
import { loadInitiativeOverview, loadProjectOverview } from './overview-input.ts';
import {
	renderInitiativeOverview,
	renderMilestoneOverview,
	renderOverviewWorkLogs,
	renderProjectOverview,
	renderProjectsDirectory,
	renderProjectOverviewLinks,
} from './overview.ts';
import { renderTypedWorkLog } from './records.ts';
import {
	decisionDirectoryRecords,
	decisionScopeChips,
	directoryLinks,
	renderDecisionsDirectory,
	renderMilestonesDirectory,
	renderWorkLogDirectory,
	scopedHref,
	workLogMilestones,
	workLogMetadataChips,
} from './scoped-directories.ts';

type Element = DefaultTreeAdapterMap['element'];
type ChildNode = DefaultTreeAdapterMap['childNode'];

function isElement(node: ChildNode): node is Element {
	return 'tagName' in node;
}

function collectElements(root: DefaultTreeAdapterMap['parentNode']): Element[] {
	const elements: Element[] = [];
	for (const child of root.childNodes) {
		if (isElement(child)) {
			elements.push(child);
			elements.push(...collectElements(child));
		}
	}
	return elements;
}

function localOverviewSource(
	directory: string,
	value: string,
	filenames: readonly string[],
): string {
	const href = localDeliveryHref.parse(value);
	if (/[?#]/u.test(href)) throw new Error('Overview data source must name a local file.');
	const file = resolve(directory, decodeURIComponent(href));
	if (!filenames.includes(basename(file))) {
		throw new Error(`Expected generated Overview data named ${filenames.join(' or ')}.`);
	}
	return file;
}

function readOverviewSlots(element: Element, workLogPage = false): ReadonlyMap<string, string> {
	const slots = new Map<string, string>();
	for (const child of element.childNodes) {
		if (child.nodeName === '#comment' || ('value' in child && !child.value.trim())) continue;
		if (!isElement(child)) throw new Error('Put Overview content in an intro or context slot.');
		const slot = child.attrs.find(({ name }) => name === 'slot')?.value;
		if (!slot || (!workLogPage && slot !== 'intro' && slot !== 'context'))
			throw new Error(`Unknown Overview slot: ${slot ?? '(none)'}. Use intro or context.`);
		if (slots.has(slot)) throw new Error(`Duplicate Overview slot: ${slot}.`);
		const entrySlot = workLogPage && slot !== 'intro' && slot !== 'context';
		if (entrySlot && child.attrs.find(({ name }) => name === 'id')?.value !== slot)
			throw new Error(`Work log entry slot ${slot} needs the same stable id.`);
		child.attrs = child.attrs.filter(
			({ name }) => name !== 'slot' && !(entrySlot && name === 'id'),
		);
		slots.set(slot, serializeOuter(child));
	}
	return slots;
}

export async function compileOverviewPage(
	html: string,
	directory: string,
	outputFile?: string,
): Promise<string> {
	const elements = collectElements(parse(html, { sourceCodeLocationInfo: true }));
	const roots = elements.filter(({ tagName }) =>
		[
			'ex-initiative-overview',
			'ex-project-overview',
			'ex-milestone-overview',
			'ex-projects-directory',
			'ex-milestones-directory',
			'ex-decisions-directory',
			'ex-work-log-directory',
			'ex-work-log-page',
		].includes(tagName),
	);
	const [overview] = roots;
	if (
		roots.length !== 1 ||
		!overview ||
		!overview.parentNode ||
		!('tagName' in overview.parentNode) ||
		overview.parentNode.tagName !== 'ex-document'
	) {
		throw new Error('An Overview page needs one Overview component directly inside ex-document.');
	}
	const location = overview.sourceCodeLocation;
	if (!location?.endTag) throw new Error('Close the Overview element in the authoring file.');
	const project = overview.tagName === 'ex-project-overview';
	const milestonePage = overview.tagName === 'ex-milestone-overview';
	const workLogPage = overview.tagName === 'ex-work-log-page';
	const attributes = new Map(overview.attrs.map(({ name, value }) => [name, value]));
	for (const name of attributes.keys())
		if (
			name !== 'src' &&
			!(name === 'initiative-src' && project) &&
			!(name === 'milestone' && milestonePage) &&
			!(name === 'log' && workLogPage)
		)
			throw new Error(`Unsupported Overview attribute: ${name}.`);

	const reference = attributes.get('src');
	if (!reference) throw new Error('An Overview needs src pointing to checked generated data.');
	const slots = readOverviewSlots(overview, workLogPage);
	const context = slots.get('context') ?? '';
	const intro = slots.get('intro') ?? '';
	const heading = overview.parentNode.childNodes.find(
		(node) => isElement(node) && node.tagName === 'h1',
	);
	if (
		heading &&
		heading.sourceCodeLocation &&
		heading.sourceCodeLocation.startOffset > location.startOffset
	)
		throw new Error('Place the Overview after the page heading.');
	const title = elements
		.find(({ tagName }) => tagName === 'title')
		?.childNodes.map((node) => ('value' in node ? node.value : ''))
		.join('')
		.trim();
	if (!title) throw new Error('Give the Overview page a document title.');
	const header = heading ? '' : `<h1>${escapeHtml(title)}</h1>`;
	const initiativeFiles = ['initiative.generated.json', 'project.generated.json'];

	let body: string;
	let pageIdentity: string | undefined;
	if (project) {
		const initiativeReference = attributes.get('initiative-src');
		const initiative =
			initiativeReference === undefined
				? undefined
				: localOverviewSource(directory, initiativeReference, initiativeFiles);
		const input = await loadProjectOverview(
			localOverviewSource(directory, reference, [projectOverviewFilename]),
			initiative,
			directory,
			title,
		);
		const documents = input.documents.length
			? renderProjectOverviewLinks(input.documents, 'Design documents')
			: '<p>No design pages are registered for this project.</p>';
		const view = initiative ? parseInitiativeView(await readFile(initiative, 'utf8')) : undefined;
		const projectId =
			initiative && view
				? Object.entries(view.projects).find(
						([, record]) =>
							dirname(resolve(dirname(initiative), decodeURIComponent(record.path))) ===
							dirname(localOverviewSource(directory, reference, [projectOverviewFilename])),
					)?.[0]
				: undefined;
		const links =
			initiative && view
				? directoryLinks(
						view.directories,
						(page) => scopedHref(page, initiative, directory),
						projectId ? { key: 'project', value: projectId } : undefined,
						view.overviewPage,
					)
				: '';
		const projectQuery = projectId
			? `?${new URLSearchParams({ project: projectId }).toString()}`
			: '';
		const decisionsHref =
			initiative && view?.directories
				? scopedHref(view.directories.decisions, initiative, directory) + projectQuery
				: undefined;
		const workLogsHref =
			initiative && view?.directories
				? scopedHref(view.directories.workLogs, initiative, directory) + projectQuery
				: undefined;
		body = `${links}${renderProjectOverview({ ...input, context, ...(decisionsHref && { decisionsHref }) })}
<h2 id="design-pages">Design pages</h2>
${documents}
${renderOverviewWorkLogs(input.workLogs, workLogsHref)}`;
	} else {
		const source = localOverviewSource(directory, reference, initiativeFiles);
		const view = parseInitiativeView(await readFile(source, 'utf8'));
		const href = (page: string): string => scopedHref(page, source, directory);
		const selectedMilestone = attributes.get('milestone');
		const selectedLog = attributes.get('log');
		const expected = milestonePage
			? view.milestones?.find((item) => item.id === selectedMilestone)?.overview
			: workLogPage
				? view.workLogs?.find((item) => item.id === selectedLog)?.page
				: overview.tagName === 'ex-projects-directory'
					? view.directories?.projects
					: overview.tagName === 'ex-milestones-directory'
						? view.directories?.milestones
						: overview.tagName === 'ex-decisions-directory'
							? view.directories?.decisions
							: overview.tagName === 'ex-work-log-directory'
								? view.directories?.workLogs
								: undefined;
		if (
			expected &&
			outputFile &&
			resolve(dirname(source), decodeURIComponent(expected)) !== resolve(outputFile)
		)
			throw new Error(`The checked page destination is ${expected}; compile this page there.`);
		if (overview.tagName !== 'ex-initiative-overview')
			pageIdentity =
				overview.tagName +
				(milestonePage
					? `:${selectedMilestone ?? ''}`
					: workLogPage
						? `:${selectedLog ?? ''}`
						: '');
		if (milestonePage) {
			const id = attributes.get('milestone');
			const input = await loadInitiativeOverview(source, directory);
			const milestone = input.milestones.find((item) => item.id === id);
			if (!milestone) throw new Error(`Unknown milestone: ${id ?? '(none)'}.`);
			const decisions = decisionDirectoryRecords(view)
				.filter((record) => record.milestones.includes(milestone.id))
				.flatMap((record) =>
					record.status === 'Open' || record.status === 'Needs review'
						? [
								{
									title: record.title,
									...(record.href && { href: href(record.href) }),
									status: record.status,
									scopeChips: decisionScopeChips(view, record),
								},
							]
						: [],
				);
			const workLogs = (view.workLogs ?? [])
				.filter((log) => workLogMilestones(log).includes(milestone.id))
				.map((log) => ({
					title: log.title,
					date: log.date,
					href: href(log.page),
					scopeChips: workLogMetadataChips(view, log),
				}));
			body =
				directoryLinks(
					view.directories,
					href,
					{ key: 'milestone', value: milestone.id },
					view.overviewPage,
				) +
				renderMilestoneOverview({
					...(view.directories && {
						decisionsHref:
							href(view.directories.decisions) + `?milestone=${encodeURIComponent(milestone.id)}`,
						workLogsHref:
							href(view.directories.workLogs) + `?milestone=${encodeURIComponent(milestone.id)}`,
					}),
					milestone,
					projects: input.projects,
					decisions,
					workLogs,
					context,
				});
		} else if (workLogPage) {
			const log = view.workLogs?.find((item) => item.id === attributes.get('log'));
			if (!log) throw new Error(`Unknown work log: ${attributes.get('log') ?? '(none)'}.`);
			const filter =
				log.scope.kind === 'project'
					? { key: 'project' as const, value: log.scope.project }
					: log.scope.kind === 'milestone'
						? { key: 'milestone' as const, value: log.scope.milestone }
						: undefined;
			body =
				directoryLinks(view.directories, href, filter, view.overviewPage) +
				renderTypedWorkLog({ view, log, slots, href }) +
				context;
		} else if (overview.tagName === 'ex-projects-directory') {
			const { projects, milestones } = await loadInitiativeOverview(source, directory);
			body =
				directoryLinks(view.directories, href, undefined, view.overviewPage) +
				renderProjectsDirectory(projects, milestones) +
				context;
		} else if (overview.tagName === 'ex-milestones-directory')
			body =
				directoryLinks(view.directories, href, undefined, view.overviewPage) +
				renderMilestonesDirectory(view, href) +
				context;
		else if (overview.tagName === 'ex-decisions-directory')
			body =
				directoryLinks(view.directories, href, undefined, view.overviewPage) +
				renderDecisionsDirectory(view, href) +
				context;
		else if (overview.tagName === 'ex-work-log-directory')
			body =
				directoryLinks(view.directories, href, undefined, view.overviewPage) +
				renderWorkLogDirectory(view, href) +
				context;
		else
			body =
				directoryLinks(view.directories, href) +
				renderInitiativeOverview({
					...(await loadInitiativeOverview(source, directory)),
					context,
					...(view.directories && {
						decisionsHref: href(view.directories.decisions),
						workLogsHref: href(view.directories.workLogs),
					}),
				});
	}
	const compiled = `${html.slice(0, location.startOffset)}${header}${intro}\n${body}${html.slice(location.endOffset)}`;
	return pageIdentity
		? compiled.replace(
				/<\/head>/iu,
				`<meta name="demistify-reader-page" content="${escapeHtml(pageIdentity)}"></head>`,
			)
		: compiled;
}

function comparablePath(path: string): string {
	return path.normalize('NFC').toLowerCase();
}

export async function writeOverviewPage(source: string, output: string): Promise<void> {
	const sourceFile = resolve(source);
	const outputFile = resolve(output);
	const directory = dirname(sourceFile);
	if (dirname(outputFile) !== directory)
		throw new Error(
			'Write the compiled Overview beside its authoring file so relative links stay valid.',
		);
	const sourcePath = await realpath(sourceFile);
	const outputPath = await realpath(outputFile).catch((error: unknown) => {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return outputFile;
		throw error;
	});
	// Also guard aliases when the output filename was spelled with a different case.
	const siblingOutput = resolve(dirname(sourcePath), basename(outputFile));
	if (
		comparablePath(sourcePath) === comparablePath(outputPath) ||
		comparablePath(sourcePath) === comparablePath(siblingOutput) ||
		comparablePath(sourceFile) === comparablePath(outputFile)
	)
		throw new Error('Use a separate output file for the compiled Overview.');
	const html = await compileOverviewPage(await readFile(sourceFile, 'utf8'), directory, outputFile);
	const checked = await checkHtml(html, {
		readSource: async (path): Promise<string | undefined> => {
			const file = resolve(directory, path);
			return file === outputFile ? html : readFile(file, 'utf8').catch((): undefined => undefined);
		},
	});
	if (checked.some(({ severity }) => severity === 'error'))
		throw new Error(formatFindings(basename(sourceFile), checked));
	const staged = `${outputFile}.${randomUUID()}.tmp`;
	await writeFile(staged, html, { flag: 'wx' });
	try {
		await rename(staged, outputFile);
	} catch (error) {
		await unlink(staged);
		throw error;
	}
}
