import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { browserScreenshotPath } from './browser-evidence.ts';
import { fixtureLocator, openFixture, requiredElement } from './fixture-page.ts';

afterEach(async (): Promise<void> => {
	document.body.replaceChildren();
	await page.viewport(1600, 1000);
});

function currentFixture(): Document {
	const iframe = document.querySelector('iframe');
	if (!(iframe instanceof HTMLIFrameElement) || !iframe.contentDocument)
		throw new Error('The real fixture document is unavailable.');
	return iframe.contentDocument;
}

test.each([
	{ width: 1600, theme: 'light' },
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'light' },
	{ width: 390, theme: 'dark' },
	{ width: 320, theme: 'light' },
	{ width: 320, theme: 'dark' },
])(
	'reader toolbar order and Option hints stay on one line at $width in $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
		fixture.documentElement.dataset['theme'] = theme;
		const controls = requiredElement(fixture, '.ex-reader-controls');
		const toolbar = requiredElement(fixture, '.ex-document-toolbar');
		const pages = requiredElement(fixture, '.ex-pages-trigger');
		const search = requiredElement(fixture, '.ex-search-trigger');
		await fixtureLocator(frame, requiredElement(fixture, 'h1')).click();
		await userEvent.keyboard('{Alt>}');
		try {
			for (const selector of ['.ex-pages-trigger', '.ex-presentations-trigger']) {
				const button = requiredElement(fixture, selector);
				const hint = requiredElement(button, 'kbd');
				const bounds = button.getBoundingClientRect();
				if (width >= 900) {
					const hintBounds = hint.getBoundingClientRect();
					const icon = requiredElement(button, '.ph').getBoundingClientRect();
					expect(hintBounds.left).toBeGreaterThanOrEqual(icon.right);
					expect(hintBounds.right).toBeLessThanOrEqual(bounds.right);
					expect(hintBounds.top).toBeGreaterThanOrEqual(bounds.top);
					expect(hintBounds.bottom).toBeLessThanOrEqual(bounds.bottom);
				} else expect(fixture.defaultView?.getComputedStyle(hint).display).toBe('none');
				expect(bounds.bottom).toBeLessThanOrEqual(toolbar.getBoundingClientRect().bottom);
			}
			expect(
				Array.from(controls.querySelectorAll(':scope > button')).map(
					(button): string => button.getAttribute('aria-label') ?? '',
				),
			).toEqual([
				'Browse pages: Where delivery state lives',
				'Search documents',
				'Switch light or dark theme',
				'Comments (0)',
				'Browse walkthroughs',
				'Map',
			]);
			expect(pages.scrollWidth).toBeLessThanOrEqual(pages.clientWidth);
			expect(fixture.defaultView?.getComputedStyle(pages).borderRadius).toBe(
				fixture.defaultView?.getComputedStyle(search).borderRadius,
			);
			expect(controls.getBoundingClientRect().right).toBeLessThanOrEqual(width);
			await page.screenshot({ path: browserScreenshotPath(`reader-option-${width}-${theme}.png`) });
		} finally {
			await userEvent.keyboard('{/Alt}');
		}
		const walkthrough = requiredElement(
			fixture,
			'.ex-presentations-trigger',
		).getBoundingClientRect();
		expect(walkthrough.width).toBe(walkthrough.height);
	},
);

test.each([
	{ width: 1600, theme: 'light' },
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'light' },
	{ width: 390, theme: 'dark' },
])(
	'shared Trees show page and collection destinations at $width in $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
		fixture.documentElement.dataset['theme'] = theme;
		const pageTree = requiredElement(fixture, '#page-tree');
		const collectionTree = requiredElement(fixture, '#collection-tree');
		const localTitle = 'Stored custody survives the nap';
		const title = frame.getByRole('link', { name: localTitle, exact: true });
		await expect
			.poll((): Element | null => pageTree.querySelector('a[href="#stored-custody"]'))
			.not.toBeNull();
		expect(pageTree.querySelector('a[href$="#hibernate"]')).not.toBeNull();
		expect(pageTree.querySelector('a[href$="#seq-retry"]')).toBeNull();
		expect(collectionTree.querySelector('a[href$="how-work-runs.html#seq-retry"]')).not.toBeNull();
		expect(pageTree.querySelectorAll('.ex-tree-disclosure')).toHaveLength(0);
		const description = requiredElement(fixture, '#page-tree .ex-tree-description');
		expect(description.closest('a')).toBeNull();
		const row = requiredElement(fixture, '#page-tree .ex-tree-node:has(button)');
		const style = fixture.defaultView?.getComputedStyle(row);
		expect([style?.paddingBlockStart, style?.paddingInlineStart]).toEqual(['12px', '12px']);
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		await page.screenshot({ path: browserScreenshotPath(`shared-trees-${width}-${theme}.png`) });
		const board = requiredElement(fixture, '#custody-board');
		const mapView = frame.getByRole('button', { name: 'Map view', exact: true });
		await mapView.click();
		await expect.poll((): string | null => board.getAttribute('data-mode')).toBe('map');
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		const treeBody = requiredElement(pageTree, '.ex-tree-body');
		expect(fixture.defaultView?.getComputedStyle(treeBody).overflowX).toBe('visible');
		if (width > 1000)
			await expect
				.poll(
					(): boolean =>
						requiredElement(pageTree, 'a[href="#stored-custody"]').getBoundingClientRect().right <=
						board.getBoundingClientRect().right,
				)
				.toBe(true);
		await page.screenshot({
			path: browserScreenshotPath(`shared-trees-board-${width}-${theme}.png`),
		});
		await frame.getByRole('button', { name: 'Read view', exact: true }).click();
		const details = frame.getByRole('button', { name: `Open details for ${localTitle}` });
		await details.click();
		const fullscreen = frame.getByRole('dialog', { name: 'Custody evidence', exact: true });
		await expect
			.element(fullscreen.getByText('Acknowledgment follows the durable write.'))
			.toBeVisible();
		const button = requiredElement(pageTree, '.ex-tree-details-button');
		const buttonBounds = button.getBoundingClientRect();
		expect(button.textContent?.trim()).toBe('');
		expect(button.querySelector('.ph-article')).not.toBeNull();
		expect(buttonBounds.width).toBe(28);
		expect(buttonBounds.height).toBe(28);
		const rowBounds = row.getBoundingClientRect();
		expect(rowBounds.right - buttonBounds.right).toBeCloseTo(13, 0);
		expect(buttonBounds.top - rowBounds.top).toBeCloseTo(13, 0);
		await userEvent.keyboard('{Escape}');
		await expect.element(details).toHaveFocus();
		await title.first().click();
		await expect.poll((): string => fixture.location.hash).toBe('#stored-custody');
	},
);

