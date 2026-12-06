import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { browserScreenshotPath } from './browser-evidence.ts';
import { openFixture, requiredElement } from './fixture-page.ts';

afterEach(async (): Promise<void> => {
	document.body.replaceChildren();
	await page.viewport(1600, 1000);
});

function chipStyles(chip: Element): string[] {
	const style = chip.ownerDocument.defaultView?.getComputedStyle(chip);
	return [style?.color, style?.backgroundColor, style?.borderColor, style?.borderRadius].map(
		String,
	);
}

test.each([
	{ width: 1600, theme: 'light' },
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'light' },
	{ width: 390, theme: 'dark' },
])(
	'decision scope chips match the overview and align at $width px in $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, 900);
		const overview = await openFixture('reader-demo');
		const decision = await openFixture('reader-demo', '#D1', 'decisions.html');
		overview.document.documentElement.dataset['theme'] = theme;
		decision.document.documentElement.dataset['theme'] = theme;
		await expect
			.poll(
				() => !!decision.document.querySelector('ex-section-item[record="D1"] ex-badge .ph-kanban'),
			)
			.toBe(true);
		const metadata = requiredElement(
			decision.document,
			'ex-section-item[record="D1"] .ex-record-state-line',
		);
		expect(metadata.textContent).toContain('D1');
		expect(metadata.querySelector('.ex-glossary-marker')).toBeNull();
		const projectChip = requiredElement(metadata, 'ex-badge[icon="kanban"]');
		const milestoneChip = requiredElement(metadata, 'ex-badge[icon="flag"]');
		const overviewChip = requiredElement(
			overview.document,
			'#pending-decisions-table ex-badge[icon="kanban"]',
		);
		const projectsColumn = requiredElement(
			overview.document,
			'#pending-decisions-table thead th:nth-child(2)',
		);
		expect(projectsColumn.textContent).toContain('Projects');
		expect(overviewChip.closest('td')?.cellIndex).toBe(1);
		expect(requiredElement(projectChip, '.ph-kanban').getAttribute('aria-hidden')).toBe('true');
		expect(requiredElement(milestoneChip, '.ph-flag').getAttribute('aria-hidden')).toBe('true');
		expect(chipStyles(projectChip)).toEqual(chipStyles(overviewChip));
		expect(chipStyles(milestoneChip)).toEqual(chipStyles(overviewChip));
		const palette =
			theme === 'light'
				? {
						project: 'rgb(31, 95, 168)',
						milestone: 'rgb(154, 91, 0)',
						lead: 'rgb(107, 72, 168)',
						deliverable: 'rgb(39, 108, 66)',
						document: 'rgb(29, 102, 114)',
					}
				: {
						project: 'rgb(138, 184, 239)',
						milestone: 'rgb(240, 180, 90)',
						lead: 'rgb(195, 166, 240)',
						deliverable: 'rgb(139, 213, 166)',
						document: 'rgb(111, 192, 202)',
					};
		const view = decision.document.defaultView;
		if (!view) throw new Error('Missing fixture window.');
		expect(view.getComputedStyle(requiredElement(projectChip, '.ph')).color).toBe(palette.project);
		expect(view.getComputedStyle(requiredElement(milestoneChip, '.ph')).color).toBe(
			palette.milestone,
		);
		for (const [icon, color] of [
			['user', palette.lead],
			['scales', palette.lead],
			['package', palette.deliverable],
			['clock', palette.document],
			['target', palette.document],
			['article', palette.document],
			['code', palette.document],
			['shield-check', palette.document],
		]) {
			const badge = decision.document.createElement('ex-badge');
			badge.setAttribute('icon', icon ?? '');
			badge.textContent = icon ?? '';
			metadata.append(badge);
			expect(view.getComputedStyle(requiredElement(badge, '.ph')).color).toBe(color);
			expect(chipStyles(badge)).toEqual(chipStyles(projectChip));
			badge.remove();
		}
		expect(
			overview.document.defaultView?.getComputedStyle(requiredElement(overviewChip, '.ph')).color,
		).toBe(palette.project);
		expect(
			overview.document.defaultView?.getComputedStyle(requiredElement(projectsColumn, '.ph')).color,
		).toBe(palette.project);
		const rowStart = metadata.getBoundingClientRect().left;
		const badgeBounds = projectChip.getBoundingClientRect();
		expect(badgeBounds.left - rowStart).toBeLessThan(120);
		expect(milestoneChip.getBoundingClientRect().right).toBeLessThanOrEqual(
			metadata.getBoundingClientRect().right + 1,
		);
		overview.document.defaultView?.frameElement?.remove();
		await page.screenshot({
			path: browserScreenshotPath(`reader-metadata-chips-${width}-${theme}.png`),
		});
	},
);

