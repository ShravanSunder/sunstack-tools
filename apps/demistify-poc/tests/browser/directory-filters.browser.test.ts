import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { browserScreenshotPath } from './browser-evidence.ts';
import { openFixture, requiredElement } from './fixture-page.ts';

afterEach(async (): Promise<void> => {
	document.body.replaceChildren();
	await page.viewport(1600, 1000);
});

test.each([
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'dark' },
	{ width: 1600, theme: 'light' },
	{ width: 390, theme: 'light' },
])(
	'keyboard-first directory filter uses URL state and fits $width px $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, width === 390 ? 720 : 1000);
		const { document: fixture, frame } = await openFixture(
			'ui',
			'?milestone=M2&status=open',
			'directory-filters.html',
		);
		fixture.documentElement.dataset['theme'] = theme;
		await expect.element(frame.getByText('2 of 3 records', { exact: true })).toBeVisible();
		const filter = frame.getByRole('combobox', { name: 'Filter records' });
		await filter.click();
		await expect.element(frame.getByRole('listbox', { name: 'Filter options' })).toBeVisible();
		const bar = requiredElement(fixture, '.ex-directory-filter-bar');
		const panel = requiredElement(fixture, '.ex-directory-panel');
		expect(fixture.defaultView?.getComputedStyle(requiredElement(panel, '.ph-kanban')).color).toBe(
			theme === 'light' ? 'rgb(31, 95, 168)' : 'rgb(138, 184, 239)',
		);
		const bounds = panel.getBoundingClientRect();
		expect(bounds.left).toBeCloseTo(bar.getBoundingClientRect().left, 0);
		const barBounds = bar.getBoundingClientRect();
		const controls = requiredElement(fixture, '.ex-directory-controls');
		const gap =
			bounds.top >= barBounds.bottom
				? bounds.top - barBounds.bottom
				: controls.getBoundingClientRect().top - bounds.bottom;
		expect(gap).toBeCloseTo(6, 0);
		expect(fixture.defaultView?.getComputedStyle(panel).boxShadow).not.toBe('none');
		expect(bounds.right).toBeLessThanOrEqual(fixture.documentElement.clientWidth);
		expect(bounds.bottom).toBeLessThanOrEqual(fixture.documentElement.clientHeight);
		const list = requiredElement(panel, '.ex-directory-options');
		expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
		expect(fixture.defaultView?.getComputedStyle(list).scrollbarWidth).toBe('thin');
		await page.screenshot({
			path: browserScreenshotPath(`directory-filter-open-${width}-${theme}.png`),
		});
		await filter.fill('Session recovery');
		expect(panel.getBoundingClientRect().width).toBeCloseTo(bounds.width, 0);
		await userEvent.keyboard('{Enter}');
		await expect.element(frame.getByText('1 of 3 records', { exact: true })).toBeVisible();
		expect(new URL(fixture.URL).searchParams.get('project')).toBe('recovery');
		await expect.element(frame.getByRole('listbox', { name: 'Filter options' })).toBeVisible();
		await filter.fill('Pilot verification');
		await frame.getByRole('option', { name: /Pilot verification/ }).click();
		expect(fixture.activeElement).toBe(requiredElement(fixture, '[role="combobox"]'));
		await expect.element(frame.getByText('2 of 3 records', { exact: true })).toBeVisible();
		expect(new URL(fixture.URL).searchParams.getAll('project')).toEqual(['pilot', 'recovery']);
		await userEvent.keyboard('{Escape}');
		expect(panel.hasAttribute('hidden')).toBe(true);
		await page.screenshot({
			path: browserScreenshotPath(`directory-filter-active-${width}-${theme}.png`),
		});
		await frame.getByRole('button', { name: 'Remove filter: Project: Pilot verification' }).click();
		await expect.element(frame.getByText('1 of 3 records', { exact: true })).toBeVisible();
		await filter.fill('');
		await userEvent.keyboard('{Backspace}{Backspace}');
		await expect.element(frame.getByText('2 of 3 records', { exact: true })).toBeVisible();
		const clearButton = frame.getByRole('button', { name: 'Clear all', exact: true });
		await expect.element(clearButton).toHaveAttribute('title', 'Clear all');
		const clearIcon = requiredElement(fixture, '.ex-directory-clear .ph-funnel-simple-x');
		expect(clearIcon.parentElement?.textContent).toBe('');
		expect(fixture.defaultView?.getComputedStyle(clearIcon, '::before').content).not.toBe('none');
		await clearButton.click();
		await expect.element(frame.getByText('3 of 3 records', { exact: true })).toBeVisible();
		expect(new URL(fixture.URL).search).toBe('');
	},
);