test.each([1600, 390])(
	'deep Tree opens Details fullscreen and keeps its Map geometry at %i',
	async (width): Promise<void> => {
		await page.viewport(width, 900);
		const { document: fixture, frame } = await openFixture('shared-navigation', '', 'deep.html');
		const tree = requiredElement(fixture, 'ex-tree');
		const topics = fixtureLocator(frame, tree);
		const first = topics.getByRole('button', {
			name: 'Open details for A retry reads the committed result after an interrupted response',
			exact: true,
		});
		await expect.element(first).toBeInTheDocument();
		const trigger = requiredElement(tree, '.ex-tree-details-button');
		trigger.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		const map = requiredElement(tree, '.ex-tree-body');
		const mapWidth = map.clientWidth;
		const mapScroll = map.scrollLeft;
		await first.click();
		const dialog = frame.getByRole('dialog', { name: 'Retry evidence', exact: true });
		await expect
			.element(
				dialog.getByText(
					'The original result stays available when the response is interrupted after the store commits.',
				),
			)
			.toBeVisible();
		expect(map.clientWidth).toBe(mapWidth);
		expect(map.scrollLeft).toBeCloseTo(mapScroll, 0);
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		await userEvent.keyboard('{Escape}');
		await expect.element(first).toHaveFocus();
		expect(map.scrollLeft).toBeCloseTo(mapScroll, 0);
		const second = topics.getByRole('button', {
			name: 'Open details for Which work must be rechecked?',
			exact: true,
		});
		await second.click();
		const next = frame.getByRole('dialog', { name: 'Scope evidence', exact: true });
		await expect
			.element(
				next.getByText(
					'The changed rule invalidates the earlier scope revision and holds acceptance.',
				),
			)
			.toBeVisible();
		await next.getByRole('button', { name: 'Close', exact: true }).click();
		await expect.element(second).toHaveFocus();
	},
);

test('keyboard search cancellation restores the reading location while pointer search restores its button', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
	const heading = fixture.querySelector<HTMLElement>('h1');
	if (!heading) throw new Error('Reading heading is absent.');
	heading.tabIndex = -1;
	await fixtureLocator(frame, heading).click();
	await userEvent.keyboard('{Control>}k{/Control}');
	await expect
		.element(frame.getByRole('dialog', { name: 'Search documents', exact: true }))
		.toBeVisible();
	await userEvent.keyboard('{Escape}');
	await expect.poll((): Element | null => fixture.activeElement).toBe(heading);
	await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
	await userEvent.keyboard('{Escape}');
	await expect
		.poll((): Element | null => fixture.activeElement)
		.toBe(requiredElement(fixture, '.ex-search-trigger'));
});

test('JSON Walkthroughs stay available on the page containing their first stop', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'shared-navigation',
		'',
		'how-work-runs.html',
	);
	await frame.getByRole('button', { name: 'Browse walkthroughs', exact: true }).click();
	await expect
		.element(frame.getByRole('option', { name: /How can central sleep without losing delivery/ }))
		.toBeVisible();
	expect(fixture.querySelector('.ex-command-dialog > header .ph-compass')).not.toBeNull();
	const walkthroughs = frame.getByRole('dialog', {
		name: 'Search documents',
		exact: true,
		includeHidden: true,
	});
	await userEvent.keyboard('{Escape}');
	await expect.element(walkthroughs).not.toBeVisible();
	await userEvent.keyboard('w');
	await expect.element(walkthroughs).toBeVisible();
	await userEvent.keyboard('w');
	await expect.element(walkthroughs).not.toBeVisible();
	await userEvent.keyboard('wsleep');
	await expect.element(walkthroughs.getByRole('combobox')).toHaveValue('sleep');
});

test('Map group search preserves the current Walkthrough address and live page', async (): Promise<void> => {
	const { frame } = await openFixture('shared-navigation', '', 'how-work-runs.html');
	await frame.getByRole('button', { name: 'Browse walkthroughs', exact: true }).click();
	await frame
		.getByRole('option', { name: /How can central sleep without losing delivery/ })
		.click();
	await expect
		.element(frame.getByRole('region', { name: 'Walkthrough player', exact: true }))
		.toBeVisible();
	await frame.getByRole('button', { name: 'Next step', exact: true }).click();
	await expect
		.poll(
			(): string | null | undefined =>
				currentFixture().querySelector('.ex-route-count')?.textContent,
		)
		.toBe('2 / 5');
	await frame.getByRole('button', { name: 'Next step', exact: true }).click();
	await expect
		.poll(
			(): string | null | undefined =>
				currentFixture().querySelector('.ex-route-count')?.textContent,
		)
		.toBe('3 / 5');
	const fixture = currentFixture();
	await frame.getByRole('button', { name: 'Next step', exact: true }).click();
	await expect
		.poll(
			(): string | null | undefined =>
				currentFixture().querySelector('.ex-route-count')?.textContent,
		)
		.toBe('4 / 5');
	expect(currentFixture()).toBe(fixture);
	const before = fixture.location.search;
	expect(new URLSearchParams(before).get('ex-route')).toBe('sleep-and-deliver');
	await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
	const dialog = frame.getByRole('dialog', { name: 'Search documents', exact: true });
	await dialog.getByRole('combobox').fill('sleep and wake');
	await dialog
		.getByRole('option', {
			name: 'Map › Sleep and wake Find when central can sleep and what wakes it.',
			exact: true,
		})
		.click();
	await expect
		.element(frame.getByRole('complementary', { name: 'Map', exact: true }))
		.toBeVisible();
	expect(currentFixture()).toBe(fixture);
	expect(currentFixture().location.search).toBe(before);
	await expect
		.element(frame.getByRole('region', { name: 'Walkthrough player', exact: true }))
		.toBeVisible();
});