test.each(['light', 'dark'])(
	'shared map uses the semantic entity palette in %s',
	async (theme): Promise<void> => {
		const { frame, document: fixture } = await openFixture('reader-demo');
		fixture.documentElement.dataset['theme'] = theme;
		await frame.getByRole('button', { name: 'Map', exact: true }).click();
		await expect
			.element(frame.getByRole('complementary', { name: 'Map', exact: true }))
			.toBeVisible();
		const palette =
			theme === 'light'
				? {
						project: 'rgb(31, 95, 168)',
						deliverable: 'rgb(39, 108, 66)',
						decision: 'rgb(107, 72, 168)',
					}
				: {
						project: 'rgb(138, 184, 239)',
						deliverable: 'rgb(139, 213, 166)',
						decision: 'rgb(195, 166, 240)',
					};
		const map = requiredElement(fixture, '.ex-navigation-map');
		for (const [icon, color] of [
			['kanban', palette.project],
			['package', palette.deliverable],
			['scales', palette.decision],
		]) {
			const glyph = requiredElement(map, `.ex-navigation-map-row .ph-${icon}`);
			expect(fixture.defaultView?.getComputedStyle(glyph).color).toBe(color);
		}
	},
);

test.each([1600, 390])(
	'the reader demo connects decisions, progress, and evidence at %i px',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { frame } = await openFixture('reader-demo');
		const projectDirectory = frame.getByRole('tab', { name: 'Projects Directory', exact: true });
		await projectDirectory.click();
		await frame.getByRole('link', { name: 'Session recovery', exact: true }).click();
		await expect
			.element(frame.getByRole('heading', { name: 'Session recovery project', exact: true }))
			.toBeVisible();
		await frame
			.getByRole('button', { name: 'Open DEL-02 · Resume the session', exact: true })
			.click();
		const panel = frame.getByRole(width === 390 ? 'dialog' : 'complementary', {
			name: 'DEL-02 · Resume the session',
			exact: true,
		});
		await panel.getByRole('link', { name: 'Open deliverable', exact: true }).click();
		await expect
			.element(frame.getByRole('heading', { name: 'Session recovery deliverables', exact: true }))
			.toBeVisible();
		await expect
			.element(frame.getByRole('rowheader', { name: 'Handle result expiry' }))
			.toBeVisible();
		await frame
			.getByRole('link', { name: 'D1 · How long should a saved result be retained?', exact: true })
			.click();
		await expect
			.element(frame.getByText('How long should a saved result be retained?', { exact: true }))
			.toBeVisible();
		await expect
			.element(
				frame.getByRole('heading', {
					name: 'Acknowledge completion after saving the result.',
					exact: true,
				}),
			)
			.toBeVisible();
		const fixtureDocument = document.querySelector<HTMLIFrameElement>('iframe')?.contentDocument;
		if (!fixtureDocument) throw new Error('Missing decision page document.');
		const ruling = requiredElement(fixtureDocument, 'ex-section-item[record="D2"]');
		expect(ruling.querySelectorAll('[id="D2"]')).toHaveLength(0);
		expect(ruling.id).toBe('D2');
		expect(
			requiredElement(ruling, '.ex-record-state-line').querySelector('.ex-glossary-marker'),
		).toBeNull();
		expect(requiredElement(ruling, 'ex-badge[icon="kanban"]').textContent).toContain(
			'Session recovery',
		);
		expect(requiredElement(ruling, 'ex-badge[icon="flag"]').textContent).toContain('M2');
		expect(requiredElement(ruling, 'ex-badge[icon="user"]').textContent).toContain(
			'Working Lead not recorded',
		);
		await frame.getByRole('link', { name: 'After the answer', exact: true }).click();
		await expect
			.element(frame.getByText('Keep the result for one day.', { exact: true }))
			.toBeVisible();
		await frame
			.getByRole('link', { name: 'Read the retention evidence in the full account.' })
			.click();
		await expect
			.element(
				frame.getByRole('heading', { name: 'Retention decision and expiry check', exact: true }),
			)
			.toBeVisible();
		await frame.getByRole('link', { name: 'Session recovery work log', exact: true }).click();
		await frame.getByRole('link', { name: 'Read the observed result', exact: true }).click();
		await expect
			.element(frame.getByRole('heading', { name: 'Restart observation', exact: true }))
			.toBeVisible();
	},
);

