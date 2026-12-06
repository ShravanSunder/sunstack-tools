import { afterEach, expect, test } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';

import { browserScreenshotPath } from './browser-evidence.ts';
import { fixtureLocator, openFixture, requiredElement } from './fixture-page.ts';

afterEach(async (): Promise<void> => {
	document.body.replaceChildren();
	await page.viewport(1600, 1000);
});

test.each([1400, 390])(
	'missing design records show a migration notice instead of empty decision sections at %ipx',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('ui', '', 'missing-design-records.html');
		const notice = frame.getByText(/Design records are unavailable/);
		await expect.element(notice).toBeVisible();
		const bounds = requiredElement(fixture, '.ex-design-records-status').getBoundingClientRect();
		const toolbar = requiredElement(fixture, '.ex-document-toolbar').getBoundingClientRect();
		expect(bounds.top).toBeGreaterThanOrEqual(toolbar.bottom);
		expect(bounds.bottom).toBeLessThanOrEqual(1000);
		expect(
			[...fixture.querySelectorAll('ex-section[holds]')].filter(
				(section) => section.getClientRects().length > 0,
			),
		).toHaveLength(0);
		await expect
			.element(
				frame.getByText(/ex-project-overview was replaced by ex-initiative-overview in 1\.34/),
			)
			.toBeVisible();
		await expect
			.element(frame.getByText('Authored background still belongs on the page.'))
			.toBeVisible();
		await frame.getByRole('button', { name: 'Comments (0)', exact: true }).click();
		const closeComments = frame.getByRole('button', { name: 'Close comments', exact: true });
		await expect.element(closeComments).toBeVisible();
		expect(fixture.querySelector('ex-comments [role="alert"]')).toBeNull();
		await closeComments.click();
		const outline = requiredElement(fixture, '.ex-heading-outline');
		expect(outline.textContent).toContain('Background');
		expect(outline.textContent).not.toMatch(/For you to decide|You decided/);
		await frame.getByRole('button', { name: 'Search documents', exact: true }).click();
		const search = frame.getByRole('dialog', { name: 'Search documents', exact: true });
		const query = search.getByRole('combobox');
		await query.fill('For you to decide');
		await expect.element(search.getByText('No matching destinations.')).toBeVisible();
		await query.fill('You decided');
		await expect.element(search.getByText('No matching destinations.')).toBeVisible();
		await query.fill('Background');
		await expect.element(search.getByRole('option', { name: /Background/ })).toBeVisible();
		await userEvent.keyboard('{Escape}');

		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		await page.screenshot({ path: browserScreenshotPath(`missing-design-records-${width}.png`) });
		await frame.getByRole('button', { name: 'Switch light or dark theme', exact: true }).click();
		await expect.element(notice).toBeVisible();
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		await page.screenshot({
			path: browserScreenshotPath(`missing-design-records-dark-${width}.png`),
		});
	},
);

test('empty delivery progress shows only its status', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui');
	const progress = fixture.createElement('ex-deliverables');
	const view = { version: 2, deliverables: {} };
	progress.setAttribute('src', `data:application/json,${encodeURIComponent(JSON.stringify(view))}`);
	requiredElement(fixture, 'ex-document').append(progress);
	const overview = fixtureLocator(frame, progress);
	await expect
		.element(overview.getByText('No deliverables planned.', { exact: true }))
		.toBeVisible();
	expect(progress.textContent).toBe('No deliverables planned.');
});

test.each([1400, 390])(
	'later delivery shows its ID and title without scoped work at %ipx',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('ui');
		const content = requiredElement(fixture, 'ex-document');
		const id = 'jobs/DEL-LATER';
		const title = 'Expand queue coverage';
		const deliverables = { [id]: { kind: 'later', id, title, state: 'later' } };
		const progress = fixture.createElement('ex-deliverables');
		const initiative = fixture.createElement('ex-initiative-overview');
		progress.setAttribute(
			'src',
			`data:application/json,${encodeURIComponent(JSON.stringify({ version: 2, deliverables }))}`,
		);
		initiative.setAttribute(
			'src',
			`data:application/json,${encodeURIComponent(
				JSON.stringify({
					version: 3,
					projects: {
						jobs: {
							path: 'design.ts',
							title: 'Jobs',
							number: 1,
							state: 'later',
							reason: 'Named for later.',
						},
					},
					order: ['jobs'],
					work: { readyNow: [], needsPlan: [], blocksMost: [], builtNotAccepted: [] },
					records: [],
					deliverables,
				}),
			)}`,
		);
		content.append(progress, initiative);

		const label = `${id} · ${title}`;
		const table = fixtureLocator(frame, progress);
		await expect.element(table.getByText(label, { exact: true })).toBeVisible();
		const state = table.getByRole('button', { name: 'Later', exact: true });
		await expect.element(state).toBeVisible();
		await state.click();
		await expect
			.element(frame.getByRole('tooltip'))
			.toHaveTextContent('Named for later; not designed or checked now.');
		await userEvent.keyboard('{Escape}');
		expect(
			[...requiredElement(progress, 'tbody tr').children].map((cell) => cell.textContent),
		).toEqual([label, 'Later', '']);
		expect(progress.querySelector('tbody :is(a, details)')).toBeNull();

		const overview = fixtureLocator(frame, initiative);
		await overview.getByRole('button', { name: 'Jobs', exact: true }).click();
		const summary = fixtureLocator(
			frame,
			requiredElement(fixture, '.ex-initiative-project-summary'),
		);
		await expect.element(summary.getByText(`${label} · Later`, { exact: true })).toBeVisible();
		await expect
			.element(summary.getByText('No open owner decisions.', { exact: true }))
			.toBeVisible();
		expect(
			requiredElement(fixture, '.ex-initiative-project-summary').querySelector('a, details'),
		).toBeNull();
		await frame.getByRole('button', { name: 'Close project summary', exact: true }).click();
		await expect
			.element(overview.getByRole('heading', { name: 'Work now' }))
			.not.toBeInTheDocument();
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
	},
);