test('Cmd-K keeps the live directory URL for the current page and its Map records', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'shared-navigation',
		'',
		'generated-directory/index.html',
	);
	await expect.element(frame.getByRole('button', { name: 'Map', exact: true })).toBeVisible();
	const liveAddress = new URL('./?proof=kept', fixture.location.href).href;
	fixture.defaultView?.history.replaceState(null, '', liveAddress);
	await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
	const dialog = frame.getByRole('dialog', { name: 'Search documents', exact: true });
	const entry = dialog.getByRole('option', {
		name: 'Initiative › Project › Directory page',
		exact: true,
	});
	await expect.element(entry).toHaveAttribute('href', liveAddress);
	await expect.element(entry).toHaveAttribute('aria-current', 'page');
	await entry.click();
	await expect
		.poll(() => fixture.querySelector<HTMLDialogElement>('.ex-command-dialog')?.open)
		.toBe(false);
	expect(currentFixture()).toBe(fixture);
	expect(fixture.location.href).toBe(liveAddress);

	await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
	await dialog.getByRole('combobox').fill('directory record');
	const record = dialog.getByRole('option', { name: /Directory record/ });
	await expect.element(record).toHaveAttribute('href', `${liveAddress}#stored-custody`);
	await record.click();
	await expect.poll(() => currentFixture().location.href).toBe(`${liveAddress}#stored-custody`);
	expect(currentFixture()).toBe(fixture);
});

test('Cmd-K shows a heading path without searching its collection title', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'shared-navigation',
		'',
		'generated-fragment.html',
	);
	await expect.element(frame.getByRole('button', { name: 'Map', exact: true })).toBeVisible();
	await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
	const dialog = frame.getByRole('dialog', { name: 'Search documents', exact: true });
	const query = dialog.getByRole('combobox');
	await query.fill('initiative');
	expect(
		[...fixture.querySelectorAll('.ex-command-group-title')].map((label) => label.textContent),
	).not.toContain('Headings');
	await query.fill('project stored custody survives the nap');
	const match = dialog
		.getByRole('group', { name: 'Headings' })
		.getByRole('option', { name: /Stored custody survives the nap/ });
	await expect
		.element(match)
		.toHaveAccessibleName('Initiative › Project › Specification › Stored custody survives the nap');
});

test('Cmd-K shows the owning project for a generated Guide match', async (): Promise<void> => {
	const { frame } = await openFixture('shared-navigation', '', 'generated.html');
	await expect.element(frame.getByRole('button', { name: 'Map', exact: true })).toBeVisible();
	await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
	const dialog = frame.getByRole('dialog', { name: 'Search documents', exact: true });
	await dialog.getByRole('combobox').fill('recovery checklist');
	const entry = dialog.getByRole('option', { name: /Retain the recovery checklist/ });
	await expect.element(entry).toHaveAccessibleName('Project › Retain the recovery checklist');
});

test('current and peer page search results keep their authored subject icons', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
	await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
	expect(
		requiredElement(fixture, '[role="option"][aria-label="How work runs"]').querySelector(
			'.ph-path',
		),
	).not.toBeNull();
	expect(
		requiredElement(
			fixture,
			'[role="option"][aria-label="Where delivery state lives"]',
		).querySelector('.ph-database'),
	).not.toBeNull();
});

test('native Pages icon aliases use the same normalization in collection search', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
	requiredElement(fixture, 'ex-nav').remove();
	const navigation = fixture.createElement('ex-nav');
	navigation.setAttribute('for', 'content');
	navigation.innerHTML =
		'<nav slot="pages"><a href="how-work-runs.html" icon="path">How work runs</a><a href="state.html" icon="server">Where delivery state lives</a></nav>';
	fixture.body.prepend(navigation);
	await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
	expect(
		requiredElement(
			fixture,
			'[role="option"][aria-label="Where delivery state lives"]',
		).querySelector('.ph-hard-drives'),
	).not.toBeNull();
});

test('reconnecting shared navigation keeps one Map, one launcher and one route player', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
	const navigation = requiredElement(fixture, 'ex-nav');
	for (let cycle = 0; cycle < 2; cycle += 1) {
		navigation.remove();
		fixture.body.prepend(navigation);
		expect(fixture.querySelectorAll('ex-map')).toHaveLength(1);
		expect(fixture.querySelectorAll('.ex-map-trigger')).toHaveLength(1);
		expect(fixture.querySelectorAll('.ex-route-player')).toHaveLength(1);
	}
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	await frame
		.getByRole('searchbox', { name: 'Search groups and requirements' })
		.fill('durable facts');
	await expect
		.element(
			frame
				.getByRole('complementary', { name: 'Map', exact: true })
				.getByRole('link', { name: 'Stored custody survives the nap', exact: true }),
		)
		.toBeVisible();
});

test('reader commands share the top toolbar with Compass immediately before Map', async (): Promise<void> => {
	const { document: fixture } = await openFixture('shared-navigation', '', 'state.html');
	const toolbar = requiredElement(fixture, '.ex-document-toolbar');
	const controls = requiredElement(fixture, '.ex-reader-controls');
	expect(toolbar.contains(controls)).toBe(true);
	const walkthrough = requiredElement(controls, '[aria-label="Browse walkthroughs"]');
	expect(walkthrough.querySelector('.ph-compass')).not.toBeNull();
	expect(walkthrough.nextElementSibling?.getAttribute('aria-label')).toBe('Map');
	const map = requiredElement(controls, '[aria-label="Map"]');
	expect(fixture.defaultView?.getComputedStyle(walkthrough).borderRadius).toBe(
		fixture.defaultView?.getComputedStyle(map).borderRadius,
	);
	expect(walkthrough.getBoundingClientRect().width).toBe(
		walkthrough.getBoundingClientRect().height,
	);
	expect(controls.getBoundingClientRect().bottom).toBeLessThanOrEqual(
		toolbar.getBoundingClientRect().bottom,
	);
});