test.each([1600, 390])(
	'both generated delivery drawers show work, statuses and real links at %i px',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { frame, document: fixture } = await openFixture('reader-demo', '', 'project.html');
		const drawerRole = width === 390 ? 'dialog' : 'complementary';
		expect(requiredElement(fixture, '#Save').closest('[hidden]')).not.toBeNull();
		await frame.getByRole('button', { name: 'Open DEL-01 · Save the result', exact: true }).click();
		const saved = frame.getByRole(drawerRole, { name: 'DEL-01 · Save the result', exact: true });
		await expect
			.element(saved.getByRole('heading', { name: 'Implementation tasks' }))
			.toBeVisible();
		await expect.element(saved.getByRole('heading', { name: 'Verification checks' })).toBeVisible();
		await expect
			.element(
				saved.getByRole('rowheader', {
					name: 'Persist the completed result before acknowledgment',
				}),
			)
			.toBeVisible();
		await expect
			.element(saved.getByRole('rowheader', { name: 'Result survives an illustrative restart' }))
			.toBeVisible();
		await expect
			.element(saved.getByRole('link', { name: 'Open deliverable' }))
			.toHaveAttribute('href', 'deliverables.html#save-result');
		const drawerElement = requiredElement(fixture, 'dialog:modal, .ex-drawer');
		await Promise.all(drawerElement.getAnimations().map(({ finished }) => finished));
		const owningLink = requiredElement(
			drawerElement,
			'nav[aria-label="Owning project overview"] a',
		);
		const headerLink = requiredElement(fixture, 'ex-document > .ex-project-links a');
		const status = requiredElement(drawerElement, '.ex-delivery-summary ex-badge');
		expect(fixture.defaultView?.getComputedStyle(owningLink).backgroundColor).toBe(
			fixture.defaultView?.getComputedStyle(headerLink).backgroundColor,
		);
		expect(
			status.getBoundingClientRect().top - owningLink.getBoundingClientRect().bottom,
		).toBeGreaterThanOrEqual(16);
		expect(drawerElement.scrollWidth).toBeLessThanOrEqual(drawerElement.clientWidth);
		await page.screenshot({ path: browserScreenshotPath(`reader-demo-delivery-${width}.png`) });
		await saved.getByRole('link', { name: 'Read evidence', exact: true }).click();
		await expect.element(frame.getByRole('heading', { name: 'Restart observation' })).toBeVisible();

		document.body.replaceChildren();
		const resumed = await openFixture('reader-demo', '', 'project.html');
		await resumed.frame
			.getByRole('button', { name: 'Open DEL-02 · Resume the session', exact: true })
			.click();
		const drawer = resumed.frame.getByRole(drawerRole, {
			name: 'DEL-02 · Resume the session',
			exact: true,
		});
		await expect.element(drawer.getByRole('heading', { name: 'Prerequisites' })).toBeVisible();
		await expect.element(drawer.getByRole('link', { name: /D1 · How long/ })).toBeVisible();
		await expect
			.element(drawer.getByRole('rowheader', { name: 'Handle result expiry' }))
			.toBeVisible();
		await expect
			.element(drawer.getByRole('rowheader', { name: 'Expired result starts a new session' }))
			.toBeVisible();
		await expect
			.element(drawer.getByRole('link', { name: 'Open verification record' }))
			.toHaveAttribute('href', 'full-account.html#entry-retention');
	},
);

