import { expect, test } from 'vitest';

import { directoryFilterSchema } from '../../core/directory-filters.ts';
import { checkHtml } from '../check.ts';
import { renderFilteredDirectory } from './directory.ts';

const data = directoryFilterSchema.parse({
	facets: [
		{
			key: 'project',
			label: 'Project',
			icon: 'folder',
			options: [{ value: 'sessions', label: 'Sessions' }],
		},
	],
	rows: [{ facets: { project: ['sessions'] } }],
	date: false,
});
const table = { columns: ['Project'], rows: [['Sessions']], rowHeading: 0, empty: 'No projects' };

test('the shared renderer supplies one checked data record for every visible row', async (): Promise<void> => {
	const markup = renderFilteredDirectory(table, data);
	const findings = await checkHtml(`<ex-document>${markup}</ex-document>`);
	expect(findings.filter((finding) => finding.rule === 'directory-filters')).toEqual([]);
	expect(() => renderFilteredDirectory({ ...table, rows: [] }, data)).toThrow(
		'Directory rows and filter records must match.',
	);
});

test('the checker rejects unregistered facet values, missing rows and duplicate directory controls', async (): Promise<void> => {
	const malformed = renderFilteredDirectory(table, data).replace(
		'"project":["sessions"]',
		'"project":["unknown"]',
	);
	expect(
		(await checkHtml(`<ex-document>${malformed}</ex-document>`)).some(
			(finding) => finding.rule === 'directory-filters' && finding.severity === 'error',
		),
	).toBe(true);
	const valid = renderFilteredDirectory(table, data);
	expect(
		(await checkHtml(`<ex-document>${valid}${valid}</ex-document>`)).some(
			(finding) =>
				finding.rule === 'directory-filters' && finding.message.includes('one directory'),
		),
	).toBe(true);
	const missing = valid.replace('<tr><th scope="row">Sessions</th></tr>', '');
	expect(
		(await checkHtml(`<ex-document>${missing}</ex-document>`)).some(
			(finding) =>
				finding.rule === 'directory-filters' && finding.message.includes('rows and filter records'),
		),
	).toBe(true);
});