test('Cmd-K groups actual destinations, puts titles first, and reveals a filtered Map group', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	await frame.getByRole('searchbox', { name: 'Search groups and requirements' }).fill('backlog');
	await userEvent.keyboard('{Control>}k{/Control}');
	const dialog = frame.getByRole('dialog', { name: 'Search documents', exact: true });
	await expect.element(dialog).toBeVisible();
	expect(
		Array.from(fixture.querySelectorAll('.ex-command-group-title')).map(
			(label): string => label.textContent ?? '',
		),
	).toEqual(['Pages and headings', 'Walkthroughs', 'Map']);
	const heading = requiredElement(
		fixture,
		'.ex-command-results [role="option"]:has(.ex-command-context)',
	);
	expect(heading.querySelector('div')?.firstElementChild?.tagName).toBe('STRONG');
	await dialog.getByRole('combobox').fill('sleep and wake');
	await dialog
		.getByRole('option', {
			name: 'Map › Sleep and wake Find when central can sleep and what wakes it.',
			exact: true,
		})
		.click();
	await expect
		.poll(
			(): boolean | undefined =>
				fixture.querySelector<HTMLDialogElement>('.ex-command-dialog')?.open,
		)
		.toBe(false);
	const map = frame.getByRole('complementary', { name: 'Map', exact: true });
	await expect
		.element(map.getByRole('link', { name: 'Stored custody survives the nap', exact: true }))
		.toBeVisible();
	expect(fixture.querySelector<HTMLInputElement>('.ex-navigation-map-search input')?.value).toBe(
		'',
	);
	expect(fixture.activeElement?.getAttribute('aria-label')).toBe('Sleep and wake');
	await userEvent.keyboard('{ArrowRight}{ArrowLeft}');
	expect(fixture.activeElement?.getAttribute('aria-label')).toBe('Sleep and wake');
});

test('Map searches descriptions and Enter opens the matching content', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	await frame
		.getByRole('searchbox', { name: 'Search groups and requirements' })
		.fill('durable facts');
	const link = frame
		.getByRole('complementary', { name: 'Map', exact: true })
		.getByRole('link', { name: 'Stored custody survives the nap', exact: true });
	await expect.element(link).toBeVisible();
	expect(requiredElement(fixture, '.ex-navigation-map-description').textContent).not.toBe('');
	await userEvent.keyboard('{Enter}');
	await expect.poll((): string => currentFixture().location.hash).toBe('#stored-custody');
});

test('Map finds hidden record text and displays only the authored row content', async (): Promise<void> => {
	const { frame } = await openFixture('shared-navigation', '', 'state.html');
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	await frame
		.getByRole('searchbox', { name: 'Search groups and requirements' })
		.fill('proof of retained ownership');
	const link = frame
		.getByRole('complementary', { name: 'Map', exact: true })
		.getByRole('link', { name: 'Stored custody survives the nap', exact: true });
	await expect.element(link).toBeVisible();
	await expect.element(link).not.toMatchTextContent(/Proof of retained ownership/);
});

test('typing navigation shortcut letters in Map search keeps editing ownership', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	await userEvent.keyboard('wpc');
	expect(fixture.querySelector<HTMLInputElement>('.ex-navigation-map-search input')?.value).toBe(
		'wpc',
	);
	expect(fixture.querySelector<HTMLDialogElement>('.ex-command-dialog')?.open).toBe(false);
	expect(fixture.querySelector('.ex-pages-panel')?.matches(':popover-open')).toBe(false);
	expect(fixture.querySelector('.ex-map-trigger')?.getAttribute('aria-expanded')).toBe('true');
	await frame.getByRole('searchbox', { name: 'Search groups and requirements' }).fill('');
	await userEvent.keyboard('{ArrowDown}wpcm');
	expect(fixture.querySelector<HTMLDialogElement>('.ex-command-dialog')?.open).toBe(false);
	expect(fixture.querySelector('.ex-map-trigger')?.getAttribute('aria-expanded')).toBe('true');
	await userEvent.keyboard('{Escape}');
	await fixtureLocator(frame, requiredElement(fixture, '.ex-comments-trigger')).click();
	await userEvent.keyboard('wpcm');
	expect(fixture.querySelector<HTMLDialogElement>('.ex-command-dialog')?.open).toBe(false);
	expect(fixture.querySelector('.ex-pages-panel')?.matches(':popover-open')).toBe(false);
	expect(fixture.querySelector('.ex-drawer[aria-label="Comments"]')?.getClientRects().length).toBe(
		1,
	);
});

test('Option page digits preserve content editing and work from Map search', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'shared-navigation',
		'',
		'how-work-runs.html',
	);
	const editor = fixture.createElement('textarea');
	editor.setAttribute('aria-label', 'Draft');
	requiredElement(fixture, 'ex-document').prepend(editor);
	await fixtureLocator(frame, editor).click();
	await userEvent.keyboard('{Alt>}2{/Alt}');
	expect(fixture.location.pathname).toContain('how-work-runs.html');
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	await userEvent.keyboard('{Alt>}2{/Alt}');
	await expect
		.element(frame.getByRole('heading', { name: 'Where delivery state lives', exact: true }))
		.toBeVisible();
});

test('Map focuses search, supports arrows and Enter, and Escape restores its trigger', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	expect(fixture.activeElement).toBe(fixture.querySelector('.ex-navigation-map-search input'));
	await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
	await expect.poll((): string => currentFixture().location.hash).toBe('#hibernate');
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	await expect
		.element(frame.getByRole('complementary', { name: 'Map', exact: true }))
		.toBeVisible();
	expect(currentFixture().activeElement).toBe(
		currentFixture().querySelector('.ex-navigation-map-search input'),
	);
	await userEvent.keyboard('{Escape}');
	await expect
		.poll(
			(): number | undefined =>
				currentFixture().querySelector('.ex-drawer[data-presentation="map"]')?.getClientRects()
					.length,
		)
		.toBe(0);
	expect(currentFixture().activeElement?.getAttribute('aria-label')).toBe('Map');
});