test.each([
	{ width: 1600, theme: 'dark', milestone: 'M2 · Recovery pilot' },
	{ width: 390, theme: 'dark', milestone: 'M2 · Recovery pilot' },
	{ width: 1600, theme: 'light', milestone: 'M1 · Saved result' },
	{ width: 390, theme: 'light', milestone: 'M1 · Saved result' },
])(
	'the milestone drawer follows the Central layout at $width px in $theme',
	async ({ width, theme, milestone }): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('reader-demo');
		fixture.documentElement.dataset['theme'] = theme;
		await expect
			.poll(
				(): number =>
					fixture.querySelectorAll('#milestone-chain[prepared], #project-map[prepared]').length,
			)
			.toBe(2);
		const view = fixture.defaultView;
		if (!view) throw new Error('Fixture has no browser window.');
		const cases = [
			{ diagram: 'milestone-chain', node: 'M1', tone: 'done' },
			{ diagram: 'milestone-chain', node: 'M2', tone: 'note' },
			{ diagram: 'project-map', node: 'Recovery', tone: 'note' },
			{ diagram: 'project-map', node: 'Pilot', tone: 'risk' },
		];
		for (const { diagram, node, tone } of cases) {
			const shape = requiredElement(
				fixture,
				`#${diagram} .node[data-id="${node}"] > :is(rect, polygon, path)`,
			);
			const badge = requiredElement(
				fixture,
				`.ex-project-overview-status ex-badge[tone="${tone}"]`,
			);
			expect(view.getComputedStyle(shape).stroke, node).toBe(view.getComputedStyle(badge).color);
			expect(view.getComputedStyle(shape).fill, node).toBe(
				view.getComputedStyle(badge).backgroundColor,
			);
		}
		await frame.getByRole('button', { name: `Open ${milestone}`, exact: true }).click();
		const drawer = requiredElement(
			fixture,
			width === 390 ? 'dialog:modal' : '.ex-drawer:not([hidden])',
		);
		await Promise.all(drawer.getAnimations().map(({ finished }) => finished));

		expect(drawer.querySelectorAll('ex-progress')).toHaveLength(1);
		const groups = drawer.querySelectorAll('.ex-delivery-group');
		expect(groups).toHaveLength(milestone.startsWith('M2') ? 2 : 1);
		const firstGroup = requiredElement(drawer, '.ex-delivery-group');
		const heading = requiredElement(firstGroup, 'h4');
		expect(heading.textContent?.replace(/\s+/gu, ' ').trim()).toBe(
			milestone.startsWith('M2') ? 'Session recovery (0/1)' : 'Session recovery (1/1)',
		);
		expect(requiredElement(heading, 'a').getAttribute('href')).toBe('project.html');
		const deliveryCell = requiredElement(firstGroup, 'tbody tr > th[scope="row"]');
		expect(requiredElement(deliveryCell, 'code').textContent).toBe(
			milestone.startsWith('M2') ? 'DEL-02' : 'DEL-01',
		);
		expect(fixture.defaultView?.getComputedStyle(deliveryCell).textTransform).toBe('none');
		expect(requiredElement(deliveryCell, 'a').textContent).toMatch(/^[A-Z][a-z]+ the [a-z]+$/u);
		const tableTop = requiredElement(firstGroup, 'table').getBoundingClientRect().top;
		expect(tableTop - heading.getBoundingClientRect().bottom).toBeGreaterThan(4);
		const drawerBounds = drawer.getBoundingClientRect();
		for (const group of groups) {
			const bounds = group.getBoundingClientRect();
			expect(bounds.left).toBeGreaterThanOrEqual(drawerBounds.left);
			expect(bounds.right).toBeLessThanOrEqual(drawerBounds.right);
			const groupTable = requiredElement(group, '.ex-table-scroll');
			expect(groupTable.scrollWidth).toBeLessThanOrEqual(groupTable.clientWidth);
		}
		if (milestone.startsWith('M2')) {
			const columns = [...drawer.querySelectorAll('.ex-delivery-group thead th:last-child')];
			const firstColumn = requiredElement(
				firstGroup,
				'thead th:last-child',
			).getBoundingClientRect();
			expect(columns).toHaveLength(2);
			for (const column of columns)
				expect(column.getBoundingClientRect().left).toBeCloseTo(firstColumn.left, 0);
			const blocked = requiredElement(drawer, '.ex-delivery-group:last-child tbody tr');
			expect(blocked.querySelector('td:first-child')?.textContent?.trim()).toBe('Blocked');
			const blocker = requiredElement(blocked, 'th[scope="row"] small');
			expect(blocker.textContent).toContain('Waiting for DEL-02');
			const blockerStyle = view.getComputedStyle(blocker);
			expect(blockerStyle.textTransform).toBe('none');
			expect(blockerStyle.display).toBe('block');
			expect(blockerStyle.fontWeight).toBe('400');
		}
		await page.screenshot({
			path: browserScreenshotPath(`reader-demo-milestone-${width}-${theme}.png`),
		});
	},
);

