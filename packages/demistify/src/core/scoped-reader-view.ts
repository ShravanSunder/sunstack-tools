import { z } from 'zod';

import { localDeliveryHref } from './deliverables-view.ts';

export const readerScopeId = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/u);
const qualifiedId = z.string().regex(/^[A-Za-z][A-Za-z0-9-]*\/[A-Za-z][A-Za-z0-9-]*$/u);
const htmlPage = localDeliveryHref.refine(
	(href) => href.endsWith('.html') && !/[?#]/u.test(href),
	'Expected an HTML page path.',
);
const label = z.string().trim().min(1);
export const milestoneRecordSchema = z.strictObject({
	id: readerScopeId,
	title: label,
	summary: z.string().optional(),
	after: z.union([readerScopeId, z.array(readerScopeId)]).optional(),
	prerequisites: z.array(readerScopeId).optional(),
	core: z.array(qualifiedId),
	overview: htmlPage.optional(),
});
export const milestoneRecordsSchema = z.array(milestoneRecordSchema);
export type MilestoneRecord = z.infer<typeof milestoneRecordSchema>;

export const readerDirectoriesSchema = z.strictObject({
	projects: htmlPage,
	milestones: htmlPage,
	decisions: htmlPage,
	workLogs: htmlPage,
});
export type ReaderDirectories = z.infer<typeof readerDirectoriesSchema>;

const entryReference = z.strictObject({
	kind: z.enum(['decision', 'deliverable', 'check']),
	id: qualifiedId,
});
const reservedEntryIds = new Set([
	'intro',
	'context',
	'content',
	'decide',
	'done',
	'next',
	'changes',
	'verified',
	'unverified',
]);
const workLogEntrySchema = z.strictObject({
	id: readerScopeId.refine(
		(value) => !reservedEntryIds.has(value),
		'Work log entry ID is reserved by the standard layout.',
	),
	section: z.enum(['decide', 'done', 'next', 'changes', 'verified', 'unverified']),
	responsibleLead: readerScopeId.optional(),
	projects: z.array(readerScopeId).optional(),
	milestones: z.array(readerScopeId).optional(),
	references: z.array(entryReference),
	evidence: z.array(z.strictObject({ page: htmlPage, fragment: z.string().min(1) })),
});
export const workLogRecordSchema = z.strictObject({
	id: readerScopeId,
	title: label,
	date: z.iso.date(),
	reportedAt: z.iso.datetime({ offset: true }).optional(),
	lead: readerScopeId,
	scope: z.discriminatedUnion('kind', [
		z.strictObject({ kind: z.literal('initiative') }),
		z.strictObject({ kind: z.literal('project'), project: readerScopeId }),
		z.strictObject({ kind: z.literal('milestone'), milestone: readerScopeId }),
	]),
	projects: z.array(readerScopeId),
	milestones: z.array(readerScopeId),
	page: htmlPage,
	fullAccount: htmlPage.optional(),
	entries: z.array(workLogEntrySchema),
});
export type WorkLogRecord = z.infer<typeof workLogRecordSchema>;
export const authoredReaderSchema = z.strictObject({
	directories: readerDirectoriesSchema,
	decisionPages: z.array(htmlPage).default([]),
	milestonePages: z.array(htmlPage).default([]),
	workLogPages: z.array(htmlPage).default([]),
	workLogs: z.array(workLogRecordSchema).default([]),
});
export type AuthoredReader = z.infer<typeof authoredReaderSchema>;

export function milestonePrerequisites(
	record: Pick<MilestoneRecord, 'after' | 'prerequisites'>,
): readonly string[] {
	return (
		record.prerequisites ??
		(typeof record.after === 'string' ? [record.after] : (record.after ?? []))
	);
}