test.each([1400, 390])(
	'initiative shows numbered project groups, work, and owner actions at %ipx',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('ui', '', 'decision-views.html');
		const owner = requiredElement(fixture, 'ex-initiative-overview');
		const overview = fixtureLocator(frame, owner);
		await expect
			.element(overview.getByRole('heading', { name: 'Projects', exact: true }))
			.toBeVisible();
		expect([...owner.querySelectorAll('h2, h3, h4')].map((item) => item.textContent)).toEqual([
			'Projects',
			'0',
			'Worker groundwork',
			'1 · side by side',
			'Queue foundations',
			'Cancellation history',
			'2',
			'Job cancellation',
			'Work now',
			'Ready now',
			'Needs a plan',
			'Blocks the most',
			'Built, not accepted',
			'Waiting on owner',
			'Decisions',
			'Assumptions',
			'Design records',
		]);
		const parallelProjects = requiredElement(
			owner,
			'.ex-initiative-project-group:has(> section:nth-child(2))',
		);
		expect(parallelProjects.children).toHaveLength(2);
		const queueProject = requiredElement(parallelProjects, 'section:first-child');
		const auditProject = requiredElement(parallelProjects, 'section:last-child');
		if (width === 390) {
			expect(auditProject.getBoundingClientRect().top).toBeGreaterThan(
				queueProject.getBoundingClientRect().bottom,
			);
		} else {
			expect(auditProject.getBoundingClientRect().left).toBeGreaterThan(
				queueProject.getBoundingClientRect().right,
			);
		}

		const jobs = [...owner.querySelectorAll('.ex-initiative-project')].find(
			(section) => section.querySelector('h4')?.textContent === 'Job cancellation',
		);
		if (!jobs) throw new Error('Job cancellation project is missing.');
		await expect
			.element(
				fixtureLocator(frame, jobs).getByRole('button', { name: 'Job cancellation', exact: true }),
			)
			.toBeVisible();
		expect(jobs.textContent).toContain('Lead jobs-lead');
		const work = requiredElement(owner, 'section:has(> h2)');
		expect(work.textContent).toContain('1 deliverable waiting');
		expect(
			[...work.querySelectorAll('a')].map((link) => [link.textContent, new URL(link.href).hash]),
		).toEqual([
			['queue/DEL-01 · Acknowledge stop requests', '#queue-deliverable'],
			['queue/DEL-02 · Report stuck stop requests', '#queue-report-deliverable'],
			['queue/DEL-01 · Acknowledge stop requests', '#queue-deliverable'],
			['jobs/DEL-01 · Prove cancellation', '#R1'],
		]);
		await expect.element(overview.getByText(/Initiative: the whole plan/)).toBeVisible();
		const expectExplanation = async (
			term: ReturnType<typeof page.getByRole>,
			definition: RegExp,
		): Promise<void> => {
			await term.click();
			await expect
				.poll(() => fixture.querySelector('[role="tooltip"]:popover-open')?.textContent ?? '')
				.toMatch(definition);
			await userEvent.keyboard('{Escape}');
		};
		await expectExplanation(
			overview.getByRole('button', { name: 'Explain Projects', exact: true }),
			/one piece of work that finishes/,
		);
		await expectExplanation(
			overview.getByRole('button', { name: 'Explain 1 · side by side', exact: true }),
			/Projects with the same number can run side by side\./,
		);
		await expectExplanation(
			overview.getByRole('button', { name: 'Explain 0', exact: true }),
			/Number 0 can show finished groundwork\./,
		);
		await expectExplanation(
			overview.getByRole('button', { name: 'Explain Needs a plan', exact: true }),
			/^No implementation steps yet: write its plan before it can start\.$/,
		);
		const state = fixtureLocator(
			frame,
			requiredElement(jobs, '.ex-initiative-project-state'),
		).getByRole('button', { name: 'Blocked by a deliverable', exact: true });
		await state.hover();
		await expect
			.element(frame.getByRole('tooltip'))
			.toHaveTextContent('Every open core deliverable here is blocked by another deliverable.');
		await state.click();
		await userEvent.keyboard('{Escape}');
		const recordHelp = overview
			.getByRole('button', { name: 'Explain jobs/R1', exact: true })
			.last();
		await recordHelp.click();
		await expect
			.element(frame.getByRole('tooltip'))
			.toHaveTextContent('Rule: one sentence the system must keep, with cases that test it.');
		await userEvent.keyboard('{Escape}');
		await expect.element(overview.getByText(/Authority: Lead · Status: Superseded/)).toBeVisible();
		await expect.element(overview.getByText(/Authority: Owner · Status: Decided/)).toBeVisible();
		await expect
			.element(overview.getByText(/Authority: Owner · Status: Open/).first())
			.toBeVisible();
		await expect
			.element(overview.getByText(/Workers can acknowledge a stop request.*Unverified/))
			.toBeVisible();
		const replacement = overview.getByText('Replaced by', { exact: false }).getByRole('link');
		await expect
			.element(replacement)
			.toHaveAttribute('href', expect.stringMatching(/decision-views\.html#D2$/));
		const decidedChoice = overview
			.getByRole('listitem')
			.filter({ hasText: 'jobs/D2 · Send a stop request to the worker' });
		await decidedChoice.getByText('Affected design records', { exact: true }).click();
		await expect
			.element(overview.getByRole('link', { name: 'jobs/R1 · Send the stop request once' }).first())
			.toBeVisible();
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		parallelProjects.parentElement?.scrollIntoView({ block: 'center', behavior: 'instant' });
		await page.screenshot({ path: browserScreenshotPath(`decision-views-${width}.png`) });
		work.scrollIntoView({ block: 'center', behavior: 'instant' });
		await page.screenshot({ path: browserScreenshotPath(`initiative-work-${width}.png`) });
		await frame.getByRole('button', { name: 'Switch light or dark theme', exact: true }).click();
		await expect.element(overview.getByText(/Authority: Lead · Status: Superseded/)).toBeVisible();
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		work.scrollIntoView({ block: 'center', behavior: 'instant' });
		await page.screenshot({ path: browserScreenshotPath(`initiative-work-dark-${width}.png`) });
		parallelProjects.parentElement?.scrollIntoView({ block: 'center', behavior: 'instant' });
		await page.screenshot({ path: browserScreenshotPath(`decision-views-dark-${width}.png`) });

		await fixtureLocator(frame, work)
			.getByRole('link', { name: 'queue/DEL-01 · Acknowledge stop requests', exact: true })
			.first()
			.click();
		await expect.poll((): string => fixture.location.hash).toBe('#queue-deliverable');
		await fixtureLocator(frame, work)
			.getByRole('link', { name: 'queue/DEL-02 · Report stuck stop requests', exact: true })
			.click();
		await expect.poll((): string => fixture.location.hash).toBe('#queue-report-deliverable');
		await overview.getByRole('link', { name: /jobs\/D3/ }).click();
		await expect.poll((): string => fixture.location.hash).toBe('#D3');
		let answer: unknown;
		requiredElement(fixture, '#D3').addEventListener('choice-change', (event): void => {
			if ('detail' in event) answer = event.detail;
		});
		const option = frame.getByRole('radio', { name: 'Show stopping', exact: true });
		await option.click();
		await expect.element(option).toBeChecked();
		expect(answer).toMatchObject({
			questionId: 'D3',
			decisionId: 'jobs/D3',
			selected: [{ optionId: 'show-stopping' }],
		});
	},
);

test.each([1400, 390])(
	'initiative project opens its own summary and follows authored destinations at %ipx',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('ui', '', 'decision-views.html');
		const originalUrl = fixture.URL;
		const project = frame.getByRole('button', { name: 'Job cancellation', exact: true });
		await project.click();
		expect(
			requiredElement(fixture, '.ex-initiative-project-trigger[aria-expanded="true"]').textContent,
		).toBe('Job cancellation');
		expect(fixture.URL).toBe(originalUrl);
		const panel = requiredElement(
			fixture,
			width === 390 ? 'dialog[data-mode="sidebar"][open]' : 'aside.ex-drawer:not([hidden])',
		);
		const contents = requiredElement(panel, '.ex-initiative-project-summary');
		const summary = fixtureLocator(frame, contents);
		const close = frame.getByRole('button', { name: 'Close project summary', exact: true });
		await expect.element(close).toHaveFocus();
		expect(panel.getAttribute('aria-label')).toBe('Job cancellation');
		if (width === 390) {
			expect(Math.round(panel.getBoundingClientRect().width)).toBe(width);
		} else {
			const overview = requiredElement(fixture, 'ex-initiative-overview');
			expect(panel.getBoundingClientRect().left).toBeGreaterThanOrEqual(
				overview.getBoundingClientRect().right,
			);
		}
		await expect
			.element(summary.getByText('A caller can cancel a job already running.', { exact: true }))
			.toBeVisible();
		await expect.element(summary.getByText(/What the owner checks/)).toBeVisible();
		await expect
			.element(summary.getByText('Waiting for the queue prerequisite.', { exact: true }))
			.toBeVisible();
		const ownerDecisions = requiredElement(contents, 'h3 + ul');
		expect(
			[...ownerDecisions.querySelectorAll('a')].map((link) => new URL(link.href).hash),
		).toEqual(['#D3', '#D4', '#D5']);
		await expect.element(summary.getByRole('link', { name: /jobs\/DEL-01/ })).toBeVisible();
		const states = summary.getByRole('button', { name: 'Blocked by a deliverable', exact: true });
		await expect.element(states.last()).toBeVisible();
		const evidence = summary.getByText('Checks and evidence', { exact: true });
		await evidence.click();
		await expect
			.element(summary.getByRole('button', { name: 'Delivery dependencies', exact: true }))
			.toBeVisible();
		await expect
			.element(summary.getByRole('link', { name: 'queue/DEL-01', exact: true }))
			.toHaveAttribute('href', expect.stringMatching(/decision-views\.html#queue-deliverable$/));
		await expect
			.element(summary.getByRole('link', { name: 'worker/DEL-01', exact: true }))
			.toHaveAttribute('href', expect.stringMatching(/decision-views\.html#worker-deliverable$/));
		await summary.getByRole('button', { name: 'Closed', exact: true }).click();
		await expect
			.poll(() => fixture.querySelector('[role="tooltip"]:popover-open')?.textContent ?? '')
			.toMatch(/Recorded as done in the current candidate/);
		await evidence.click();
		await expect
			.element(summary.getByRole('link', { name: 'Open design page' }))
			.toHaveAttribute('href', expect.stringMatching(/job-cancellation-design\.html$/));
		expect(contents.scrollWidth).toBeLessThanOrEqual(contents.clientWidth);
		contents.scrollTop = 0;
		await Promise.all(panel.getAnimations().map(({ finished }) => finished));
		await page.screenshot({
			path: browserScreenshotPath(`initiative-project-summary-${width}.png`),
		});

		await close.click();
		await expect.element(project).toHaveFocus();
		await expect.element(project).toHaveAttribute('aria-expanded', 'false');
		await frame.getByRole('button', { name: 'Switch light or dark theme', exact: true }).click();
		await project.click();
		const reopenedContents = requiredElement(fixture, '.ex-initiative-project-summary');
		const reopenedSummary = fixtureLocator(frame, reopenedContents);
		await expect
			.element(reopenedSummary.getByRole('heading', { name: 'Open owner decisions' }))
			.toBeVisible();
		await Promise.all(
			reopenedContents.parentElement?.getAnimations().map(({ finished }) => finished) ?? [],
		);
		expect(reopenedContents.scrollWidth).toBeLessThanOrEqual(reopenedContents.clientWidth);
		await page.screenshot({
			path: browserScreenshotPath(`initiative-project-summary-dark-${width}.png`),
		});

		await reopenedSummary.getByRole('link', { name: /jobs\/D3/ }).click();
		await expect.poll((): string => fixture.location.hash).toBe('#D3');
		await expect.element(project).toHaveAttribute('aria-expanded', 'false');

		await project.click();
		await frame.getByRole('link', { name: 'Open design page', exact: true }).click();
		await expect
			.element(frame.getByRole('heading', { level: 1, name: 'Job cancellation' }))
			.toBeVisible();
	},
);

test('activating the open project title closes its desktop summary', async (): Promise<void> => {
	await page.viewport(1400, 1000);
	const { document: fixture, frame } = await openFixture('ui', '', 'decision-views.html');
	const project = frame.getByRole('button', { name: 'Job cancellation', exact: true });
	const summary = frame.getByRole('complementary', { name: 'Job cancellation', exact: true });
	await expect.element(project).toHaveAttribute('aria-expanded', 'false');

	await project.click();
	await expect.element(project).toHaveAttribute('aria-expanded', 'true');
	await expect.element(summary).toBeVisible();
	const drawer = requiredElement(fixture, 'aside.ex-drawer:not([hidden])');

	await project.click();
	await expect.element(project).toHaveAttribute('aria-expanded', 'false');
	expect(drawer.hasAttribute('hidden')).toBe(true);
	expect(drawer.getClientRects()).toHaveLength(0);
	await expect.element(project).toHaveFocus();

	await project.click();
	await expect.element(project).toHaveAttribute('aria-expanded', 'true');
	await expect.element(summary).toBeVisible();
});

test('explicit destination IDs win over generated heading aliases', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui');
	const link = requiredElement(fixture, '#exact-link');
	expect(link.getAttribute('href')).toBe('#connections');
	await fixtureLocator(frame, link).click();
	await expect.poll((): string => fixture.location.hash).toBe('#connections');
	await expect
		.poll((): number => requiredElement(fixture, '#connections').getBoundingClientRect().top)
		.toBeLessThan(150);
});

test('explicit lower outline targets stay current at the natural scroll limit', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui');
	const outline = frame.getByRole('navigation', { name: 'Page navigation', exact: true });
	await outline.getByRole('link', { name: 'Lower last', exact: true }).click();
	await expect
		.poll(
			(): boolean =>
				Math.abs(
					(fixture.defaultView?.scrollY ?? 0) -
						(fixture.documentElement.scrollHeight - (fixture.defaultView?.innerHeight ?? 0)),
				) < 2,
		)
		.toBe(true);
	await expect
		.element(outline.getByRole('link', { name: 'Lower last', exact: true }))
		.toHaveAttribute('aria-current', 'location');
	await outline.getByRole('link', { name: 'Lower first', exact: true }).click();
	await expect
		.element(outline.getByRole('link', { name: 'Lower first', exact: true }))
		.toHaveAttribute('aria-current', 'location');
	await fixtureLocator(frame, requiredElement(fixture, '#lower-first')).click();
	await userEvent.keyboard('{Home}');
	await expect
		.poll(
			(): string => fixture.querySelector('.ex-heading-panel [aria-current]')?.textContent ?? '',
		)
		.toBe('Connections');
});

test.each(['no-preference', 'reduce'] as const)(
	'outline follows the same curved guide through nested headings with motion %s',
	async (motion): Promise<void> => {
		await page.viewport(1600, 1000);
		await commands.setReducedMotion(motion);
		try {
			const { document: fixture } = await openFixture('ui');
			const fixtureWindow = fixture.defaultView;
			if (!fixtureWindow) throw new Error('Missing fixture window.');
			await expect
				.poll(
					() =>
						fixture.querySelector('.ex-heading-outline .ex-nav-guide-current')?.getAttribute('d') ??
						'',
				)
				.toContain('C');
			const outline = fixture.querySelector<HTMLElement>('.ex-heading-panel');
			if (!outline) throw new Error('Missing page outline.');
			const parent = requiredElement(outline, 'a[aria-label="Content views"]');
			const childSelector = 'a[aria-label="Current model"]';
			const child = requiredElement(outline, childSelector);
			expect(child.getBoundingClientRect().left - parent.getBoundingClientRect().left).toBe(16);
			let offsetTransition = false;
			outline.addEventListener('transitionrun', (event): void => {
				if (event.propertyName === 'stroke-dashoffset') offsetTransition = true;
			});
			const target = child.getAttribute('href');
			if (!target) throw new Error('Missing nested outline destination.');
			const heading = requiredElement(fixture, target);
			const readingLine = 0.25 * fixtureWindow.innerHeight;
			await expect
				.poll(() => {
					const headingTop = heading.getBoundingClientRect().top;
					if (Math.abs(headingTop - readingLine + 24) >= 1) {
						fixtureWindow.scrollTo({
							top: fixtureWindow.scrollY + headingTop - readingLine + 24,
							behavior: 'instant',
						});
						return false;
					}
					return outline.querySelector(childSelector)?.getAttribute('aria-current') === 'location';
				})
				.toBe(true);
			if (motion === 'no-preference') await expect.poll(() => offsetTransition).toBe(true);
			const guide = requiredElement(outline, '.ex-nav-guide');
			const marker = guide.querySelector<SVGPathElement>('path.ex-nav-guide-current');
			if (!marker) throw new Error('Missing active guide path.');
			if (motion === 'reduce')
				expect(fixtureWindow.getComputedStyle(marker).transitionDuration).toBe('0s');
			const track = requiredElement(guide, 'path:not(.ex-nav-guide-current)');
			const strokeWidth = Number.parseFloat(fixtureWindow.getComputedStyle(track).strokeWidth);
			expect(strokeWidth).toBe(2.5);
			expect(fixtureWindow.getComputedStyle(parent).paddingBlockStart).toBe('6px');
			const scroller = requiredElement(outline, '.ex-heading-outline');
			const divider = fixtureWindow.getComputedStyle(scroller, '::after');
			expect(divider.marginBlockStart).toBe('32px');
			expect(divider.borderBlockStartWidth).toBe('1px');
			const outlineTitle = requiredElement(scroller, '.ex-navigation-label');
			const titleInset =
				outlineTitle.getBoundingClientRect().left - guide.getBoundingClientRect().left;
			expect(titleInset).toBe(1);
			expect(divider.marginInlineStart).toBe(`${titleInset}px`);
			expect(
				guide.getBoundingClientRect().left - scroller.getBoundingClientRect().left,
			).toBeGreaterThanOrEqual(strokeWidth / 2);
			const parentLabel = requiredElement(parent, 'span');
			expect(parentLabel.getBoundingClientRect().left - parent.getBoundingClientRect().left).toBe(
				20,
			);

			const position = marker.getPointAtLength(-Number.parseFloat(marker.style.strokeDashoffset));
			expect(position.x + guide.getBoundingClientRect().left).toBeCloseTo(
				requiredElement(outline, childSelector).getBoundingClientRect().left,
				0,
			);
			await page.screenshot({ path: browserScreenshotPath(`outline-nested-${motion}.png`) });
			const dynamicContent = fixture.createElement('div');
			dynamicContent.style.blockSize = '600px';
			fixture.documentElement.style.overflowAnchor = 'none';
			heading.before(dynamicContent);
			await expect.poll(() => parent.getAttribute('aria-current')).toBe('location');
			expect(outline.querySelector('.ex-nav-guide')).toBe(guide);
		} finally {
			await commands.setReducedMotion('no-preference');
		}
	},
);

test('mixed tree rows align their labels and keep disclosure, meaning and navigation separate', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui');
	const tree = requiredElement(fixture, '#mixed-tree');
	await expect.poll((): number => tree.querySelectorAll('.ex-tree-label').length).toBe(5);
	const topLabels = [
		...tree.querySelectorAll('.ex-tree-body > ul > li > .ex-tree-node .ex-tree-label'),
	];
	expect(
		Math.max(...topLabels.map((label): number => label.getBoundingClientRect().left)) -
			Math.min(...topLabels.map((label): number => label.getBoundingClientRect().left)),
	).toBeLessThan(1);
	await expect
		.poll((): number => fixture.querySelectorAll('#plain-tree .ex-tree-label').length)
		.toBe(2);
	expect(fixture.querySelectorAll('#plain-tree .ex-tone-icon')).toHaveLength(2);
	expect(tree.querySelector('.ex-tree-node .ph-folder')).not.toBeNull();
	expect(tree.querySelector('li[tone=done] > .ex-tree-node .ph-check-circle')).not.toBeNull();
	expect(tree.querySelector('li:not([tone]) > .ex-tree-node .ph-file')).not.toBeNull();
	for (const row of tree.querySelectorAll('.ex-tree-node'))
		expect(row.querySelector('.ex-tone-icon')).not.toBeNull();
	const branch = requiredElement(tree, 'li:has(> ul)');
	const branchRow = requiredElement(branch, ':scope > .ex-tree-node');
	const child = requiredElement(branch, ':scope > ul > li');
	const childRow = requiredElement(child, ':scope > .ex-tree-node');
	const control = requiredElement(branchRow, '.ex-tree-disclosure');
	const view = fixture.defaultView;
	if (!view) throw new Error('Missing fixture window.');
	expect(
		childRow.getBoundingClientRect().left - branchRow.getBoundingClientRect().left,
	).toBeCloseTo(24);
	expect(control.getBoundingClientRect().width).toBe(16);
	expect(view.getComputedStyle(control).borderRadius).toBe('50%');
	const glyph = requiredElement(control, '.ph').getBoundingClientRect();
	const circle = control.getBoundingClientRect();
	expect(glyph.left - circle.left).toBeGreaterThanOrEqual(2);
	expect(circle.right - glyph.right).toBeGreaterThanOrEqual(2);
	expect(glyph.top - circle.top).toBeGreaterThanOrEqual(2);
	expect(circle.bottom - glyph.bottom).toBeGreaterThanOrEqual(2);
	expect(view.getComputedStyle(requiredElement(control, '.ph')).transitionProperty).toBe(
		'transform',
	);
	expect(view.getComputedStyle(child, '::before').borderInlineStartWidth).toBe('1px');
	expect(view.getComputedStyle(child, '::after').borderBlockStartWidth).toBe('1px');
	const toggle = frame.getByRole('button', { name: 'Toggle Session ownership', exact: true });
	await toggle.click();
	await expect.element(toggle).toHaveAttribute('aria-expanded', 'false');
	expect(fixture.location.hash).toBe('');
	await toggle.click();
	await frame.getByRole('link', { name: 'Go to Session ownership', exact: true }).click();
	await expect.poll((): string => fixture.location.hash).toBe('#connections');
	await expect.element(toggle).toHaveAttribute('aria-expanded', 'true');
});

test.each([
	{ width: 1600, theme: 'light' },
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'light' },
	{ width: 390, theme: 'dark' },
])(
	'plain folded branches preserve tones, checklist and literal labels independently of navigation at $width in $theme',
	async ({ width, theme }): Promise<void> => {
		// Arrange: the real Markdown renderer receives marked, unmarked and formatted controls.
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('ui', '', 'tree-folds.html');
		fixture.documentElement.dataset['theme'] = theme;
		const tree = requiredElement(fixture, '#folding-tree');
		await expect.poll((): boolean => tree.hasAttribute('prepared')).toBe(true);
		const rowNamed = (name: string): Element => {
			const row = [...tree.querySelectorAll('.ex-tree-node')].find((candidate): boolean =>
				(candidate.querySelector('.ex-tree-label')?.textContent ?? '').includes(name),
			);
			if (!row) throw new Error(`Missing tree row: ${name}`);
			return row;
		};
		const deferred = rowNamed('Deferred branch');
		const disclosure = requiredElement(deferred, 'button');
		// Assert the initial state before any input; the old renderer opens this branch.
		expect(disclosure.getAttribute('aria-expanded')).toBe('false');
		expect(deferred.closest('li')?.getAttribute('tone')).toBe('risk');
		expect(deferred.querySelector('.ex-tree-label')?.textContent?.trim()).toBe('Deferred branch');
		expect(
			requiredElement(rowNamed('Checklist branch'), 'button').getAttribute('aria-expanded'),
		).toBe('false');
		expect(rowNamed('Checklist branch').closest('li')?.getAttribute('tone')).toBe('planned');
		for (const name of [
			'Open branch',
			'Code branch',
			'Formatted branch',
			'Quoted branch',
			'Literal branch',
		])
			expect(requiredElement(rowNamed(name), 'button').getAttribute('aria-expanded')).toBe('true');
		expect(rowNamed('Leaf marker').querySelector('.ex-tree-label')?.textContent?.trim()).toBe(
			'folded: Leaf marker',
		);
		expect(rowNamed('Code branch').querySelector('code')?.textContent).toBe('folded:');
		expect(rowNamed('Formatted branch').querySelector('em')?.textContent).toBe('folded:');
		expect(rowNamed('Quoted branch').querySelector('blockquote')?.textContent).toContain('folded:');
		expect(rowNamed('Literal branch').querySelector('.ex-tree-label')?.textContent).toContain('▸');
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(
			fixture.documentElement.clientWidth,
		);
		await page.screenshot({
			path: browserScreenshotPath(`folds-${width}-${theme}.png`),
		});
		// Act: native folding does not navigate; a separate native link follows its destination.
		await fixtureLocator(frame, disclosure).click();
		expect(disclosure.getAttribute('aria-expanded')).toBe('true');
		expect(fixture.location.hash).toBe('');
		await fixtureLocator(frame, requiredElement(deferred, 'a')).click();
		await expect.poll((): string => fixture.location.hash).toBe('#tree-target');
		expect(disclosure.getAttribute('aria-expanded')).toBe('true');
	},
);

