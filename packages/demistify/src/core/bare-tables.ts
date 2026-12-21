const excludedTableAncestors =
	'.ex-table-scroll, .tbl, ex-choice, ex-deliverables, ex-gallery, ex-compare[slider], .ex-record-choice-context, template, [data-inspector-copy], [data-inspector-content]';

/** Identify scroll wrappers inserted at runtime so review anchors and revision hashes stay unchanged. */
export function isGeneratedTableScroll(element: Element): boolean {
	return element.matches('div.ex-table-scroll[data-generated-table-scroll]');
}

/** Wrap bare authored tables in a local scroll container so wide columns never overflow narrow viewports. */
export function wrapBareTables(root: Element): void {
	for (const table of Array.from(root.querySelectorAll('table'))) {
		if (
			table.matches('.ex-record-choice-context-part') ||
			table.closest(excludedTableAncestors) ||
			table.parentElement?.closest('table')
		) {
			continue;
		}
		const wrapper = table.ownerDocument.createElement('div');
		wrapper.className = 'ex-table-scroll';
		wrapper.dataset['generatedTableScroll'] = '';
		const width = table.getAttribute('data-width');
		if (width) wrapper.setAttribute('data-width', width);
		const layout = table.getAttribute('data-layout');
		if (layout) wrapper.setAttribute('data-layout', layout);
		table.before(wrapper);
		wrapper.append(table);
	}
}
