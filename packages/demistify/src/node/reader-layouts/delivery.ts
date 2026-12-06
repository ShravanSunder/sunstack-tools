import { checkStateLabels, deliverableStatus } from '../../core/deliverable-status.ts';
import type { CoreDeliverableView } from '../../core/deliverables-view.ts';
import { escapeHtml } from '../../core/html-text.ts';
import { readerMetadataIcons } from '../../core/icons.ts';
import {
	overviewDetails,
	progressCount,
	readerLink,
	readerTable,
	readerColumns,
	renderProjectOverviewLinks,
	statusBadge,
	type TableLayout,
} from './markup.ts';

export interface OverviewLaterPrerequisite {
	readonly id: string;
	readonly node: string;
	readonly title: string;
	readonly href?: string;
}

export interface OverviewDelivery {
	readonly node: string;
	readonly milestone: string | readonly string[];
	readonly record: CoreDeliverableView;
	readonly summary: string;
	readonly owningProject?: { readonly href: string; readonly title: string };
	readonly laterPrerequisites?: readonly OverviewLaterPrerequisite[];
	readonly prerequisites?: readonly { readonly title: string; readonly href: string }[];
}

export function deliveryTitle(delivery: OverviewDelivery): string {
	return `${delivery.record.id.split('/').at(-1)} · ${delivery.record.title}`;
}

export function deliveryHref(delivery: Pick<OverviewDelivery, 'record'>): string {
	const { page, fragment } = delivery.record.links.plan;
	return `${page}#${fragment}`;
}

export function deliveryBadge(delivery: Pick<OverviewDelivery, 'record'>): string {
	const status = deliverableStatus[delivery.record.state];
	return statusBadge(status.label, status.tone);
}

export function taskProgress(delivery: Pick<OverviewDelivery, 'record'>): string {
	const tasks = delivery.record.implementation.issues;
	return progressCount(
		'Tasks completed',
		tasks.filter((task) => task.state === 'closed').length,
		tasks.length,
	);
}

export function deliveryStatusCell(delivery: Pick<OverviewDelivery, 'record'>): string {
	const { state, reasons } = delivery.record;
	const reason = deliverableStatus[state].tone === 'risk' ? reasons[0] : undefined;
	return `${deliveryBadge(delivery)}${reason ? `<p>${escapeHtml(reason)}</p>` : ''}`;
}

export function deliveryProgress(deliveries: readonly OverviewDelivery[]): string {
	return progressCount(
		'Deliverables accepted',
		deliveries.filter(({ record }) => record.state === 'accepted').length,
		deliveries.length,
	);
}

interface DeliveryGroup {
	readonly title: string;
	readonly href?: string;
	readonly deliveries: readonly OverviewDelivery[];
}

export function deliveryGroup({ title, href, deliveries }: DeliveryGroup): string {
	const accepted = deliveries.filter(({ record }) => record.state === 'accepted').length;
	const groupTitle = href ? readerLink(href, title) : escapeHtml(title);
	return `<section class="ex-delivery-group">
<h4><strong>${groupTitle}</strong> <span>(${accepted}/${deliveries.length})</span></h4>
${readerTable({
	columns: [readerColumns.status, readerColumns.deliverable],
	rows: deliveries.map((delivery) => {
		const { id, reasons, state, title: deliveryName } = delivery.record;
		const reason = deliverableStatus[state].tone === 'risk' ? reasons[0] : undefined;
		return [
			deliveryBadge(delivery),
			`<code>${escapeHtml(id.split('/').at(-1) ?? id)}</code> ${readerLink(deliveryHref(delivery), deliveryName)}${reason ? `<small class="ex-delivery-blocker">${escapeHtml(reason)}</small>` : ''}`,
		];
	}),
	rowHeading: 1,
	empty: 'No deliverables recorded for this group.',
})}
</section>`;
}

interface DeliveryDetails {
	readonly delivery: OverviewDelivery;
	readonly prerequisites: readonly OverviewDelivery[];
	readonly showPlanLink?: boolean;
}

export function deliveryDetails({ delivery, prerequisites }: DeliveryDetails): string {
	return overviewDetails(
		delivery.node,
		deliveryTitle(delivery),
		renderOverviewDelivery({ delivery, prerequisites }),
	);
}