test.each([
	{ width: 1600, theme: 'light' },
	{ width: 1600, theme: 'dark' },
	{ width: 390, theme: 'light' },
	{ width: 390, theme: 'dark' },
])(
	'tree destinations use packaged jump glyphs only for the actual same document at $width in $theme',
	async ({ width, theme }): Promise<void> => {
		// Arrange: relative and fragment-only inputs use the real built runtime and icon subset.
		await page.viewport(width, 1000);
		const { document: fixture } = await openFixture('ui', '', 'tree-folds.html');
		fixture.documentElement.dataset['theme'] = theme;
		const tree = requiredElement(fixture, '#destination-tree');
		await expect.poll((): boolean => tree.hasAttribute('prepared')).toBe(true);
		for (const [name, iconName] of [
			['Fragment destination', 'arrow-bend-down-right'],
			['Relative destination', 'arrow-bend-down-right'],
			['Other page destination', 'arrow-up-right'],
			['External destination', 'arrow-up-right'],
		]) {
			const link = tree.querySelector(`a[aria-label="Go to ${name}"]`);
			if (!link) throw new Error(`Missing destination: ${name}`);
			const icon = link.querySelector(`.ph-${iconName}`);
			// Assert the selected glyph is actually in the packaged CSS, not merely a class.
			expect(icon).not.toBeNull();
			if (!icon) throw new Error(`Missing destination icon: ${name}`);
			expect(fixture.defaultView?.getComputedStyle(icon, '::before').content).not.toBe('none');
			expect(link.getAttribute('href')).toContain('#');
			const row = link.closest('.ex-tree-node');
			if (!row) throw new Error(`Missing tree row: ${name}`);
			const label = requiredElement(row, '.ex-tree-label');
			const text = fixture.createRange();
			text.selectNodeContents(label);
			const gap = link.getBoundingClientRect().left - text.getBoundingClientRect().right;
			expect(gap).toBeGreaterThanOrEqual(0);
			expect(gap).toBeLessThanOrEqual(12);
		}
		tree.scrollIntoView({ block: 'center' });
		await page.screenshot({
			path: browserScreenshotPath(`links-${width}-${theme}.png`),
		});
	},
);

