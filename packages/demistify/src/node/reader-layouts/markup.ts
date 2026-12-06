import { localDeliveryHref } from '../../core/deliverables-view.ts';
import type { ReaderMetadataChip } from '../../core/design-record-view.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { readerEntityVisuals, readerMetadataIcons } from '../../core/icons.ts';
import type { subjectIcons } from '../../core/subject-icons.ts';
import type { ToneName } from '../../core/tone-names.ts';

interface ReaderPage {
	readonly title: string;
	readonly content: string;
	readonly library: string;
	readonly navigation: string;
	readonly records?: string;
}

export function renderReaderPage(page: ReaderPage): string {
	const { title, content, library, navigation, records } = page;
	return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  ${records ? `<meta name="demistify-records" content="${escapeHtml(records)}">` : ''}
  <link rel="stylesheet" href="${escapeHtml(library)}theme.css">
  <script type="module" src="${escapeHtml(library)}runtime.js"></script>
</head>
<body>
  <ex-nav for="content" src="${escapeHtml(navigation)}"></ex-nav>
  <ex-document id="content">
    <h1>${escapeHtml(title)}</h1>
    ${content}
  </ex-document>
</body>
</html>
`;
}

export function readerLink(href: string, label: string): string {
	return `<a href="${escapeHtml(localDeliveryHref.parse(href))}">${escapeHtml(label)}</a>`;
}

export function readerDecisionLink(href: string | undefined, title: string): string {
	return href
		? readerLink(href, title)
		: `${escapeHtml(title)}<small class="ex-delivery-blocker">No canonical decision page registered.</small>`;
}

export function statusBadge(label: string, tone: ToneName): string {
	return `<ex-badge tone="${tone}">${escapeHtml(label)}</ex-badge>`;
}

export function readerMetadataChips(
	chips: readonly (ReaderMetadataChip & { readonly href?: string })[],
	empty: string,
): string {
	return chips.length
		? `<div class="ex-badge-row">${chips
				.map(({ icon, label, href }) => {
					const badge = `<ex-badge${icon ? ` icon="${icon}"` : ''}>${escapeHtml(label)}</ex-badge>`;
					return href
						? `<a class="ex-metadata-chip-link" href="${escapeHtml(href)}">${badge}</a>`
						: badge;
				})
				.join('')}</div>`
		: escapeHtml(empty);
}

export function progressCount(label: string, count: number, total: number): string {
	if (total === 0) return '<span>None recorded</span>';
	return `<ex-progress compact label="${escapeHtml(label)}" value="${count}" max="${total}"></ex-progress>`;
}

type ReaderColumn = { readonly label: string; readonly icon: (typeof subjectIcons)[number] };

export const readerColumns = {
	status: { label: 'Status', icon: 'chart-line' },
	decision: { label: 'Decision', icon: readerEntityVisuals.decision.icon },
	authority: { label: 'Authority', icon: readerEntityVisuals.lead.icon },
	lead: { label: 'Lead', icon: readerMetadataIcons.lead },
	project: { label: 'Project', icon: readerMetadataIcons.project },
	projects: { label: 'Projects', icon: readerMetadataIcons.project },
	contributingProjects: { label: 'Contributing projects', icon: readerMetadataIcons.project },
	milestone: { label: 'Milestone', icon: readerMetadataIcons.milestone },
	milestones: { label: 'Milestones', icon: readerMetadataIcons.milestone },
	date: { label: 'Date', icon: 'clock' },
	workLog: { label: 'Work log', icon: readerEntityVisuals.workLog.icon },
	accepted: { label: 'Accepted', icon: 'shield-check' },
	acceptedDeliverables: { label: 'Deliverables accepted', icon: 'shield-check' },
	deliverable: { label: 'Deliverable', icon: readerEntityVisuals.deliverable.icon },
	prerequisite: { label: 'Prerequisite', icon: 'path' },
	task: { label: 'Task', icon: 'terminal' },
	completedTasks: { label: 'Tasks completed', icon: 'shield-check' },
	check: { label: 'Check', icon: 'test-tube' },
	claim: { label: 'Claim', icon: 'test-tube' },
	evidence: { label: 'Result and evidence', icon: 'file' },
} as const satisfies Record<string, ReaderColumn>;

function renderReaderColumn(column: string | ReaderColumn): string {
	if (typeof column === 'string') return `<th scope="col">${escapeHtml(column)}</th>`;
	return `<th scope="col"><span class="ex-reader-column"><i class="ph ph-${column.icon}" aria-hidden="true"></i><span>${escapeHtml(column.label)}</span></span></th>`;
}

export interface TableLayout {
	readonly columns: readonly (string | ReaderColumn)[];
	readonly rows: readonly (readonly string[])[];
	readonly rowHeading: number;
	readonly empty: string;
	readonly id?: string;
}

export function readerTable(layout: TableLayout): string {
	if (!layout.rows.length) return `<p>${escapeHtml(layout.empty)}</p>`;
	return `<div class="ex-table-scroll ex-reader-table"${layout.id ? ` id="${escapeHtml(layout.id)}"` : ''}><table>
<thead><tr>${layout.columns.map(renderReaderColumn).join('')}</tr></thead>
<tbody>${layout.rows.map((row) => `<tr>${row.map((cell, index) => (index === layout.rowHeading ? `<th scope="row">${cell}</th>` : `<td>${cell}</td>`)).join('')}</tr>`).join('\n')}</tbody>
</table></div>`;
}

export function overviewDetails(id: string, label: string, body: string): string {
	return `<ex-overview-details id="${escapeHtml(id)}" label="${escapeHtml(label)}">${body}</ex-overview-details>`;
}

interface ReaderSection {
	readonly id: string;
	readonly label: string;
	readonly icon: string;
	readonly tone: ToneName;
}

export function readerSection(layout: ReaderSection, items: string): string {
	return `<ex-section id="${escapeHtml(layout.id)}" title="${escapeHtml(layout.label)}" icon="${escapeHtml(layout.icon)}" tone="${layout.tone}"></ex-section>
${items}`;
}

export function readerSectionItem(section: string, title: string, content: string): string {
	return `<ex-section-item section="${escapeHtml(section)}"><h4>${escapeHtml(title)}</h4>${content}</ex-section-item>`;
}

export function renderProjectOverviewLinks(
	links: readonly {
		readonly href: string;
		readonly title: string;
		readonly icon?: (typeof subjectIcons)[number];
	}[],
	label = 'Related project pages',
): string {
	if (!links.length) return '';
	return `<nav class="ex-project-links" aria-label="${escapeHtml(label)}">
${links
	.map(
		({ href, title, icon }) =>
			`<a href="${escapeHtml(localDeliveryHref.parse(href))}">${icon ? `<i class="ph ph-${icon}" aria-hidden="true"></i>` : ''}<span>${escapeHtml(title)}</span></a>`,
	)
	.join('\n')}
</nav>`;
}