test('a JSON Walkthrough starts from a peer page and continues across pages through the same source', async (): Promise<void> => {
	const { frame } = await openFixture('shared-navigation', '', 'state.html');
	await frame.getByRole('button', { name: 'Browse walkthroughs', exact: true }).click();
	await frame
		.getByRole('option', { name: /How can central sleep without losing delivery/ })
		.click();
	await expect
		.element(frame.getByRole('region', { name: 'Walkthrough player', exact: true }))
		.toBeVisible();
	await expect
		.poll(
			(): string | undefined =>
				currentFixture().querySelector('.ex-route-count')?.textContent ?? undefined,
		)
		.toBe('1 / 5');
	await expect
		.poll((): string | undefined => currentFixture().querySelector('.ex-route-focus')?.id)
		.toBe('seq-mail');
	await frame.getByRole('button', { name: 'Next step', exact: true }).click();
	await expect
		.element(frame.getByRole('heading', { name: 'Where delivery state lives', exact: true }))
		.toBeVisible();
	await expect
		.poll(
			(): string | undefined =>
				currentFixture().querySelector('.ex-route-count')?.textContent ?? undefined,
		)
		.toBe('2 / 5');
	await expect
		.poll((): string | undefined => currentFixture().querySelector('.ex-route-focus')?.id)
		.toBe('stored-custody');
	await frame.getByRole('button', { name: 'Next step', exact: true }).click();
	await expect
		.poll(
			(): string | undefined =>
				currentFixture().querySelector('.ex-route-count')?.textContent ?? undefined,
		)
		.toBe('3 / 5');
	await expect
		.poll((): string | undefined => currentFixture().querySelector('.ex-route-focus')?.id)
		.toBe('seq-hibernate');
	await frame.getByRole('button', { name: 'Close walkthrough', exact: true }).click();
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	await frame
		.getByRole('complementary', { name: 'Map', exact: true })
		.getByRole('link', { name: 'Stored custody survives the nap', exact: true })
		.click();
	await expect
		.element(frame.getByRole('heading', { name: 'Where delivery state lives', exact: true }))
		.toBeVisible();
	await expect.poll((): string => currentFixture().location.hash).toBe('#stored-custody');
	await expect
		.element(frame.getByRole('button', { name: 'Browse walkthroughs', exact: true }))
		.toBeVisible();
});

test.each([
	{ width: 1600, theme: 'light' },
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'light' },
	{ width: 390, theme: 'dark' },
])(
	'shared Map retains its full search field, icons and expanded rows at $width in $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
		fixture.documentElement.dataset['theme'] = theme;
		const toolbar = requiredElement(fixture, '.ex-document-toolbar');
		const controls = requiredElement(fixture, '.ex-reader-controls');
		expect(controls.getBoundingClientRect().right).toBeLessThanOrEqual(width);
		expect(controls.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			toolbar.getBoundingClientRect().bottom,
		);
		expect(fixture.querySelector('.ex-document-breadcrumbs')).toBeNull();
		await frame.getByRole('button', { name: 'Map', exact: true }).click();
		const map = frame.getByRole('complementary', { name: 'Map', exact: true });
		await expect
			.element(map.getByRole('link', { name: 'Send, sleep, then handle the answer', exact: true }))
			.toBeVisible();
		const input = requiredElement(fixture, '.ex-navigation-map-search input');
		const field = requiredElement(fixture, '.ex-navigation-map-search');
		expect(input.getBoundingClientRect().width).toBeGreaterThan(
			field.getBoundingClientRect().width * 0.7,
		);
		expect(input.getBoundingClientRect().right).toBeLessThanOrEqual(
			field.getBoundingClientRect().right,
		);
		expect(fixture.defaultView?.getComputedStyle(input).borderLeftWidth).toBe('0px');
		const rows = Array.from(fixture.querySelectorAll('.ex-navigation-map-row'));
		expect(rows.length).toBe(8);
		for (const row of rows) {
			expect(row.querySelector('.ph')).not.toBeNull();
		}
		await expect
			.poll((): boolean =>
				rows.every((row): boolean => row.getBoundingClientRect().right <= width + 1),
			)
			.toBe(true);
		expect(fixture.querySelector('.ex-navigation-map button')).toBeNull();
		await expect
			.poll(
				(): string | undefined =>
					fixture.defaultView?.getComputedStyle(
						requiredElement(fixture, '.ex-drawer[data-presentation="map"]'),
					).opacity,
			)
			.toBe('1');
		await page.screenshot({ path: browserScreenshotPath(`shared-map-${width}-${theme}.png`) });
		const fixtureWindow = fixture.defaultView;
		if (!fixtureWindow) throw new Error('Fixture has no browser window.');
		const mapBackground = fixtureWindow.getComputedStyle(
			requiredElement(fixture, '.ex-drawer[data-presentation="map"]'),
		).backgroundColor;
		expect(mapBackground).toBe(theme === 'light' ? 'rgb(228, 231, 235)' : 'rgb(20, 20, 20)');
		const mapHeader = requiredElement(
			fixture,
			'.ex-drawer[data-presentation="map"] .ex-inspect-header',
		);
		const close = requiredElement(mapHeader, '[data-drawer-close]');
		expect(fixtureWindow.getComputedStyle(mapHeader).backgroundColor).toBe(mapBackground);
		expect(fixtureWindow.getComputedStyle(toolbar).backgroundColor).toBe(mapBackground);
		expect(fixtureWindow.getComputedStyle(field).backgroundColor).toBe(
			theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(40, 40, 40)',
		);
		expect(fixtureWindow.getComputedStyle(field).outlineWidth).toBe('2px');
		expect(fixtureWindow.getComputedStyle(close).backgroundColor).toBe(mapBackground);
		expect(close.getBoundingClientRect().right).toBeLessThanOrEqual(width);
		expect(fixtureWindow.getComputedStyle(close).borderRadius).toBe('999px');
		expect(close.getBoundingClientRect().width).toBeCloseTo(34);
		expect(close.getBoundingClientRect().height).toBeCloseTo(34);
		await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
		const dialog = requiredElement(fixture, '.ex-command-dialog');
		expect(fixtureWindow.getComputedStyle(dialog).backgroundColor).toBe(mapBackground);
		const searchClose = requiredElement(dialog, '.ex-panel-close');
		expect(fixtureWindow.getComputedStyle(searchClose).borderRadius).toBe('999px');
		expect(searchClose.getBoundingClientRect().width).toBeCloseTo(34);
		expect(searchClose.getBoundingClientRect().height).toBeCloseTo(34);
		const context = requiredElement(dialog, '[role="option"] .ex-command-context');
		const row = context.closest('[role="option"]');
		if (!row) throw new Error('Expected a search result with a breadcrumb.');
		const title = requiredElement(row, 'strong');
		const icon = requiredElement(row, '.ph').getBoundingClientRect();
		const firstLineCenter =
			title.getBoundingClientRect().top +
			Number.parseFloat(fixtureWindow.getComputedStyle(title).lineHeight) / 2;
		expect(icon.top + icon.height / 2).toBeCloseTo(firstLineCenter, 0);
		const inputSearch = requiredElement(dialog, 'input');
		await userEvent.keyboard('{ArrowUp}');
		const results = requiredElement(dialog, '.ex-command-results');
		const footer = requiredElement(dialog, 'footer');
		expect(results.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			footer.getBoundingClientRect().top,
		);
		expect(dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(1000);
		// Walk every result across section boundaries; the selected last row must remain above the footer.
		const count = dialog.querySelectorAll('[role="option"]').length;
		await userEvent.keyboard('{ArrowDown}'.repeat(count));
		const selected = requiredElement(dialog, '[aria-selected="true"]');
		expect(selected.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			footer.getBoundingClientRect().top,
		);
		expect(inputSearch.getAttribute('aria-activedescendant')).toBe(selected.id);
		await page.screenshot({ path: browserScreenshotPath(`shared-command-${width}-${theme}.png`) });
	},
);