test('actual page movement releases an explicit section without wheel or keyboard events', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui');
	const fixtureWindow = fixture.defaultView;
	if (!fixtureWindow) throw new Error('Missing fixture window.');
	const outline = frame.getByRole('navigation', { name: 'Page navigation', exact: true });
	await outline.getByRole('link', { name: 'Lower last', exact: true }).click();
	await expect
		.poll(
			(): boolean =>
				Math.abs(
					fixtureWindow.scrollY -
						(fixture.documentElement.scrollHeight - fixtureWindow.innerHeight),
				) < 2,
		)
		.toBe(true);
	await expect
		.element(outline.getByRole('link', { name: 'Lower last', exact: true }))
		.toHaveAttribute('aria-current', 'location');
	fixtureWindow.scrollTo({ top: 0, behavior: 'instant' });
	await expect.poll((): number => fixtureWindow.scrollY).toBe(0);
	await expect
		.poll(
			(): string => fixture.querySelector('.ex-heading-panel [aria-current]')?.textContent ?? '',
		)
		.toBe('Connections');
});

test('tree go-to absolute URLs retain the lower destination at the page clamp', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui');
	const tree = fixtureLocator(frame, requiredElement(fixture, '#lower-links'));
	const destination = tree.getByRole('link', { name: 'Go to Lower last destination', exact: true });
	await expect.element(destination).toHaveAttribute('href', `${fixture.location.href}#lower-last`);
	await destination.click();
	await expect
		.poll(
			(): boolean =>
				Math.abs(
					(fixture.defaultView?.scrollY ?? 0) -
						(fixture.documentElement.scrollHeight - (fixture.defaultView?.innerHeight ?? 0)),
				) < 2,
		)
		.toBe(true);
	await expect
		.element(
			frame
				.getByRole('navigation', { name: 'Page navigation', exact: true })
				.getByRole('link', { name: 'Lower last', exact: true }),
		)
		.toHaveAttribute('aria-current', 'location');
});

