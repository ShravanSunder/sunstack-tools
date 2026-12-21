import { extname, join } from 'node:path';

import { isDecision } from '../../core/decision-record.ts';
import { designRecordsFilename, type DesignRecordView } from '../../core/design-record-view.ts';
import type { resolveDesignLink } from './design-location.ts';
import { normalizeExcerpt, passageText, type PageMarkup } from './design-page-markup.ts';
import { putPageRecords, recordOutputFile } from './record-output.ts';
import { prepareRecordPage, projectRecords, type RecordProjection } from './record-projection.ts';
import type { DesignRecord } from './schema.ts';

function isHtml(file: string): boolean {
	return /^\.html?$/i.test(extname(file));
}

export interface RecordSourceCheckContext {
	readonly records: readonly DesignRecord[];
	readonly sourceFile: string;
	readonly resolveLink: (href: string, from: string) => ReturnType<typeof resolveDesignLink>;
	readonly checkDestination: (
		file: string,
		fragment: string,
		requireAuthoredId?: boolean,
	) => Promise<void>;
	readonly readSiteFile: (file: string) => Promise<string>;
}

export async function checkRecordSources({
	records,
	sourceFile,
	resolveLink,
	checkDestination,
	readSiteFile,
}: RecordSourceCheckContext): Promise<void> {
	await Promise.all(
		records.flatMap((record) => {
			const sources =
				isDecision(record) || record.kind === 'assumption' ? (record.sources ?? []) : [];
			const resolution =
				record.kind === 'assumption' && record.status !== 'open' ? record.resolution : undefined;
			const basis =
				isDecision(record) && 'source' in record.authority ? record.authority.source : undefined;
			const references = [
				...sources,
				...(resolution ? [resolution] : []),
				...(basis ? [basis] : []),
			].map(async (source) => {
				const target = resolveLink(source.href, sourceFile);
				if (!target) throw new Error(`Source reference must be local: ${source.href}`);
				// With `shown`, the record owns the owner's words; `href` only says where.
				const pageVerbatim = source.verbatim === true && source.shown === undefined;
				await checkDestination(target.file, target.fragment, pageVerbatim);
				if (!pageVerbatim) return;
				if (!isHtml(target.file))
					throw new Error(`${record.id}: verbatim excerpts require an HTML source: ${source.href}`);
				const text = passageText(await readSiteFile(target.file), target.fragment || undefined);
				if (!text.includes(normalizeExcerpt(source.excerpt)))
					throw new Error(`${record.id}: verbatim excerpt does not appear in ${source.href}.`);
			});
			if (
				isDecision(record) &&
				record.authority.state === 'agent-decided' &&
				record.authority.ownerReview
			) {
				const { href } = record.authority.ownerReview;
				const target = resolveLink(href, sourceFile);
				if (!target) throw new Error(`Owner review evidence must be local: ${href}`);
				references.push(checkDestination(target.file, target.fragment));
			}
			return references;
		}),
	);
}

export interface ProjectPagesContext {
	readonly records: readonly DesignRecord[];
	readonly pages: ReadonlyMap<string, string | undefined>;
	readonly outputDirectories: readonly string[];
	readonly siteDirectory: string;
	readonly readPage: (file: string) => Promise<PageMarkup>;
	readonly readSiteFile: (file: string) => Promise<string>;
}

export async function projectDesignPages({
	records,
	pages,
	outputDirectories,
	siteDirectory,
	readPage,
	readSiteFile,
}: ProjectPagesContext): Promise<{
	readonly projection: RecordProjection;
	readonly preparedPages: ReadonlyMap<string, string>;
	readonly recordOutputs: ReadonlyMap<string, DesignRecordView>;
}> {
	const authored = await Promise.all(
		[...pages].map(async ([file, namespace]) => ({
			file,
			namespace,
			markup: await readPage(file),
			html: await readSiteFile(file),
		})),
	);
	const projection = projectRecords(records, authored);
	const preparedPages = new Map<string, string>();
	const recordOutputs = new Map<string, DesignRecordView>(
		outputDirectories.map((directory) => [
			join(directory, designRecordsFilename),
			{ version: 1, pages: {} },
		]),
	);
	for (const page of authored) {
		const prepared = prepareRecordPage({ ...page, projection });
		preparedPages.set(page.file, prepared.html);
		if (
			prepared.records.placements.length === 0 &&
			prepared.records.trees.length === 0 &&
			!prepared.records.statuses?.length &&
			!prepared.records.sectionItems?.length
		)
			continue;
		const output = recordOutputFile(page.markup, page.file, siteDirectory, recordOutputs);
		const view = recordOutputs.get(output);
		if (!view) throw new Error(`No registered record output at ${output}`);
		putPageRecords(view, output, page.file, prepared.records);
	}
	return { projection, preparedPages, recordOutputs };
}