test.each([
	['unavailable.html', 'HTTP 404'],
	['invalid.html', 'Unknown page id'],
])(
	'a shared source failure in %s is visible while ordinary content and outline remain usable',
	async (file, message): Promise<void> => {
		const { document: fixture, frame } = await openFixture('shared-navigation', '', file);
		await expect.element(frame.getByRole('alert')).toBeVisible();
		await expect
			.poll((): string => fixture.querySelector('[role="alert"]')?.textContent ?? '')
			.toContain(message);
		await expect
			.element(frame.getByRole('heading', { name: 'Where delivery state lives', exact: true }))
			.toBeVisible();
		expect(fixture.querySelector('[aria-label="Page navigation"]')).not.toBeNull();
		expect(fixture.querySelector('.ex-map-trigger')).toBeNull();
	},
);

test.each([
	{ file: 'generated-fragment.html', fragment: '', current: 'Project' },
	{
		file: 'generated-fragment.html',
		fragment: '#disposable-memory',
		current: 'Discardable memory',
	},
	{
		file: 'generated-directory/index.html',
		fragment: '#disposable-memory',
		current: 'See the retained result',
	},
])(
	'Map reveals the current record or marks its owning project for $current',
	async ({ file, fragment, current }): Promise<void> => {
		const { document: fixture, frame } = await openFixture('shared-navigation', fragment, file);
		await frame.getByRole('button', { name: 'Map', exact: true }).click();
		const map = frame.getByRole('complementary', { name: 'Map', exact: true });
		await expect.element(map.getByRole('link', { name: current, exact: true })).toBeVisible();
		const active = fixture.querySelectorAll('.ex-navigation-map-row[aria-current="location"]');
		expect([...active].map((row) => row.getAttribute('aria-label'))).toEqual([current]);
	},
);