test('a blocked downward page key retains the clamped selection until actual movement', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui');
	const fixtureWindow = fixture.defaultView;
	if (!fixtureWindow) throw new Error('Missing fixture window.');
	const lower = frame
		.getByRole('navigation', { name: 'Page navigation', exact: true })
		.getByRole('link', { name: 'Lower last', exact: true });
	await lower.click();
	await expect
		.poll(
			(): boolean =>
				Math.abs(
					fixtureWindow.scrollY -
						(fixture.documentElement.scrollHeight - fixtureWindow.innerHeight),
				) < 2,
		)
		.toBe(true);
	await fixtureLocator(frame, requiredElement(fixture, '#lower-last')).click();
	const clampedPosition = fixtureWindow.scrollY;
	await userEvent.keyboard('{ArrowDown}');
	// Give native input and queued visual updates time to paint even when no scroll event fires.
	await new Promise<void>((resolve): void => {
		fixtureWindow.requestAnimationFrame((): void => {
			fixtureWindow.requestAnimationFrame((): void => resolve());
		});
	});
	expect(fixtureWindow.scrollY).toBe(clampedPosition);
	await expect.element(lower).toHaveAttribute('aria-current', 'location');
	await userEvent.keyboard('{ArrowUp}');
	await expect.poll((): number => fixtureWindow.scrollY).toBeLessThan(clampedPosition);
	await expect.element(lower).not.toHaveAttribute('aria-current', 'location');
});

test('tabs carry meaningful icons, layer switches expose checked state and Home has its own icon', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui');
	const tab = frame.getByRole('tab', { name: 'Current', exact: true });
	await tab.click();
	await userEvent.keyboard('{ArrowRight}');
	await expect
		.element(frame.getByRole('tabpanel', { name: 'Proposed', exact: true }))
		.toBeVisible();
	expect(fixture.querySelectorAll('#models [role=tab] .ph')).toHaveLength(2);
	const toggle = frame.getByRole('switch', { name: 'planned', exact: true });
	await expect.element(toggle).toHaveAttribute('aria-checked', 'false');
	await toggle.click();
	await expect
		.element(frame.getByText('Recovery needs identity evidence.', { exact: true }))
		.toBeVisible();
	await frame.getByRole('button', { name: /^Browse pages:/ }).click();
	expect(fixture.querySelector('.ex-pages-panel a .ph-house')).not.toBeNull();
	const home = requiredElement(fixture, '.ex-pages-panel a');
	expect(home.getAttribute('aria-current')).toBe('page');
	expect(new URL(home.getAttribute('href') ?? '', fixture.location.href).href).toBe(
		new URL('index.html', fixture.location.href).href,
	);
});

test.each([1400, 390])(
	'Trace keeps disclosure, roles and layout at %i CSS px',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('ui');
		const alias = requiredElement(fixture, '#status-timeline');
		const plainAlias = requiredElement(fixture, '#plain-timeline');
		const trace = requiredElement(fixture, '#plain-trace');
		const aliasView = fixtureLocator(frame, alias);
		const constructors = fixture.defaultView?.customElements;
		expect(constructors?.get('ex-trace')).toBeDefined();
		expect(constructors?.get('ex-page-menu')).toBeDefined();
		for (const retired of [
			'ex-story',
			'ex-fold-toggle',
			'ex-timeline',
			'ex-explorer',
			'ex-zoom',
			'ex-decision',
			'ex-diagram-diff',
			'ex-layer',
			'ex-requirements',
		])
			expect(constructors?.get(retired)).toBeUndefined();
		expect(alias.querySelectorAll('.ex-trace-summary')).toHaveLength(2);
		await expect.element(aliasView.getByRole('list')).toBeVisible();
		expect(aliasView.getByRole('listitem').all()).toHaveLength(2);
		expect(plainAlias.querySelector('.ex-trace-dot')).not.toBeNull();
		expect(alias.querySelector('.ex-trace-summary .ex-tone-icon')).not.toBeNull();
		const summary = requiredElement(alias, '.ex-trace-summary');
		const traceSummary = requiredElement(trace, '.ex-trace-summary');
		expect(summary.getBoundingClientRect().width).toBeCloseTo(
			traceSummary.getBoundingClientRect().width,
		);
		expect(fixture.defaultView?.getComputedStyle(alias).display).toBe(
			fixture.defaultView?.getComputedStyle(trace).display,
		);

		const attachment = aliasView.getByText(
			'Observe the same session after replacing its transport.',
		);
		await expect.element(attachment).not.toBeVisible();
		await aliasView.getByText('Prove reconnection', { exact: true }).click();
		await expect.element(attachment).toBeVisible();
		await page.screenshot({ path: browserScreenshotPath(`trace-alias-${width}.png`) });
		await aliasView.getByText('Prove reconnection', { exact: true }).click();
		await expect.element(attachment).not.toBeVisible();
	},
);

