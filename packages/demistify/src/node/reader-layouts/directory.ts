import { directoryFilterSchema, type DirectoryFilterData } from '../../core/directory-filters.ts';
import { readerTable, type TableLayout } from './markup.ts';

/** The table and its filter facets are built from the same ordered records. */
export function renderFilteredDirectory(table: TableLayout, filters: DirectoryFilterData): string {
	const data = directoryFilterSchema.parse(filters);
	if (table.rows.length !== data.rows.length)
		throw new Error('Directory rows and filter records must match.');
	const json = JSON.stringify(data).replaceAll('<', '\\u003c');
	return `<ex-directory-filters><script type="application/json">${json}</script>${readerTable(table)}</ex-directory-filters>`;
}
