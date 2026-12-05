import { randomUUID } from 'node:crypto';
import { readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

import { parse, serializeOuter, type DefaultTreeAdapterMap } from 'parse5';

import { localDeliveryHref } from '../../core/deliverables-view.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { projectOverviewFilename } from '../../core/project-overview-view.ts';
import { checkHtml, formatFindings } from '../check.ts';
import { loadInitiativeOverview, loadProjectOverview } from './overview-input.ts';
import {
	renderInitiativeOverview,
	renderOverviewWorkLogs,
	renderProjectOverview,
	renderProjectOverviewLinks,
} from './overview.ts';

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

function readOverviewSlots(element: Element): ReadonlyMap<string, string> {
	const slots = new Map<string, string>();
	for (const child of element.childNodes) {
		if (child.nodeName === '#comment' || ('value' in child && !child.value.trim())) continue;
		if (!isElement(child)) throw new Error('Put Overview content in an intro or context slot.');
		const slot = child.attrs.find(({ name }) => name === 'slot')?.value;
		if (slot !== 'intro' && slot !== 'context')
			throw new Error(`Unknown Overview slot: ${slot ?? '(none)'}. Use intro or context.`);
		if (slots.has(slot)) throw new Error(`Duplicate Overview slot: ${slot}.`);
		child.attrs = child.attrs.filter(({ name }) => name !== 'slot');
		slots.set(slot, serializeOuter(child));
	}
	return slots;
}

export async function compileOverviewPage(html: string, directory: string): Promise<string> {
	const elements = collectElements(parse(html, { sourceCodeLocationInfo: true }));
	const roots = elements.filter(
		({ tagName }) => tagName === 'ex-initiative-overview' || tagName === 'ex-project-overview',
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
	const attributes = new Map(overview.attrs.map(({ name, value }) => [name, value]));
	for (const name of attributes.keys())
		if (name !== 'src' && (name !== 'initiative-src' || !project))
			throw new Error(`Unsupported Overview attribute: ${name}.`);

	const reference = attributes.get('src');
	if (!reference) throw new Error('An Overview needs src pointing to checked generated data.');
	const slots = readOverviewSlots(overview);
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
		body = `${renderProjectOverview({ ...input, context })}
<h2 id="design-pages">Design pages</h2>
${documents}
${renderOverviewWorkLogs(input.workLogs)}`;
	} else {
		const source = localOverviewSource(directory, reference, initiativeFiles);
		body = renderInitiativeOverview({
			...(await loadInitiativeOverview(source, directory)),
			context,
		});
	}
	return `${html.slice(0, location.startOffset)}${header}${intro}\n${body}${html.slice(location.endOffset)}`;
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
	const html = await compileOverviewPage(await readFile(sourceFile, 'utf8'), directory);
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