test('dedicated gallery fills available space and its short grid scrolls without shrinking rows', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui', '', 'gallery.html');
	const gallery = requiredElement(fixture, 'ex-gallery');
	const local = fixtureLocator(frame, gallery);
	await expect
		.poll(
			(): number =>
				gallery.querySelector<HTMLImageElement>('.ex-gallery-preview img')?.naturalWidth ?? 0,
		)
		.toBe(1000);
	expect(
		Math.abs(gallery.getBoundingClientRect().bottom - (fixture.defaultView?.innerHeight ?? 0)),
	).toBeLessThan(50);
	expect(fixture.documentElement.scrollHeight).toBeLessThanOrEqual(1002);
	expect(
		requiredElement(gallery, '.ex-control-search').getBoundingClientRect().width,
	).toBeGreaterThan(400);
	expect(gallery.querySelector('select')).toBeNull();
	await local.getByRole('button', { name: 'Keyboard shortcuts', exact: true }).click();
	await expect.element(local.getByText('Up / Down', { exact: true })).toBeVisible();
	await userEvent.keyboard('{Escape}');
	await page.viewport(375, 600);
	expect(
		requiredElement(gallery, '.ex-gallery-preview').getBoundingClientRect().height,
	).toBeGreaterThanOrEqual(140);
	await local.getByRole('button', { name: 'Grid view', exact: true }).click();
	const grid = requiredElement(gallery, '.ex-gallery-grid');
	await expect.poll((): boolean => grid.scrollHeight > grid.clientHeight).toBe(true);
	expect(requiredElement(grid, 'figure').getBoundingClientRect().height).toBeGreaterThan(190);
	expect(fixture.defaultView?.getComputedStyle(grid).overflowY).toBe('auto');
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(376);
});

test('embedded gallery keeps surrounding content in normal page flow', async (): Promise<void> => {
	const { document: fixture } = await openFixture('ui', '', 'embedded.html');
	expect(requiredElement(fixture, 'ex-document').classList.contains('ex-gallery-document')).toBe(
		false,
	);
	const footer = requiredElement(fixture, 'footer');
	footer.scrollIntoView();
	await expect
		.poll(
			(): boolean =>
				footer.getBoundingClientRect().bottom <= (fixture.defaultView?.innerHeight ?? 0) + 1,
		)
		.toBe(true);
});

test('a bare gallery also receives dedicated space without an author sizing flag', async (): Promise<void> => {
	const { document: fixture } = await openFixture('ui', '', 'bare-gallery.html');
	const gallery = requiredElement(fixture, 'ex-gallery');
	expect(requiredElement(fixture, 'ex-document').classList.contains('ex-gallery-document')).toBe(
		true,
	);
	expect(gallery.getBoundingClientRect().height).toBeGreaterThan(700);
	expect(fixture.documentElement.scrollHeight).toBeLessThanOrEqual(1002);
});

test('the actual formatted guide literal stays exact in the page and sidebar', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui', '', 'literal-formatted.html');
	const drawing = requiredElement(fixture, 'ex-pre');
	const expected = 'first line\n</script>\n<widget>& value\nlast line';
	await expect.poll((): string => drawing.querySelector('pre')?.textContent ?? '').toBe(expected);
	await userEvent.hover(fixtureLocator(frame, drawing));
	await fixtureLocator(frame, drawing)
		.getByRole('button', { name: 'Open Literal markup in a sidebar', exact: true })
		.click();
	await expect
		.element(frame.getByRole('complementary', { name: 'Literal markup', exact: true }))
		.toBeVisible();
	expect(requiredElement(fixture, '.ex-drawer pre').textContent).toBe(expected);
	expect(drawing.querySelector('pre')?.textContent).toBe(expected);
});

test('author width applies to the complete tab set and remains contained on narrow screens', async (): Promise<void> => {
	await page.viewport(1600, 1000);
	const { document: fixture, frame } = await openFixture('ui', '', 'component-widths.html');
	const reading = requiredElement(fixture, '#reading-tabs');
	const canvas = requiredElement(fixture, '#canvas-tabs');
	await expect.poll((): number => reading.querySelectorAll('[role="tab"]').length).toBe(2);
	expect(reading.getBoundingClientRect().width).toBeCloseTo(760, 0);
	expect(requiredElement(fixture, '#reading-wrapper').getBoundingClientRect().width).toBeCloseTo(
		760,
		0,
	);
	expect(canvas.getBoundingClientRect().width).toBeGreaterThan(1100);
	const tabBar = requiredElement(reading, '[role="tablist"]').getBoundingClientRect();
	expect(tabBar.left).toBeGreaterThanOrEqual(reading.getBoundingClientRect().left);
	expect(tabBar.right).toBeLessThanOrEqual(reading.getBoundingClientRect().right + 1);
	await fixtureLocator(frame, reading).getByRole('tab', { name: 'Second', exact: true }).click();
	await expect.element(frame.getByText('Another reading example.', { exact: true })).toBeVisible();
	await page.viewport(390, 900);
	await expect.poll((): number => fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);
	expect(reading.getBoundingClientRect().width).toBeLessThan(390);
	expect(canvas.getBoundingClientRect().width).toBeLessThan(390);
});

test('width transitions gain space without padding consecutive wide blocks or narrow layouts', async (): Promise<void> => {
	const { document: fixture } = await openFixture('ui', '', 'widths.html');
	await expect
		.poll((): boolean => requiredElement(fixture, '#mixed-markdown').hasAttribute('prepared'))
		.toBe(true);
	const gap = (before: string, after: string): number =>
		requiredElement(fixture, after).getBoundingClientRect().top -
		requiredElement(fixture, before).getBoundingClientRect().bottom;
	expect(gap('#canvas-description', '#visual-section > ex-grid')).toBeGreaterThanOrEqual(44);
	expect(gap('#visual-section > ex-grid', '#width-code')).toBeLessThan(40);
	expect(gap('#mixed-markdown > h3', '#mixed-markdown .ex-table-scroll')).toBeGreaterThanOrEqual(
		44,
	);
	expect(
		gap('#mixed-markdown .ex-table-scroll', '#mixed-markdown .ex-table-scroll + h3'),
	).toBeGreaterThanOrEqual(44);
	await page.viewport(390, 900);
	await expect
		.poll((): number => gap('#canvas-description', '#visual-section > ex-grid'))
		.toBeLessThan(40);
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);
});