test('initiative groups milestone deliveries by project, and a project milestone is scoped to itself', async (): Promise<void> => {
	const { frame } = await openFixture('reader-demo');
	await frame.getByRole('button', { name: 'Open M2 · Recovery pilot', exact: true }).click();
	const milestone = frame.getByRole('complementary', { name: 'M2 · Recovery pilot', exact: true });
	await expect
		.element(milestone.getByRole('heading', { name: /^Session recovery/u }))
		.toBeVisible();
	await expect
		.element(milestone.getByRole('heading', { name: 'Pilot verification (0/1)', exact: true }))
		.toBeVisible();
	await milestone.getByRole('link', { name: 'Verify the recovery pilot', exact: true }).click();
	await expect
		.element(frame.getByRole('heading', { name: 'Pilot verification deliverables', exact: true }))
		.toBeVisible();
	await frame.getByRole('link', { name: 'Project overview', exact: true }).click();
	await expect
		.element(frame.getByRole('heading', { name: 'Pilot verification project', exact: true }))
		.toBeVisible();
	await frame.getByRole('button', { name: 'Open M2 · Recovery pilot', exact: true }).click();
	await expect
		.element(milestone.getByRole('heading', { name: 'Pilot verification (0/1)', exact: true }))
		.toBeVisible();
	await expect
		.element(milestone.getByRole('heading', { name: /^Session recovery/u }))
		.not.toBeInTheDocument();
	await milestone.getByRole('button', { name: 'Close', exact: true }).click();
	await frame
		.getByRole('button', { name: 'Open DEL-01 · Verify the recovery pilot', exact: true })
		.click();
	const delivery = frame.getByRole('complementary', {
		name: 'DEL-01 · Verify the recovery pilot',
		exact: true,
	});
	await expect
		.element(
			delivery.getByText('No verification checks are recorded for this delivery.', { exact: true }),
		)
		.toBeVisible();
	await expect
		.element(delivery.getByRole('link', { name: 'DEL-02 · Resume the session', exact: true }))
		.toBeVisible();
	await expect
		.element(delivery.getByRole('columnheader', { name: 'Check', exact: true }))
		.not.toBeInTheDocument();
});

test('the delivery walkthrough opens the directory and crosses into the work log', async (): Promise<void> => {
	const { frame } = await openFixture('reader-demo', '', 'project.html');
	await frame.getByRole('button', { name: 'Browse walkthroughs', exact: true }).click();
	await frame.getByRole('option', { name: /Follow a session recovery delivery/ }).click();
	const next = frame.getByRole('button', { name: 'Next step', exact: true });
	await next.click();
	await expect
		.element(frame.getByRole('tab', { name: 'Deliverables Directory' }))
		.toHaveAttribute('aria-selected', 'true');
	await next.click();
	await next.click();
	const player = frame.getByRole('region', { name: 'Walkthrough player', exact: true });
	await expect.element(player.getByText('4 / 4', { exact: true })).toBeVisible();
	await player.getByRole('button', { name: 'Close walkthrough', exact: true }).click();
	await expect
		.element(frame.getByRole('heading', { name: 'Session recovery work log', exact: true }))
		.toBeVisible();
	await expect
		.element(frame.getByRole('link', { name: 'Read the observed result', exact: true }))
		.toBeVisible();
});

test.each([
	{ filename: 'index.html', name: 'Initiative', accepted: '1/3', width: 1600 },
	{ filename: 'index.html', name: 'Initiative', accepted: '1/3', width: 390 },
	{ filename: 'project.html', name: 'Project', accepted: '1/2', width: 1600 },
	{ filename: 'project.html', name: 'Project', accepted: '1/2', width: 390 },
])(
	'$name aligns the progress and status-key columns at $width px',
	async ({ filename, accepted, width }): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('reader-demo', '', filename);
		const status = requiredElement(fixture, '.ex-project-overview-status');
		const progress = requiredElement(status, 'ex-progress');
		const firstChip = requiredElement(status, 'ex-badge');
		await expect.poll((): string => progress.textContent ?? '').toContain(accepted);
		expect(firstChip.getBoundingClientRect().left).toBeCloseTo(
			progress.getBoundingClientRect().left,
			0,
		);
		expect(firstChip.getBoundingClientRect().top).toBeGreaterThan(
			progress.getBoundingClientRect().bottom,
		);
		expect(status.scrollWidth).toBeLessThanOrEqual(status.clientWidth);
		await expect
			.element(frame.getByRole('heading', { name: 'Pending decisions', exact: true }))
			.toBeVisible();
		const decisions = requiredElement(fixture, '#pending-decisions-table');
		expect(requiredElement(decisions, 'ex-badge[tone="question"]').textContent?.trim()).toBe(
			'Open',
		);
	},
);