test.each([1600, 390])(
	'long selected filter uses available space at %i px',
	async (width): Promise<void> => {
		await page.viewport(width, 900);
		const { document: fixture, frame } = await openFixture(
			'ui',
			'?project=sessions',
			'directory-filters.html',
		);
		await expect
			.element(
				frame.getByRole('button', {
					name: /Remove filter: Project: Sessions with persistent records and reconnect controls/,
				}),
			)
			.toBeVisible();
		const token = requiredElement(fixture, '.ex-directory-token');
		const label = requiredElement(token, 'span');
		if (width === 1600) expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
		expect(token.getBoundingClientRect().right).toBeLessThanOrEqual(
			fixture.documentElement.clientWidth,
		);
		await expect.element(frame.getByRole('combobox', { name: 'Filter records' })).toBeVisible();
	},
);

test('desktop category preview is not committed and value toggles retain keyboard focus', async (): Promise<void> => {
	await page.viewport(1600, 900);
	const { document: fixture, frame } = await openFixture(
		'ui',
		'?status=open',
		'directory-filters.html',
	);
	const filter = frame.getByRole('combobox', { name: 'Filter records' });
	await filter.click();
	await userEvent.keyboard('{ArrowUp}');
	await expect.element(frame.getByRole('group', { name: 'Date range', exact: true })).toBeVisible();
	expect(requiredElement(fixture, '.ex-directory-current-facet').textContent).toContain(
		'Date range',
	);
	await userEvent.keyboard('{ArrowDown}{ArrowDown}');
	expect(requiredElement(fixture, '.ex-directory-current-facet').textContent).toContain(
		'Milestone',
	);
	await filter.fill('Pilot verification');
	await expect.element(frame.getByRole('option', { name: /Pilot verification/ })).toBeVisible();
	await userEvent.keyboard('{Escape}');
	await userEvent.keyboard('{Backspace}');
	await expect
		.element(frame.getByRole('button', { name: 'Remove filter: Status: Open' }))
		.toHaveFocus();
	await filter.click();
	await frame.getByRole('option', { name: /^Project/ }).click();
	await userEvent.keyboard('{ArrowDown}');
	const selectedId = requiredElement(fixture, '[role="combobox"]').getAttribute(
		'aria-activedescendant',
	);
	expect(selectedId && fixture.getElementById(selectedId)?.textContent).toContain(
		'Pilot verification',
	);
	await userEvent.keyboard('{Enter}');
	expect(new URL(fixture.URL).searchParams.get('project')).toBe('pilot');
	const active = requiredElement(fixture, '[role="combobox"]').getAttribute(
		'aria-activedescendant',
	);
	expect(active && fixture.getElementById(active)?.textContent).toContain('Pilot verification');
	await userEvent.keyboard('{Enter}');
	expect(new URL(fixture.URL).searchParams.has('project')).toBe(false);
	await userEvent.keyboard('{ArrowLeft}');
	await frame.getByRole('option', { name: /Pilot verification/ }).click();
	expect(new URL(fixture.URL).searchParams.get('project')).toBe('pilot');
	const previewActive = requiredElement(fixture, '[role="combobox"]').getAttribute(
		'aria-activedescendant',
	);
	expect(previewActive && fixture.getElementById(previewActive)?.textContent).toContain(
		'Pilot verification',
	);
	await userEvent.keyboard('{Enter}');
	expect(new URL(fixture.URL).searchParams.has('project')).toBe(false);
});

test('unknown deep link stays visible and date range filters records with known dates', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'ui',
		'?project=retired',
		'directory-filters.html',
	);
	await expect.element(frame.getByText('0 of 3 records', { exact: true })).toBeVisible();
	await expect
		.element(frame.getByRole('button', { name: 'Remove filter: Project: retired (not found)' }))
		.toBeVisible();
	await frame.getByRole('button', { name: 'Clear all' }).click();
	const filter = frame.getByRole('combobox', { name: 'Filter records' });
	await filter.click();
	await filter.fill('date');
	await userEvent.keyboard('{Enter}');
	await frame.getByRole('button', { name: 'Custom', exact: true }).click();
	await frame.getByLabelText('From', { exact: true }).fill('2026-12-03');
	await frame.getByRole('button', { name: 'Apply dates' }).click();
	await expect.element(frame.getByText('1 of 3 records', { exact: true })).toBeVisible();
	await expect.element(frame.getByRole('rowheader', { name: 'Pilot evidence' })).toBeVisible();
	expect(new URL(fixture.URL).searchParams.get('from')).toBe('2026-12-03');
});