test.each([
	{ width: 1600, theme: 'light' },
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'light' },
	{ width: 390, theme: 'dark' },
])(
	'hierarchical Pages shows its direct family and scopes More pages to parent siblings at $width in $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture(
			'shared-navigation',
			'',
			'generated-fragment.html',
		);
		fixture.documentElement.dataset['theme'] = theme;
		const outline = requiredElement(fixture, '.ex-heading-panel');
		if (width >= 1440) {
			await expect.poll(() => outline.getBoundingClientRect().left).toBeCloseTo(0, 0);
			expect(outline.textContent).toContain('On this page');
			expect(requiredElement(fixture, 'h1').getBoundingClientRect().left).toBeGreaterThan(
				outline.getBoundingClientRect().right,
			);
			await page.screenshot({ path: browserScreenshotPath(`outline-${width}-${theme}.png`) });
			await frame.getByRole('button', { name: 'Map', exact: true }).click();
			const map = frame.getByRole('complementary', { name: 'Map', exact: true });
			await expect.element(map).toBeVisible();
			const content = requiredElement(fixture, 'ex-document');
			await expect
				.poll(() => {
					const drawer = requiredElement(fixture, '.ex-drawer[data-presentation="map"]');
					const bounds = content.getBoundingClientRect();
					return (
						bounds.left >= outline.getBoundingClientRect().right &&
						bounds.right <= drawer.getBoundingClientRect().left
					);
				})
				.toBe(true);
			await map.getByRole('button', { name: 'Close Map', exact: true }).click();
		}
		const trigger = frame.getByRole('button', { name: 'Browse pages: Specification', exact: true });
		await expect.element(trigger).toBeVisible();
		expect(fixture.querySelector('.ex-document-breadcrumbs')).toBeNull();
		const triggerElement = requiredElement(fixture, '.ex-page-menu-trigger');
		const triggerStyle = fixture.defaultView?.getComputedStyle(triggerElement);
		expect(triggerStyle?.paddingInlineEnd).toBe('16px');
		expect(triggerElement.getBoundingClientRect().right).toBeLessThanOrEqual(width);

		await trigger.click();
		const menu = requiredElement(fixture, 'ex-page-menu:popover-open');
		const links = [...menu.querySelectorAll('a')];
		expect(
			links.map((link) => [
				link.textContent,
				link.dataset['pageRelation'],
				link.dataset['pageDepth'],
			]),
		).toEqual([
			['Project', 'parent', '0'],
			['Requirements', 'sibling', '1'],
			['Specification', 'current', '1'],
			['Examples', 'child', '2'],
			['Directory page', 'sibling', '1'],
		]);
		const selection = requiredElement(menu, 'a[aria-current="page"]');
		expect(selection.textContent).toBe('Specification');
		expect(fixture.activeElement).toBe(selection);
		const more = requiredElement(menu, 'button[data-page-relation="more"]');
		expect(more.textContent).toBe('More pages · 1');
		expect(more.previousElementSibling?.textContent).toBe('Project');
		expect(more.nextElementSibling?.textContent).toBe('Requirements');
		expect(more.querySelector('.ph-list')).not.toBeNull();
		expect(more.getBoundingClientRect().x).toBe(selection.getBoundingClientRect().x);
		expect(more.getBoundingClientRect().width).toBe(selection.getBoundingClientRect().width);
		const sibling = requiredElement(menu, 'a[data-page-relation="sibling"]');
		expect(sibling.getBoundingClientRect().x).toBe(selection.getBoundingClientRect().x);
		expect(sibling.getBoundingClientRect().width).toBe(selection.getBoundingClientRect().width);
		await expect
			.poll(() => menu.querySelector('.ex-nav-guide path')?.getAttribute('d') ?? '')
			.toMatch(/C/);
		const activeStroke = menu.querySelector<SVGPathElement>('path.ex-nav-guide-current');
		if (!activeStroke) throw new Error('Missing active guide path.');
		const svgBounds = requiredElement(menu, '.ex-nav-guide').getBoundingClientRect();
		const start = -Number.parseFloat(activeStroke.style.strokeDashoffset);
		const length = Number.parseFloat(activeStroke.style.strokeDasharray);
		expect(activeStroke.getPointAtLength(start).y + svgBounds.top).toBeCloseTo(
			selection.getBoundingClientRect().top + 1.5,
			0,
		);
		expect(activeStroke.getPointAtLength(start + length).y + svgBounds.top).toBeCloseTo(
			selection.getBoundingClientRect().bottom - 1.5,
			0,
		);
		const openingBounds = menu.getBoundingClientRect();
		expect(openingBounds.right).toBeLessThanOrEqual(width);
		expect(menu.querySelectorAll('.ex-nav-guide-current')).toHaveLength(1);
		await page.screenshot({ path: browserScreenshotPath(`pages-${width}-${theme}.png`) });
		await userEvent.keyboard('{Escape}');
		expect(menu.matches(':popover-open')).toBe(false);

		await userEvent.keyboard('p');
		expect(menu.matches(':popover-open')).toBe(true);
		expect(menu.getBoundingClientRect().x).toBe(openingBounds.x);
		expect(menu.getBoundingClientRect().y).toBe(openingBounds.y);
		await userEvent.keyboard('p');
		expect(menu.matches(':popover-open')).toBe(false);
		await userEvent.keyboard('p{ArrowUp}');
		expect(fixture.activeElement).toBe(sibling);
		await userEvent.keyboard('{ArrowDown}{ArrowDown}');
		expect(fixture.activeElement?.textContent).toBe('Examples');
		await userEvent.keyboard('{End}');
		expect(fixture.activeElement?.textContent).toBe('Directory page');
		await userEvent.keyboard('{Home}');
		expect(fixture.activeElement?.textContent).toBe('Project');
		await userEvent.keyboard('{ArrowDown}');
		expect(fixture.activeElement).toBe(more);
		await userEvent.keyboard('{Enter}');
		const search = frame.getByRole('dialog', {
			name: 'Search documents',
			exact: true,
			includeHidden: true,
		});
		await expect.element(search).toBeVisible();
		expect(menu.matches(':popover-open')).toBe(false);
		expect(
			[...fixture.querySelectorAll('.ex-command-results strong')].map((row) => row.textContent),
		).toEqual(['Other project']);
		await expect.element(search.getByRole('option', { name: /Other project/ })).toBeVisible();
		await userEvent.keyboard('{Escape}');
		await expect.poll(() => fixture.activeElement).toBe(more);
		expect(menu.matches(':popover-open')).toBe(true);
		expect(selection.getAttribute('aria-current')).toBe('page');
		await userEvent.keyboard('p{Control>}k{/Control}');
		await expect.element(search).toBeVisible();
		const results = requiredElement(fixture, '.ex-command-results');
		const rows = Array.from(results.querySelectorAll('[role="option"]'));
		const parent = rows.find((row) => row.querySelector('strong')?.textContent === 'Specification');
		const child = rows.find((row) => row.querySelector('strong')?.textContent === 'Examples');
		if (!parent || !child) throw new Error('Expected the parent and child in Cmd-K browse.');
		expect(rows.indexOf(child)).toBe(rows.indexOf(parent) + 1);
		expect(requiredElement(child, '.ex-command-context').textContent).toContain(
			'Project › Specification',
		);
		expect(requiredElement(child, '.ph').getBoundingClientRect().x).toBeCloseTo(
			requiredElement(parent, '.ph').getBoundingClientRect().x,
			0,
		);
		expect(requiredElement(child, 'strong').getBoundingClientRect().x).toBeCloseTo(
			requiredElement(parent, 'strong').getBoundingClientRect().x,
			0,
		);
		await page.screenshot({ path: browserScreenshotPath(`cmdk-aligned-${width}-${theme}.png`) });
		await userEvent.keyboard('{Control>}k{/Control}');
		await expect.element(search).not.toBeVisible();
	},
);