test('document headings and Reading prose share the left edge of the wider Canvas', async (): Promise<void> => {
	await page.viewport(1600, 1000);
	const { document: fixture, frame } = await openFixture('ui', '', 'widths.html');
	await expect
		.poll((): boolean => requiredElement(fixture, '#mixed-markdown').hasAttribute('prepared'))
		.toBe(true);
	await fixture.fonts.ready;
	const bounds = (selector: string): DOMRect =>
		requiredElement(fixture, selector).getBoundingClientRect();
	const view = fixture.defaultView;
	if (!view) throw new Error('Missing fixture window.');
	const proseStyle = view.getComputedStyle(requiredElement(fixture, '#ordinary-proof'));
	expect(proseStyle.fontFamily).toContain('Source Sans 3');
	expect(proseStyle.fontSize).toBe('18px');
	expect(proseStyle.fontWeight).toBe('400');
	expect(fixture.fonts.check('400 18px "Source Sans 3"')).toBe(true);
	expect(fixture.fonts.check('600 28px Archivo')).toBe(true);
	expect(view.getComputedStyle(requiredElement(fixture, '#reading-heading')).fontFamily).toContain(
		'Archivo',
	);
	await expect
		.poll((): number => fixture.querySelectorAll('#type-tree .ex-tree-label').length)
		.toBe(3);
	expect(
		[...fixture.querySelectorAll('#type-tree .ex-tree-label')].map(
			(label): string => view.getComputedStyle(label).fontWeight,
		),
	).toEqual(['600', '500', '400']);
	for (const selector of ['#reading-heading', '#canvas-heading']) {
		const divider = view.getComputedStyle(requiredElement(fixture, selector), '::before');
		expect(Number.parseFloat(divider.width)).toBeCloseTo(760, 0);
	}
	expect(bounds('#reading-divider').width).toBeCloseTo(760, 0);
	const canvas = bounds('#width-canvas');
	for (const selector of [
		'#reading-title',
		'#lead-proof',
		'#reading-heading',
		'#ordinary-proof',
		'#lede-proof',
		'#reading-section',
		'#mixed-markdown > p',
		'#canvas-heading',
		'#canvas-description',
		'#mixed-markdown > h3',
		'#tabs-heading',
		'#nested-reading',
	]) {
		const block = bounds(selector);
		expect(block.width).toBeCloseTo(760, 0);
		expect(Math.abs(block.left - canvas.left)).toBeLessThan(1);
	}
	for (const selector of [
		'#visual-section',
		'#width-code',
		'#mixed-markdown .ex-table-scroll',
		'#mixed-markdown > p:has(> img)',
		'#mixed-markdown > h3 + pre',
	]) {
		expect(Math.abs(bounds(selector).width - canvas.width)).toBeLessThan(1);
		expect(Math.abs(bounds(selector).left - canvas.left)).toBeLessThan(1);
	}
	expect(Math.abs(bounds('#reading-heading').left - bounds('#ordinary-proof').left)).toBeLessThan(
		1,
	);
	expect(
		Math.abs(bounds('#canvas-heading').left - bounds('#canvas-description').left),
	).toBeLessThan(1);
	expect(
		Math.abs(bounds('#mixed-markdown > h3').left - bounds('#mixed-markdown > p').left),
	).toBeLessThan(1);
	expect(bounds('#mixed-markdown .ex-table-scroll').width).toBeGreaterThan(
		bounds('#mixed-markdown > p').width + 200,
	);
	expect(bounds('#nested-proof').width).toBeLessThan(760);
	const nestedCard = requiredElement(fixture, '#nested-proof').closest('ex-card');
	if (!nestedCard) throw new Error('Missing nested card.');
	expect(bounds('#nested-proof').left).toBeGreaterThan(nestedCard.getBoundingClientRect().left);
	expect(bounds('#nested-proof').right).toBeLessThan(nestedCard.getBoundingClientRect().right);
	const originalCode = requiredElement(fixture, '#width-code');
	const local = fixtureLocator(frame, originalCode);
	await userEvent.hover(local);
	await local.getByRole('button', { name: 'Open Canvas code in a sidebar', exact: true }).click();
	await expect
		.element(frame.getByRole('complementary', { name: 'Canvas code', exact: true }))
		.toBeVisible();
	await expect
		.poll((): number => Math.abs(bounds('#ordinary-proof').left - bounds('#width-canvas').left))
		.toBeLessThan(1);
	await page.viewport(390, 900);
	await expect.poll((): number => fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);
	await expect
		.element(frame.getByRole('dialog', { name: 'Canvas code', exact: true }))
		.toBeVisible();
	expect(bounds('.ex-inspect-dialog[data-mode="sidebar"]').width).toBeGreaterThanOrEqual(389);
	expect(bounds('.ex-inspect-dialog[data-mode="sidebar"]').width).toBeLessThanOrEqual(391);
	expect(fixture.activeElement?.getAttribute('aria-label')).toBe('Close');
	await page.viewport(1600, 1000);
	await expect
		.element(frame.getByRole('complementary', { name: 'Canvas code', exact: true }))
		.toBeVisible();
	expect(fixture.querySelector('dialog[open]')).toBeNull();
	expect(fixture.activeElement?.getAttribute('aria-label')).toBe('Close');
	await frame
		.getByRole('complementary', { name: 'Canvas code', exact: true })
		.getByRole('button', { name: 'Close', exact: true })
		.click();
	expect(requiredElement(fixture, '#width-code')).toBe(originalCode);
	expect(fixture.activeElement?.getAttribute('aria-label')).toBe('Open Canvas code in a sidebar');
	await page.viewport(390, 900);
	await expect.poll((): number => fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);
});

test('authoring issues reach agents without covering the reader page', async (): Promise<void> => {
	const { document: fixture } = await openFixture('ui', '', 'widths.html');
	const probe = fixture.createElement('ex-card');
	probe.setAttribute('tone', 'not-a-tone');
	probe.textContent = 'Issue probe';
	requiredElement(fixture, 'ex-document').append(probe);
	await expect
		.poll((): number => Number(fixture.documentElement.dataset['exIssues'] ?? '0'))
		.toBeGreaterThan(0);
	await new Promise((resolve): void => {
		requestAnimationFrame(resolve);
	});
	expect(fixture.querySelector('.ex-issues')).toBeNull();
	expect(fixture.documentElement.hasAttribute('data-ex-check')).toBe(false);
	expect(fixture.defaultView?.getComputedStyle(probe).outlineStyle).toBe('none');
});

test('?ex-check lists authoring issues on the page for the author', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui', '?ex-check', 'widths.html');
	const probe = fixture.createElement('ex-card');
	probe.setAttribute('tone', 'not-a-tone');
	probe.textContent = 'Issue probe';
	requiredElement(fixture, 'ex-document').append(probe);
	await expect
		.element(frame.getByRole('status', { name: 'Authoring issues', exact: true }))
		.toBeVisible();
	expect(fixture.documentElement.hasAttribute('data-ex-check')).toBe(true);
	expect(fixture.defaultView?.getComputedStyle(probe).outlineStyle).not.toBe('none');
});

test('phone headings keep their order and toolbar controls clear an open drawer', async (): Promise<void> => {
	await page.viewport(1600, 1000);
	const { document: fixture, frame } = await openFixture('ui', '', 'widths.html');
	await expect
		.poll((): boolean => requiredElement(fixture, '#mixed-markdown').hasAttribute('prepared'))
		.toBe(true);
	const view = fixture.defaultView;
	if (!view) throw new Error('Missing fixture window.');
	const fontSize = (selector: string): number =>
		Number.parseFloat(view.getComputedStyle(requiredElement(fixture, selector)).fontSize);
	const originalCode = requiredElement(fixture, '#width-code');
	const local = fixtureLocator(frame, originalCode);
	await userEvent.hover(local);
	await local.getByRole('button', { name: 'Open Canvas code in a sidebar', exact: true }).click();
	await page.viewport(390, 900);
	await expect
		.poll((): number => fontSize('#reading-heading'))
		.toBeLessThan(fontSize('#reading-title'));
	await expect
		.element(frame.getByRole('dialog', { name: 'Canvas code', exact: true }))
		.toBeVisible();
	const sheet = requiredElement(fixture, '.ex-inspect-dialog[data-mode="sidebar"]');
	await expect.poll((): number => sheet.getBoundingClientRect().right).toBeLessThanOrEqual(391);
	const sheetBounds = sheet.getBoundingClientRect();
	expect(sheetBounds.width).toBeGreaterThanOrEqual(389);
	expect(sheetBounds.right).toBeLessThanOrEqual(391);
	expect(sheetBounds.left).toBeGreaterThanOrEqual(0);
	expect(sheet.textContent).toContain("export const sectionWidth = 'canvas';");
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);
	expect(requiredElement(fixture, '.ex-drawer').getBoundingClientRect().width).toBe(0);
	// The native phone sheet replaces the desktop drawer and hides the underlying reader controls.
	for (const selector of ['.ex-search-trigger', '.ex-theme-toggle']) {
		expect(requiredElement(fixture, selector).getBoundingClientRect().width).toBe(0);
	}
	await frame
		.getByRole('dialog', { name: 'Canvas code', exact: true })
		.getByRole('button', { name: 'Close', exact: true })
		.click();
	await expect.poll((): Element | null => fixture.querySelector('dialog[open]')).toBeNull();
	expect(requiredElement(fixture, '#width-code')).toBe(originalCode);
	await expect
		.poll((): string | null => fixture.activeElement?.getAttribute('aria-label') ?? null)
		.toBe('Expand Canvas code');
	await expect
		.element(local.getByRole('button', { name: 'Expand Canvas code', exact: true }))
		.toBeVisible();
	for (const selector of ['.ex-search-trigger', '.ex-theme-toggle']) {
		const control = requiredElement(fixture, selector).getBoundingClientRect();
		expect(control.width).toBeGreaterThan(0);
		expect(control.height).toBeGreaterThan(0);
		expect(control.left).toBeGreaterThanOrEqual(0);
		expect(control.right).toBeLessThanOrEqual(391);
		expect(control.top).toBeGreaterThanOrEqual(0);
		expect(control.bottom).toBeLessThanOrEqual(900);
	}
});