test('clear all resets an open date form and invalid dates are visibly removable', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'ui',
		'?from=not-a-date',
		'directory-filters.html',
	);
	await expect
		.element(frame.getByRole('button', { name: 'Remove filter: From: not-a-date (invalid date)' }))
		.toBeVisible();
	const filter = frame.getByRole('combobox', { name: 'Filter records' });
	await filter.click();
	await filter.fill('date');
	await userEvent.keyboard('{Enter}');
	expect(requiredElement(fixture, '[role="combobox"]').getAttribute('aria-expanded')).toBe('false');
	await frame.getByRole('button', { name: 'Custom', exact: true }).click();
	await frame.getByLabelText('From', { exact: true }).fill('2026-12-02');
	await frame.getByRole('button', { name: 'Clear all' }).click();
	await expect.element(frame.getByText('3 of 3 records', { exact: true })).toBeVisible();
	expect(fixture.querySelector('.ex-directory-date-panel')).toBeNull();
	await filter.click();
	await filter.fill('date');
	await userEvent.keyboard('{Enter}');
	await frame.getByRole('button', { name: 'Custom', exact: true }).click();
	await expect.element(frame.getByLabelText('From', { exact: true })).toHaveValue('');
});

test.each([
	{ width: 1600, theme: 'light' },
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'light' },
	{ width: 390, theme: 'dark' },
])(
	'filter categories and values use the available room at $width px in $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, 800);
		const { document: fixture, frame } = await openFixture('ui', '', 'directory-filters.html');
		fixture.documentElement.dataset['theme'] = theme;
		const filter = frame.getByRole('combobox', { name: 'Filter records' });
		await filter.click();
		const searchStyle = fixture.defaultView?.getComputedStyle(
			requiredElement(fixture, '.ex-directory-filter-bar'),
		);
		expect(searchStyle?.backgroundColor).toBe(
			theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(40, 40, 40)',
		);
		expect(searchStyle?.outlineWidth).toBe('2px');
		await page.screenshot({
			path: browserScreenshotPath(`directory-filter-palette-${width}-${theme}.png`),
		});
		const sidebar = fixture.querySelector('.ex-directory-categories');
		const values = fixture.querySelector('.ex-directory-values');
		if (width === 1600) {
			if (!sidebar || !values) throw new Error('Expected both filter panes.');
			const panel = requiredElement(fixture, '.ex-directory-panel');
			const panelBounds = panel.getBoundingClientRect();
			const valueBounds = values.getBoundingClientRect();
			expect(sidebar.getBoundingClientRect().right).toBeCloseTo(valueBounds.left, 0);
			expect(panelBounds.right - valueBounds.right).toBeCloseTo(panel.clientLeft, 0);
			expect(panelBounds.bottom - valueBounds.bottom).toBeCloseTo(panel.clientTop, 0);
			expect(values.scrollHeight).toBeGreaterThan(values.clientHeight);
			expect(values.scrollWidth).toBe(values.clientWidth);
			const panelStyle = fixture.defaultView?.getComputedStyle(panel);
			expect(panelStyle?.backgroundColor).toBe(
				theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(32, 32, 32)',
			);
			await expect.element(frame.getByRole('option', { name: /Session recovery/ })).toBeVisible();
			await userEvent.keyboard('{ArrowDown}');
			await expect.element(frame.getByRole('option', { name: /Recovery pilot/ })).toBeVisible();
			await userEvent.keyboard('{ArrowRight}{ArrowDown}{Enter}');
			expect(new URL(fixture.URL).searchParams.get('milestone')).toBe('M2');
			await userEvent.keyboard('{ArrowLeft}');
			const activeId = requiredElement(fixture, '[role="combobox"]').getAttribute(
				'aria-activedescendant',
			);
			expect(activeId && fixture.getElementById(activeId)?.textContent).toContain('Milestone');
			await expect.element(frame.getByRole('group', { name: 'Filter categories' })).toBeVisible();
		} else {
			expect(sidebar).toBeNull();
			expect(values).toBeNull();
			await frame.getByRole('option', { name: /Milestone/ }).click();
			await expect.element(frame.getByRole('option', { name: /Recovery pilot/ })).toBeVisible();
			await userEvent.keyboard('{Backspace}');
			await expect.element(frame.getByRole('option', { name: /Project/ })).toBeVisible();
		}
		await frame.getByRole('option', { name: 'Date range' }).click();
		const presets = frame.getByRole('group', { name: 'Relative dates' });
		await expect.element(presets.getByRole('button', { name: 'Last hour' })).toBeVisible();
		expect(
			requiredElement(fixture, '.ex-directory-panel').classList.contains('ex-directory-date-split'),
		).toBe(width === 1600);
		await page.screenshot({
			path: browserScreenshotPath(`directory-filter-date-${width}-${theme}.png`),
		});
		await userEvent.keyboard('{Escape}');
		await expect.element(frame.getByRole('listbox', { name: 'Filter options' })).toBeVisible();
		expect(fixture.activeElement).toBe(requiredElement(fixture, '[role="combobox"]'));
	},
);