test('generated Map folder labels and linked branch chevrons fold in place', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'generated.html');
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	const map = frame.getByRole('complementary', { name: 'Map', exact: true });
	const branch = '[id="ex-shared-map-group:projects"]';
	const project = map.getByRole('link', { name: 'Project', exact: true });
	const rootList = requiredElement(fixture, '.ex-navigation-map li').parentElement;
	await expect.element(map.getByRole('button', { name: 'Collapse Projects' })).toBeVisible();
	await expect.element(project).toBeVisible();
	await map.getByRole('button', { name: 'Expand Delivery outline', exact: true }).click();
	await expect.element(map.getByRole('button', { name: 'Expand Requirements' })).toBeVisible();
	await map.getByRole('button', { name: 'Expand Requirements' }).click();
	const requirements = requiredElement(
		fixture,
		'[id="ex-shared-map-group:deliverable:project/DEL-01:needs"]',
	);
	const requirement = requiredElement(
		fixture,
		'[id="ex-shared-map-record:deliverable:project/DEL-01:project/U1"]',
	);
	expect(
		requiredElement(requirement, '.ph').getBoundingClientRect().left -
			requiredElement(requirements, '.ph').getBoundingClientRect().left,
	).toBeCloseTo(16, 0);
	expect(requirement.parentElement?.querySelector(':scope > button')).toBeNull();
	expect(requirements.querySelector('.ph-target')).not.toBeNull();
	await expect.element(map.getByRole('button', { name: 'Expand Work' })).not.toBeInTheDocument();
	await fixtureLocator(frame, requiredElement(fixture, branch)).click();
	await expect.element(project).not.toBeInTheDocument();
	await fixtureLocator(frame, requiredElement(fixture, branch)).click();
	await expect.element(project).toBeVisible();
	const leaf = requiredElement(fixture, '[id="ex-shared-map-record:project/R1"]').parentElement;
	expect(leaf?.querySelector(':scope > button')).toBeNull();
	const projectToggle = fixtureLocator(
		frame,
		requiredElement(fixture, '[id="ex-shared-map-project:project-toggle"]'),
	);
	await projectToggle.click();
	await expect.element(projectToggle).toHaveAttribute('aria-label', 'Expand Project');
	expect(currentFixture()).toBe(fixture);
	expect(requiredElement(fixture, '.ex-navigation-map li').parentElement).toBe(rootList);
});

test.each(['{ArrowRight}', '{Enter}'])(
	'keyboard %s opens a closed generated Map branch and focuses its first child',
	async (key): Promise<void> => {
		const { document: fixture, frame } = await openFixture(
			'shared-navigation',
			'',
			'generated.html',
		);
		await frame.getByRole('button', { name: 'Map', exact: true }).click();
		const map = frame.getByRole('complementary', { name: 'Map', exact: true });
		await map.getByRole('button', { name: 'Collapse Projects' }).click();
		await expect
			.element(map.getByRole('link', { name: 'Project', exact: true }))
			.not.toBeInTheDocument();
		await map.getByRole('searchbox', { name: 'Search groups and requirements' }).click();
		await userEvent.keyboard('{ArrowDown}{ArrowDown}');
		expect(fixture.activeElement?.getAttribute('aria-label')).toBe('Projects');
		await userEvent.keyboard(key);
		await expect.element(map.getByRole('button', { name: 'Collapse Projects' })).toBeVisible();
		expect(fixture.activeElement?.getAttribute('aria-label')).toBe('Project');
	},
);

test('a peer page reads Pages, expanded Map and Walkthroughs from the shared JSON', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('shared-navigation', '', 'state.html');
	await frame.getByRole('button', { name: /^Browse pages:/ }).click();
	await expect
		.element(frame.getByRole('link', { name: /Where delivery state lives/ }))
		.toBeVisible();
	await frame.getByRole('button', { name: 'Map', exact: true }).click();
	const map = frame.getByRole('complementary', { name: 'Map', exact: true });
	await expect
		.element(map.getByRole('link', { name: 'Stored custody survives the nap', exact: true }))
		.toBeVisible();
	await expect
		.element(map.getByRole('link', { name: 'Send, sleep, then handle the answer', exact: true }))
		.toBeVisible();
	expect(fixture.querySelector('ex-map button[aria-expanded]')).toBeNull();
	const search = map.getByRole('searchbox', { name: 'Search groups and requirements' });
	await search.fill('backlog');
	await expect
		.element(map.getByRole('link', { name: 'Drain a backlog without flooding', exact: true }))
		.toBeVisible();
	await expect
		.poll((): readonly string[] =>
			Array.from(fixture.querySelectorAll('.ex-navigation-map-row'))
				.filter((row): boolean => row.getClientRects().length > 0)
				.map((row): string => row.textContent ?? ''),
		)
		.not.toContain('Stored custody survives the nap');
	await search.fill('');
	await frame.getByRole('button', { name: 'Close Map', exact: true }).click();
	await frame.getByRole('button', { name: 'Browse walkthroughs', exact: true }).click();
	await expect
		.element(frame.getByRole('option', { name: /How can central sleep without losing delivery/ }))
		.toBeVisible();
	expect(requiredElement(fixture, 'ex-nav').querySelector('nav[slot="pages"]')).toBeNull();
	expect(fixture.querySelector('ex-presentation')).toBeNull();
});

test('a shared collection with no routes exposes the same walkthrough chooser and empty state', async (): Promise<void> => {
	const { frame } = await openFixture('shared-navigation', '', 'deep.html');
	await frame.getByRole('button', { name: 'Browse walkthroughs', exact: true }).click();
	const chooser = frame.getByRole('dialog', { name: 'Search documents', exact: true });
	await expect
		.element(chooser.getByText('No walkthroughs have been published for this collection.'))
		.toBeVisible();
	await userEvent.keyboard('{Escape}');
	await expect
		.element(frame.getByRole('button', { name: 'Browse walkthroughs', exact: true }))
		.toHaveFocus();
});

test('Cmd-K finds a shared work log with spaced or joined spelling', async (): Promise<void> => {
	const { frame } = await openFixture('reader-demo');
	await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
	const chooser = frame.getByRole('dialog', { name: 'Search documents', exact: true });
	const search = chooser.getByRole('combobox');
	const log = chooser.getByRole('option', { name: /Session recovery work log$/u });
	await search.fill('work log');
	await expect.element(log).toBeVisible();
	await search.fill('worklog');
	await expect.element(log).toBeVisible();
});