test('a failed gallery explains the missing content without a developer panel', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui', '', 'widths.html');
	const gallery = fixture.createElement('ex-gallery');
	gallery.innerHTML = '<figure><figcaption>Unavailable capture</figcaption></figure>';
	requiredElement(fixture, 'ex-document').append(gallery);
	await expect
		.element(fixtureLocator(frame, gallery).getByRole('status'))
		.toHaveTextContent('Gallery could not load.');
	expect(gallery.hasAttribute('aria-busy')).toBe(false);
	expect(Number(fixture.documentElement.dataset['exIssues'] ?? '0')).toBeGreaterThan(0);
	expect(fixture.querySelector('.ex-issues')).toBeNull();
});

test.each([1400, 390])(
	'project overview renders one checked source and follows its links at %ipx',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('ui', '', 'project-overview.html');
		const owner = requiredElement(fixture, 'ex-project-overview');
		const overview = fixtureLocator(frame, owner);
		await expect.element(overview.getByText('1/2', { exact: true })).toBeVisible();
		expect(owner.querySelectorAll('ex-card')).toHaveLength(2);
		const deliveryTrigger = overview.getByRole('button', {
			name: 'Open details for DEL-01 · Save the completed result',
		});
		await deliveryTrigger.click();
		const delivery = frame.getByRole(width === 390 ? 'dialog' : 'complementary', {
			name: 'DEL-01 · Save the completed result',
			exact: true,
		});
		await expect
			.element(delivery.getByRole('heading', { name: 'Implementation tasks' }))
			.toBeVisible();
		await expect.element(delivery.getByText(/Persist the completed result/)).toBeVisible();
		await expect.element(delivery.getByText('Done', { exact: true }).last()).toBeVisible();
		await delivery.getByRole('button', { name: 'Close', exact: true }).click();
		await expect.element(deliveryTrigger).toHaveFocus();
		const tables = owner.querySelectorAll('table');
		expect(
			[...tables].map((table) =>
				[...table.querySelectorAll('th')].map((header) => header.textContent),
			),
		).toEqual([['Document'], ['Status', 'Decision'], ['Date', 'Work log']]);
		const decisions = requiredElement(owner, 'table:has(a[href$="#D61"])');
		const statusCells = [...decisions.querySelectorAll('tbody td:first-child')];
		expect(statusCells.map((cell) => cell.textContent)).toEqual(['', '']);
		expect(
			statusCells.map((cell) => cell.querySelector('button')?.getAttribute('aria-label')),
		).toEqual(['Explain Open', 'Explain Needs review']);
		expect(statusCells.map((cell) => cell.querySelector('.ex-tone-icon')?.className)).toEqual([
			'ph ph-question ex-tone-icon',
			'ph ph-info ex-tone-icon',
		]);
		await overview.getByRole('button', { name: 'Explain Open' }).click();
		await expect
			.poll(() => fixture.querySelector('[role="tooltip"]:popover-open')?.textContent)
			.toBe('Waiting for you to decide.');
		await userEvent.keyboard('{Escape}');
		await overview.getByRole('button', { name: 'Explain Needs review' }).click();
		await expect
			.poll(() => fixture.querySelector('[role="tooltip"]:popover-open')?.textContent)
			.toContain('Work can proceed');
		await userEvent.keyboard('{Escape}');
		const time = requiredElement(owner, 'table time');
		expect(time.getAttribute('datetime')).toBe('2026-11-26');
		const later = overview.getByText('Later deliverables (1)', { exact: true });
		await later.click();
		await expect.element(overview.getByText('DEL-03 · Export a handoff receipt')).toBeVisible();
		const openDecision = overview.getByRole('link', {
			name: 'initiative/D61 · When should the handoff expire?',
		});
		await expect.element(openDecision).toBeVisible();
		const decision = overview.getByRole('link', {
			name: 'initiative/D60 · Save before reporting completion',
		});
		await expect.element(decision).toBeVisible();
		await expect
			.element(overview.getByText('Save the result before returning success.'))
			.toBeVisible();
		await decision.click();
		await expect.poll((): string | undefined => fixture.defaultView?.location.hash).toBe('#D60');
		await overview.getByRole('link', { name: 'All decisions' }).click();
		await expect
			.poll((): string | undefined => fixture.defaultView?.location.hash)
			.toBe('#all-decisions');
		await overview.getByRole('link', { name: 'Reviewed the handoff' }).click();
		await expect
			.poll((): string | undefined => fixture.defaultView?.location.hash)
			.toBe('#work-log');
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		expect(decisions.getBoundingClientRect().width).toBeCloseTo(
			requiredElement(owner, 'section:has(table[data-width="canvas"])').getBoundingClientRect()
				.width,
			0,
		);
		expect(decisions.getBoundingClientRect().right).toBeLessThanOrEqual(width);
		for (const theme of ['light', 'dark']) {
			fixture.documentElement.dataset['theme'] = theme;
			decisions.closest('section')?.scrollIntoView({ block: 'center', behavior: 'instant' });
			// oxlint-disable-next-line no-await-in-loop -- capture each theme after applying it.
			await page.screenshot({
				path: browserScreenshotPath(`project-overview-${width}-${theme}.png`),
			});
		}
	},
);

test.each([1600, 390])(
	'a long work-log outline wraps complete labels and only scrolls vertically at %i px',
	async (width): Promise<void> => {
		await page.viewport(width, 760);
		const { document: fixture, frame } = await openFixture('ui', '', 'outline-scroll.html');
		await frame.getByRole('button', { name: 'Browse pages: Long work-log outline' }).click();
		const menu = requiredElement(fixture, 'ex-page-menu:popover-open');
		const buttonBounds = requiredElement(fixture, '.ex-pages-trigger').getBoundingClientRect();
		const menuBounds = menu.getBoundingClientRect();
		expect(menuBounds.left).toBeCloseTo(buttonBounds.left, 0);
		expect(menuBounds.top - buttonBounds.bottom).toBeGreaterThanOrEqual(0);
		expect(menuBounds.top - buttonBounds.bottom).toBeLessThanOrEqual(12);
		expect(menuBounds.right).toBeLessThanOrEqual(fixture.documentElement.clientWidth);
		expect(menu.scrollWidth).toBeLessThanOrEqual(menu.clientWidth);
		const currentPage = requiredElement(menu, 'a[aria-current="page"]');
		expect(currentPage.textContent).toBe('Long work-log outline');
		expect(fixture.defaultView?.getComputedStyle(currentPage).textDecorationLine).toBe('none');
		const sibling = frame.getByRole('link', { name: 'Rich content spacing', exact: true });
		await expect.element(sibling).toBeVisible();
		await userEvent.keyboard('{Escape}p');
		await expect.poll(() => menu.matches(':popover-open')).toBe(true);
		expect(menu.getBoundingClientRect().left).toBeCloseTo(buttonBounds.left, 0);
		expect(menu.scrollWidth).toBeLessThanOrEqual(menu.clientWidth);
		await userEvent.keyboard('{Escape}');
		expect(fixture.querySelector('.ex-document-breadcrumbs')).toBeNull();
		if (width < 1440)
			await frame.getByRole('button', { name: 'Browse page headings', exact: true }).click();
		const panel = requiredElement(fixture, '.ex-heading-panel');
		const outline = requiredElement(panel, '.ex-heading-outline');
		const longLabel = requiredElement(outline, 'a[href="#long-identifier"]');
		const text = requiredElement(longLabel, 'span');
		const range = fixture.createRange();
		range.selectNodeContents(text);
		expect(outline.querySelectorAll('a')).toHaveLength(60);
		for (const scrollport of [panel, outline]) {
			expect(scrollport.scrollWidth).toBeLessThanOrEqual(scrollport.clientWidth);
		}
		expect(
			Math.max(
				panel.scrollHeight - panel.clientHeight,
				outline.scrollHeight - outline.clientHeight,
			),
		).toBeGreaterThan(0);
		const rowBounds = longLabel.getBoundingClientRect();
		expect(range.getClientRects().length).toBeGreaterThan(1);
		expect([...range.getClientRects()].every((line) => line.right <= rowBounds.right)).toBe(true);
		await fixtureLocator(frame, requiredElement(outline, 'a[href="#last-handoff"]')).click();
		await expect.poll(() => fixture.location.hash).toBe('#last-handoff');
	},
);