test('relative presets use a shareable token, and custom dates replace it', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'ui',
		'?range=last-week&from=2026-12-01',
		'directory-filters.html',
	);
	await expect
		.element(frame.getByRole('button', { name: 'Remove filter: Date: Last week' }))
		.toBeVisible();
	const openDates = async (): Promise<void> => {
		const filter = frame.getByRole('combobox', { name: 'Filter records' });
		await filter.click();
		await filter.fill('date');
		await userEvent.keyboard('{Enter}');
	};
	await openDates();
	for (const name of [
		'Last hour',
		'Last day',
		'Last 2 days',
		'Last 3 days',
		'Last week',
		'Last 2 weeks',
		'Last month',
		'Custom',
	])
		expect(fixture.querySelector('.ex-directory-date-presets')?.textContent).toContain(name);
	const week = frame.getByRole('button', { name: 'Last week', exact: true });
	await expect.element(week).toHaveAttribute('aria-pressed', 'true');
	await frame.getByRole('button', { name: 'Last 2 weeks', exact: true }).click();
	expect(new URL(fixture.URL).search).toBe('?range=last-2-weeks');
	await openDates();
	await frame.getByRole('button', { name: 'Custom', exact: true }).click();
	await frame.getByLabelText('From', { exact: true }).fill('2026-12-02');
	await frame.getByLabelText('To', { exact: true }).fill('2026-12-02');
	await frame.getByRole('button', { name: 'Apply dates' }).click();
	expect(new URL(fixture.URL).search).toBe('?from=2026-12-02&to=2026-12-02');
	await expect.element(frame.getByText('1 of 3 records', { exact: true })).toBeVisible();
});

test.each([
	{ width: 1600, theme: 'light' },
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'light' },
	{ width: 390, theme: 'dark' },
])(
	'an applied filter separates the chip, selection and keyboard highlight at $width px in $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, 800);
		const { document: fixture, frame } = await openFixture(
			'ui',
			'?project=recovery',
			'directory-filters.html',
		);
		fixture.documentElement.dataset['theme'] = theme;
		const view = fixture.defaultView;
		if (!view) throw new Error('Fixture has no browser window.');
		const light = theme === 'light';
		const ink = light ? 'rgb(24, 32, 43)' : 'rgb(241, 239, 237)';
		const teal = light ? 'rgb(29, 102, 114)' : 'rgb(111, 192, 202)';
		const chip = requiredElement(fixture, '.ex-directory-token');
		const chipStyle = view.getComputedStyle(chip);
		expect(chipStyle.backgroundColor).toBe(light ? 'rgb(255, 255, 255)' : 'rgb(32, 32, 32)');
		expect(chipStyle.borderTopColor).toBe(light ? 'rgb(125, 134, 147)' : 'rgb(130, 130, 130)');
		expect(chipStyle.color).toBe(ink);

		const filter = frame.getByRole('combobox', { name: 'Filter records' });
		await filter.click();
		await filter.fill('Session recovery');
		const option = frame.getByRole('option', { name: /Session recovery/u });
		await expect.element(option).toHaveAttribute('aria-selected', 'true');
		const selected = requiredElement(fixture, '.ex-directory-option[aria-selected="true"]');
		const selectedStyle = view.getComputedStyle(selected);
		expect(selectedStyle.backgroundColor).toBe(light ? 'rgb(236, 239, 243)' : 'rgb(54, 54, 54)');
		expect(selectedStyle.color).toBe(ink);
		expect(view.getComputedStyle(requiredElement(selected, ':scope > span')).fontWeight).toBe(
			'600',
		);
		expect(view.getComputedStyle(requiredElement(selected, '.ph-check-circle')).color).toBe(teal);
		await userEvent.keyboard('{ArrowDown}');
		expect(
			requiredElement(fixture, '[role="combobox"]').getAttribute('aria-activedescendant'),
		).toBe(selected.id);
		expect(selectedStyle.outlineStyle).toBe('solid');
		expect(selectedStyle.outlineColor).toBe(teal);
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		await page.screenshot({
			path: browserScreenshotPath(`directory-filter-selection-${width}-${theme}.png`),
		});

		await userEvent.keyboard('{Enter}');
		expect(new URL(fixture.URL).searchParams.has('project')).toBe(false);
		await expect.element(frame.getByText('3 of 3 records', { exact: true })).toBeVisible();
	},
);