export function renderOverviewDelivery({
	delivery,
	prerequisites,
	showPlanLink = true,
}: DeliveryDetails): string {
	const rows = [
		...prerequisites.map((need) => ({
			status: deliveryBadge(need),
			title: deliveryTitle(need),
			href: deliveryHref(need),
		})),
		...(delivery.laterPrerequisites ?? []).map(({ href, title }) =>
			Object.assign({ status: statusBadge('Later', 'planned'), title }, href ? { href } : {}),
		),
		...(delivery.prerequisites ?? []).map(({ href, title }) => ({
			status: statusBadge('Open choice', 'risk'),
			title,
			href,
		})),
	];
	return renderDeliveryBody({
		record: delivery.record,
		summary: delivery.summary,
		owningProject: delivery.owningProject,
		prerequisites: rows,
		showPlanLink,
	});
}

interface DeliveryBody {
	readonly record: CoreDeliverableView;
	readonly summary?: string;
	readonly owningProject?: OverviewDelivery['owningProject'];
	readonly showPlanLink?: boolean;
	readonly prerequisites: readonly {
		readonly status: string;
		readonly title: string;
		readonly href?: string;
	}[];
}

interface DeliverySection {
	readonly heading: string;
	readonly table: TableLayout;
	readonly progress?: string;
}

function detailSection({ heading, table, progress }: DeliverySection): string {
	return `<section class="ex-delivery-section">
<div class="ex-delivery-section-heading"><h4>${heading}</h4>${table.rows.length && progress ? progress : ''}</div>
${readerTable(table)}
</section>`;
}

export function renderDeliveryBody({
	record,
	summary,
	owningProject,
	prerequisites,
	showPlanLink = true,
}: DeliveryBody): string {
	const tasks = record.implementation.issues;
	const checks = record.verification.checks;
	const requirementRows = prerequisites.map(({ status, title, href }) => [
		status,
		href ? readerLink(href, title) : escapeHtml(title),
	]);
	const checkRows = checks.map((check) => {
		const checkLink = record.links.verificationChecks.find((link) => link.id === check.id);
		const label = checkLink?.label ?? check.id;
		const state = check.state;
		const status =
			state === 'passed'
				? statusBadge('Passed', 'done')
				: state === 'missing'
					? statusBadge('Pending', 'planned')
					: statusBadge(checkStateLabels[state], 'risk');
		const reference = checkLink?.destination;
		const result =
			'outcome' in check && 'evidence' in check.outcome
				? `${escapeHtml(check.outcome.observation)} ${readerLink(check.outcome.evidence, 'Read evidence')}`
				: escapeHtml('reason' in check ? check.reason : 'None recorded');
		const evidenceHref =
			'outcome' in check && 'evidence' in check.outcome ? check.outcome.evidence : undefined;
		const verificationHref = reference && `${reference.page}#${reference.fragment}`;
		const evidence =
			verificationHref && verificationHref !== evidenceHref
				? `${result} ${readerLink(verificationHref, 'Open verification record')}`
				: result;
		return [status, escapeHtml(label), evidence];
	});
	const taskRows = tasks.map((task) => [
		task.state === 'closed' ? statusBadge('Done', 'done') : statusBadge('Open', 'planned'),
		escapeHtml(task.title),
	]);
	return `<div class="ex-delivery-details">
<div class="ex-delivery-summary">
${owningProject ? renderProjectOverviewLinks([{ ...owningProject, icon: readerMetadataIcons.project }], 'Owning project overview') : ''}
${deliveryStatusCell({ record })}
${summary ? `<p>${escapeHtml(summary)}</p>` : ''}
</div>
${
	requirementRows.length
		? detailSection({
				heading: 'Prerequisites',
				table: {
					columns: [readerColumns.status, readerColumns.prerequisite],
					rows: requirementRows,
					rowHeading: 1,
					empty: 'No prerequisites.',
				},
			})
		: '<p class="ex-delivery-empty">No prerequisites.</p>'
}
${detailSection({
	heading: 'Implementation tasks',
	progress: taskProgress({ record }),
	table: {
		columns: [readerColumns.status, readerColumns.task],
		rowHeading: 1,
		empty: 'No implementation tasks are recorded for this delivery.',
		rows: taskRows,
	},
})}
${detailSection({
	heading: 'Verification checks',
	progress: progressCount(
		'Checks passed',
		checks.filter((check) => check.state === 'passed').length,
		checks.length,
	),
	table: {
		columns: [readerColumns.status, readerColumns.check, readerColumns.evidence],
		rowHeading: 1,
		empty: 'No verification checks are recorded for this delivery.',
		rows: checkRows,
	},
})}
${showPlanLink ? `<footer>${readerLink(deliveryHref({ record }), 'Open deliverable')}</footer>` : ''}
</div>`;
}
