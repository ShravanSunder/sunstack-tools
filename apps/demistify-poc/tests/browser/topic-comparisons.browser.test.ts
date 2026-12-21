import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { browserScreenshotPath, writeBrowserEvidence } from './browser-evidence.ts';
import { fixtureLocator, openFixture, requiredElement } from './fixture-page.ts';

afterEach(async (): Promise<void> => {
	document.body.replaceChildren();
	await page.viewport(1600, 1000);
});

const file = 'topic-comparisons.html';

type FixtureFrame = Awaited<ReturnType<typeof openFixture>>['frame'];

function texts(root: ParentNode, selector: string): string[] {
	return [...root.querySelectorAll(selector)].map((element): string =>
		(element.textContent ?? '').trim(),
	);
}

/** A rectangle's position and size, for evidence JSON. */
function rectFields(
	rect: DOMRectReadOnly,
): Readonly<Record<'left' | 'top' | 'width' | 'height', number>> {
	return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function cell(fixture: Document, alternative: string, topic: string): Element {
	return requiredElement(fixture, `#${alternative} > [data-compare-row="${topic}"]`);
}

/** Waits until every diagram in the comparison is prepared and laid out with visible nodes. */
async function renderedDiagrams(fixture: Document, owner: string, count: number): Promise<void> {
	// Diagrams render lazily near the viewport.
	requiredElement(fixture, `#${owner}`).scrollIntoView({ block: 'start', behavior: 'instant' });
	await expect
		.poll(
			(): number =>
				[...fixture.querySelectorAll(`#${owner} ex-mermaid[prepared] > svg`)].filter(
					(svg): boolean =>
						svg.querySelector('g.node') !== null && svg.getBoundingClientRect().height > 100,
				).length,
			{ timeout: 10_000 },
		)
		.toBe(count);
}

const examples = [
	{ owner: 'lookup-owner', alternatives: ['transport-owned', 'registry-owned'] },
	{ owner: 'retry-policy', alternatives: ['fixed-retry', 'backoff-retry', 'queue-retry'] },
] as const;

/** Presses one key in the focused scroll region until its horizontal position stops changing. */
async function scrollWithKey(viewport: Element, key: 'ArrowRight' | 'ArrowLeft'): Promise<void> {
	for (let press = 0; press < 80; press += 1) {
		const before = viewport.scrollLeft;
		// oxlint-disable-next-line no-await-in-loop -- each key press depends on the previous scroll.
		await userEvent.keyboard(`{${key}}`);
		// oxlint-disable-next-line no-await-in-loop -- smooth scrolling settles between presses.
		await new Promise((resolve): void => {
			setTimeout(resolve, 60);
		});
		if (viewport.scrollLeft === before) return;
	}
}

/** One example at one width and theme: frames, containment, keyboard reach and body ownership. */
async function observeExample(
	fixture: Document,
	frame: FixtureFrame,
	width: 1600 | 390,
	theme: 'light' | 'dark',
	{ owner: ownerId, alternatives }: (typeof examples)[number],
): Promise<void> {
	const owner = requiredElement(fixture, `#${ownerId}`);
	const viewport = requiredElement(owner, '.ex-comparison-viewport');
	const parents = alternatives.map((alternative) => ({
		alternative,
		body: cell(fixture, alternative, 'costs'),
	}));
	// At 390 px only the first two columns start inside the local scroller; a diagram in a column
	// scrolled out of view renders lazily when the reader scrolls to it.
	await renderedDiagrams(fixture, ownerId, width === 390 ? 2 : alternatives.length);
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
	await page.screenshot({
		path: browserScreenshotPath(`topics-${ownerId}-${width}-${theme}-first-row.png`),
	});
	const costsLabel = owner.querySelectorAll('.ex-comparison-topic')[2];
	expect(costsLabel?.textContent).toBe('Costs and who pays');
	costsLabel?.scrollIntoView({ block: 'start', behavior: 'instant' });
	await page.screenshot({
		path: browserScreenshotPath(`topics-${ownerId}-${width}-${theme}-costs-row.png`),
	});
	if (width === 390) {
		expect(viewport.scrollWidth).toBeGreaterThan(viewport.clientWidth);
		owner.scrollIntoView({ block: 'start', behavior: 'instant' });
		await fixtureLocator(frame, requiredElement(owner, '.ex-comparison-header')).click();
		expect(fixture.activeElement).toBe(viewport);
		await scrollWithKey(viewport, 'ArrowRight');
		await renderedDiagrams(fixture, ownerId, alternatives.length);
		const region = viewport.getBoundingClientRect();
		const last = [...owner.querySelectorAll('.ex-comparison-header')].at(-1);
		if (!last) throw new Error('Missing last column header.');
		expect(last.getBoundingClientRect().right).toBeLessThanOrEqual(region.right + 1);
		expect(last.getBoundingClientRect().left).toBeGreaterThanOrEqual(region.left - 1);
		await page.screenshot({
			path: browserScreenshotPath(`topics-${ownerId}-${width}-${theme}-last-column.png`),
		});
		await scrollWithKey(viewport, 'ArrowLeft');
		expect(viewport.scrollLeft).toBe(0);
	}
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
	for (const { alternative, body } of parents) {
		expect(body.parentElement?.id).toBe(alternative);
		expect(cell(fixture, alternative, 'costs')).toBe(body);
	}
}

test.each([
	[1600, 'light'],
	[1600, 'dark'],
	[390, 'light'],
	[390, 'dark'],
] as const)(
	'topic comparisons stay contained and readable at %i CSS px in %s',
	async (width, theme): Promise<void> => {
		await page.viewport(width, 900);
		const { document: fixture, frame } = await openFixture('ui', '', file);
		fixture.documentElement.dataset['theme'] = theme;
		const [twoOptions, threeOptions] = examples;
		await observeExample(fixture, frame, width, theme, twoOptions);
		await observeExample(fixture, frame, width, theme, threeOptions);
		const owner = requiredElement(fixture, '#lookup-owner');
		const input = requiredElement(fixture, '#transport-note');
		await fixtureLocator(frame, input).fill(`Edited at ${width} ${theme}`);
		owner.scrollIntoView({ block: 'start', behavior: 'instant' });
		await fixtureLocator(frame, owner).hover();
		await frame
			.getByRole('button', { name: 'Expand Session lookup ownership', exact: true })
			.click();
		const dialog = frame.getByRole('dialog', { name: 'Session lookup ownership', exact: true });
		await expect.element(dialog).toBeVisible();
		await expect.element(dialog.getByText('Change to the model', { exact: true })).toBeVisible();
		await page.screenshot({
			path: browserScreenshotPath(`topics-lookup-owner-${width}-${theme}-fullscreen.png`),
		});
		await userEvent.keyboard('{Escape}');
		await expect.element(dialog).not.toBeInTheDocument();
		expect(requiredElement(fixture, '#transport-note')).toBe(input);
		await expect.element(fixtureLocator(frame, input)).toHaveValue(`Edited at ${width} ${theme}`);
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
	},
);

test.each(['light', 'dark'] as const)(
	'at 390 CSS px in %s the diagram scroll hint stays clear of the Markdown source button',
	async (theme): Promise<void> => {
		await page.viewport(390, 900);
		const { document: fixture } = await openFixture('ui', '', file);
		fixture.documentElement.dataset['theme'] = theme;
		await renderedDiagrams(fixture, 'retry-policy', 2);
		const markdown = requiredElement(cell(fixture, 'fixed-retry', 'change'), 'ex-markdown');
		const compactDiagram = requiredElement(markdown, ':scope > ex-mermaid:first-child');
		// At 1x max scale the compact 214px diagram fits the 390px column without horizontal overflow.
		expect(compactDiagram.scrollWidth).toBeLessThanOrEqual(compactDiagram.clientWidth + 1);
		expect(compactDiagram.querySelector(':scope > .ex-diagram-scroll-hint')).toBeNull();
		// A genuinely wide diagram inside ex-markdown still shows its scroll hint clear of the source button.
		const wideMarkdown = fixture.createElement('ex-markdown');
		const wideScript = fixture.createElement('script');
		wideScript.type = 'text/markdown';
		wideScript.textContent = [
			'```mermaid',
			'flowchart LR',
			'  Send["Send webhook"] --> Retry["Wait fixed interval"] --> DeadLetter["Dead-letter queue"] --> Replay["Manual replay"]',
			'```',
		].join('\n');
		wideMarkdown.append(wideScript);
		markdown.before(wideMarkdown);
		wideMarkdown.scrollIntoView({ block: 'center', behavior: 'instant' });
		await expect
			.poll(
				(): boolean => wideMarkdown.querySelector(':scope > ex-mermaid[prepared] > svg') !== null,
			)
			.toBe(true);
		const diagram = requiredElement(wideMarkdown, ':scope > ex-mermaid:first-child');
		await expect
			.poll((): boolean => diagram.querySelector(':scope > .ex-diagram-scroll-hint') !== null)
			.toBe(true);
		const hint = requiredElement(diagram, ':scope > .ex-diagram-scroll-hint');
		const button = requiredElement(
			wideMarkdown,
			':scope > .ex-inspect-controls [data-markdown-source]',
		).getBoundingClientRect();
		const range = fixture.createRange();
		range.selectNodeContents(hint);
		const lines = [...range.getClientRects()].filter((line): boolean => line.width > 0);
		expect(lines.length).toBeGreaterThan(0);
		for (const line of lines) {
			const overlapWidth = Math.min(line.right, button.right) - Math.max(line.left, button.left);
			const overlapHeight = Math.min(line.bottom, button.bottom) - Math.max(line.top, button.top);
			expect(overlapWidth > 0 && overlapHeight > 0).toBe(false);
		}
		// The diagram keeps its own sideways scroll to reach its far endpoint.
		expect(diagram.scrollWidth).toBeGreaterThan(diagram.clientWidth);
		diagram.scrollLeft = diagram.scrollWidth;
		expect(diagram.scrollLeft).toBeGreaterThan(0);
		diagram.scrollLeft = 0;
		await page.screenshot({
			path: browserScreenshotPath(`topics-retry-policy-390-${theme}-scroll-hint.png`),
		});
	},
);

test('an authored heading in a topic body keeps document typography', async (): Promise<void> => {
	const { document: fixture } = await openFixture('ui', '', file);
	const owner = requiredElement(fixture, '#retry-policy');
	await expect.poll((): boolean => owner.hasAttribute('prepared')).toBe(true);
	const heading = requiredElement(fixture, '#replay-control');
	expect(heading.parentElement?.classList.contains('ex-comparison-cell')).toBe(true);
	expect(heading).toBe(heading.parentElement?.firstElementChild);
	const view = fixture.defaultView;
	if (!view) throw new Error('Missing fixture window.');
	const style = view.getComputedStyle(heading);
	const paragraph = view.getComputedStyle(requiredElement(heading.parentElement ?? owner, 'p'));
	// The legacy topic-label style would uppercase it at a size below the body text.
	expect(style.textTransform).toBe('none');
	expect(Number.parseFloat(style.fontSize)).toBeGreaterThan(Number.parseFloat(paragraph.fontSize));
});

test('two alternatives share topic label rows while each body stays in its own alternative', async (): Promise<void> => {
	const { document: fixture } = await openFixture('ui', '', file);
	const owner = requiredElement(fixture, '#lookup-owner');
	await expect.poll((): boolean => owner.hasAttribute('prepared')).toBe(true);
	expect(texts(owner, '.ex-comparison-header')).toEqual([
		'ATransport keeps the lookup',
		'BRegistry keeps the lookup',
	]);
	expect(texts(owner, '.ex-comparison-header > ex-badge')).toEqual(['A', 'B']);
	expect(texts(owner, '.ex-comparison-topic')).toEqual([
		'Change to the model',
		'Gains',
		'Costs and who pays',
		'Load-bearing assumption and falsifier',
	]);
	expect(owner.querySelectorAll('.ex-comparison-topic > .ph-git-branch')).toHaveLength(1);
	await renderedDiagrams(fixture, 'lookup-owner', 2);
	// The registry authored its falsifier first; the topic list still owns the row order.
	const labels = [...owner.querySelectorAll('.ex-comparison-topic')];
	for (const [index, topic] of ['change', 'gains', 'costs', 'falsifier'].entries()) {
		const left = cell(fixture, 'transport-owned', topic);
		const right = cell(fixture, 'registry-owned', topic);
		expect(left.parentElement?.id).toBe('transport-owned');
		expect(right.parentElement?.id).toBe('registry-owned');
		expect(
			Math.abs(left.getBoundingClientRect().top - right.getBoundingClientRect().top),
		).toBeLessThan(1);
		const label = labels[index]?.getBoundingClientRect();
		if (!label) throw new Error('Missing topic label.');
		expect(label.bottom).toBeLessThanOrEqual(left.getBoundingClientRect().top);
		expect(label.width).toBeGreaterThan(
			right.getBoundingClientRect().right - left.getBoundingClientRect().left - 2,
		);
	}
	// Markdown bodies remain ordinary body text, without generated headings.
	expect(owner.querySelectorAll('.ex-comparison-cell h3, .ex-comparison-cell h4')).toHaveLength(0);
	expect(fixture.documentElement.dataset['exIssues']).toBeUndefined();
});

test('three alternatives keep authored badges, an iconless topic and nested tabs', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui', '', file);
	const owner = requiredElement(fixture, '#retry-policy');
	await expect.poll((): boolean => owner.hasAttribute('prepared')).toBe(true);
	expect(texts(owner, '.ex-comparison-header > ex-badge')).toEqual(['R1', 'R2', 'R3']);
	expect(owner.querySelectorAll('.ex-comparison-topic')[3]?.querySelector('.ph')).toBeNull();
	await renderedDiagrams(fixture, 'retry-policy', 3);
	const tops = ['fixed-retry', 'backoff-retry', 'queue-retry'].map(
		(alternative): number => cell(fixture, alternative, 'costs').getBoundingClientRect().top,
	);
	expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);
	const tabs = fixtureLocator(frame, requiredElement(fixture, '#queue-views'));
	await tabs.getByRole('tab', { name: 'Sender', exact: true }).click();
	await expect.element(tabs.getByText('Senders never replay by hand.')).toBeVisible();
});

test('a narrow page keeps its width while the comparison scrolls sideways locally', async (): Promise<void> => {
	await page.viewport(390, 900);
	const { document: fixture } = await openFixture('ui', '', file);
	const owner = requiredElement(fixture, '#retry-policy');
	await expect.poll((): boolean => owner.hasAttribute('prepared')).toBe(true);
	await renderedDiagrams(fixture, 'retry-policy', 2);
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(390);
	const viewport = requiredElement(owner, '.ex-comparison-viewport');
	expect(viewport.scrollWidth).toBeGreaterThan(viewport.clientWidth);
	viewport.scrollLeft = viewport.scrollWidth;
	// The last column's diagram renders once it is scrolled into view.
	await renderedDiagrams(fixture, 'retry-policy', 3);
	expect(viewport.scrollLeft).toBeGreaterThan(0);
	const last = cell(fixture, 'queue-retry', 'costs').getBoundingClientRect();
	const frame = viewport.getBoundingClientRect();
	expect(last.right).toBeLessThanOrEqual(frame.right + 1);
	expect(last.left).toBeGreaterThanOrEqual(frame.left - 1);
});

test('fullscreen borrows the live bodies and returns them without duplicating labels or badges', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui', '', file);
	const owner = requiredElement(fixture, '#lookup-owner');
	const input = requiredElement(fixture, '#transport-note');
	const source = requiredElement(owner, ':scope > script[data-compare-topics]');
	const authored = source.textContent;
	await fixtureLocator(frame, input).fill('Edited before fullscreen');
	owner.scrollIntoView({ block: 'start' });
	await fixtureLocator(frame, owner).hover();
	await frame.getByRole('button', { name: 'Expand Session lookup ownership', exact: true }).click();
	const dialog = frame.getByRole('dialog', { name: 'Session lookup ownership', exact: true });
	await expect.element(dialog).toBeVisible();
	await expect
		.element(dialog.getByLabelText('Reviewer note', { exact: true }))
		.toHaveValue('Edited before fullscreen');
	await expect.element(dialog.getByText('Gains', { exact: true })).toBeVisible();
	await userEvent.keyboard('{Escape}');
	expect(requiredElement(fixture, '#transport-note')).toBe(input);
	expect(requiredElement(owner, ':scope > script[data-compare-topics]')).toBe(source);
	expect(source.textContent).toBe(authored);
	expect(owner.querySelectorAll('.ex-comparison-topic')).toHaveLength(4);
	expect(owner.querySelectorAll('.ex-comparison-header')).toHaveLength(2);
	expect(owner.querySelectorAll('.ex-comparison-header ex-badge')).toHaveLength(2);
});

// Narrow pages offer no sidebar control; the layout suite and the 390px fullscreen frames cover them.
test.each(['light', 'dark'] as const)(
	'the sidebar gets an independent copy with its topic metadata, and reconnecting adds nothing at 1600 CSS px in %s',
	async (theme): Promise<void> => {
		const width = 1600;
		await page.viewport(width, 900);
		const { document: fixture, frame } = await openFixture('ui', '', file);
		fixture.documentElement.dataset['theme'] = theme;
		const owner = requiredElement(fixture, '#lookup-owner');
		const input = requiredElement(fixture, '#transport-note');
		await fixtureLocator(frame, input).fill('Main note');
		owner.scrollIntoView({ block: 'start' });
		await fixtureLocator(frame, owner).hover();
		await frame
			.getByRole('button', { name: 'Open Session lookup ownership in a sidebar', exact: true })
			.click();
		const drawer = frame.getByRole('complementary', {
			name: 'Session lookup ownership',
			exact: true,
		});
		await expect.element(drawer).toBeVisible();
		const copy = fixture
			.querySelector('[data-inspector-copy] .ex-comparison-canvas[data-view="topics"]')
			?.closest('ex-compare');
		if (!copy) throw new Error('Missing sidebar comparison copy.');
		expect(copy).not.toBe(owner);
		expect(copy.querySelector(':scope > script[data-compare-topics]')?.textContent).toBe(
			requiredElement(owner, ':scope > script[data-compare-topics]').textContent,
		);
		expect(texts(copy, '.ex-comparison-topic')).toEqual(texts(owner, '.ex-comparison-topic'));
		expect(texts(copy, '.ex-comparison-header > ex-badge')).toEqual(['A', 'B']);
		await drawer.getByLabelText('Reviewer note', { exact: true }).fill('Copy note');
		await expect.element(fixtureLocator(frame, input)).toHaveValue('Main note');
		await page.screenshot({ path: browserScreenshotPath(`topics-sidebar-${width}-${theme}.png`) });
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width);
		// Diagram engines repeat their own SVG marker ids; authored and generated element ids stay unique.
		const ids = [...fixture.querySelectorAll('[id]:not(svg *)')].map(
			(element): string => element.id,
		);
		expect(ids.filter((id, index): boolean => ids.indexOf(id) !== index)).toEqual([]);
		await userEvent.keyboard('{Escape}');
		const parent = owner.parentElement;
		if (!parent) throw new Error('Missing comparison parent.');
		parent.append(owner);
		expect(owner.querySelectorAll('.ex-comparison-topic')).toHaveLength(4);
		expect(owner.querySelectorAll('.ex-comparison-header')).toHaveLength(2);
		expect(owner.querySelectorAll(':scope > .ex-inspect-controls')).toHaveLength(1);
		expect(requiredElement(fixture, '#transport-note')).toBe(input);
	},
);

test('a cold fragment inside a nested disclosure reveals that body in place', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('ui', '#registry-proof-detail', file);
	await expect
		.element(frame.getByText('Sessions outlive their transports.', { exact: false }))
		.toBeVisible();
	expect(requiredElement(fixture, '#registry-proof').hasAttribute('open')).toBe(true);
	expect(requiredElement(fixture, '#registry-proof').closest('section[id]')?.id).toBe(
		'registry-owned',
	);
});

test('an invalid topic comparison reports its issue and keeps every supplied body readable', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'ui',
		'',
		'topic-comparisons-invalid.html',
	);
	const owner = requiredElement(fixture, '#incomplete');
	await expect.poll((): boolean => owner.hasAttribute('prepared')).toBe(true);
	expect(Number(fixture.documentElement.dataset['exIssues'])).toBeGreaterThanOrEqual(1);
	expect(requiredElement(fixture, '#second-option').classList.contains('ex-issue-target')).toBe(
		true,
	);
	expect(owner.querySelector('.ex-comparison-canvas[data-view="topics"]')).toBeNull();
	expect(owner.querySelector(':scope > script[data-compare-topics]')).not.toBeNull();
	await expect.element(frame.getByText('The transport owns it.', { exact: true })).toBeVisible();
	await expect.element(frame.getByText('The registry owns it.', { exact: true })).toBeVisible();
});

test('an invalid topic comparison under choose shows every alternative and reports each unnamed one', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'ui',
		'?ex-check',
		'topic-comparisons-invalid.html',
	);
	const owner = requiredElement(fixture, '#unnamed-alternatives');
	await expect.poll((): boolean => owner.hasAttribute('prepared')).toBe(true);
	// Every alternative stays visible in ordinary columns: no pair selector, no hidden alternative.
	expect(owner.querySelector('.ex-comparison-choice')).toBeNull();
	expect(owner.hasAttribute('selected')).toBe(false);
	const alternatives = [...owner.querySelectorAll<HTMLElement>('.ex-comparison-option')];
	expect(
		alternatives.map((alternative): string => alternative.getAttribute('label') ?? ''),
	).toEqual(['Alpha', 'Beta', 'Gamma']);
	expect(alternatives.filter((alternative): boolean => alternative.hidden !== false)).toEqual([]);
	await Promise.all(
		['Alpha owner body.', 'Beta owner body.', 'Gamma owner body.', 'Gamma expiry body.'].map(
			(body): Promise<void> => expect.element(frame.getByText(body, { exact: true })).toBeVisible(),
		),
	);
	// Loose owner text is rejected but stays readable where it was authored. It is a bare text node in
	// the owner, so its rendered range, not an element locator, is what proves it is painted.
	const looseText = [...owner.childNodes].find(
		(node): boolean => (node.textContent ?? '').trim() === 'Loose owner note stays readable.',
	);
	if (!looseText) throw new Error('Loose owner text was moved or removed.');
	const view = fixture.defaultView;
	if (!view) throw new Error('Fixture document has no window.');
	const looseRange = fixture.createRange();
	looseRange.selectNodeContents(looseText);
	// Centre the text line itself in the viewport, clear of the sticky toolbar and the issue panel.
	view.scrollBy({
		top: looseRange.getBoundingClientRect().top - view.innerHeight / 2,
		behavior: 'instant',
	});
	const looseBounds = looseRange.getBoundingClientRect();
	const ownerBounds = owner.getBoundingClientRect();
	const centreX = looseBounds.left + looseBounds.width / 2;
	const centreY = looseBounds.top + looseBounds.height / 2;
	const painted = fixture.elementFromPoint(centreX, centreY);
	const ancestorStyles: string[] = [];
	for (let element: Element | null = owner; element; element = element.parentElement) {
		const style = view.getComputedStyle(element);
		ancestorStyles.push(
			`${element.localName}#${element.id}: display=${style.display} visibility=${style.visibility} opacity=${style.opacity} overflow=${style.overflow} font-size=${style.fontSize} color=${style.color}`,
		);
	}
	await writeBrowserEvidence(
		'topics-loose-owner-text.json',
		JSON.stringify(
			{
				looseBounds: rectFields(looseBounds),
				ownerBounds: rectFields(ownerBounds),
				paintedAtCentre: painted ? `${painted.localName}#${painted.id}` : null,
				ownerVisible: owner.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
				ancestorStyles,
			},
			null,
			'\t',
		),
	);
	await page.screenshot({
		element: fixtureLocator(frame, owner),
		path: browserScreenshotPath('topics-loose-owner-text.png'),
	});
	expect(looseBounds.width).toBeGreaterThan(0);
	expect(looseBounds.height).toBeGreaterThan(0);
	expect(looseBounds.left).toBeGreaterThanOrEqual(ownerBounds.left - 1);
	expect(looseBounds.right).toBeLessThanOrEqual(ownerBounds.right + 1);
	expect(owner.checkVisibility({ opacityProperty: true, visibilityProperty: true })).toBe(true);
	// Nothing covers the text: the owner itself is the topmost element under its centre.
	expect(painted).toBe(owner);
	expect(owner.classList.contains('ex-issue-target')).toBe(true);
	// Two unnamed alternatives with the same problem keep separate reports and targets.
	const missingExpiry = 'Missing topic body for "expiry"';
	const [alpha, beta, gamma] = alternatives;
	if (!alpha || !beta || !gamma) throw new Error('Missing a fallback alternative.');
	expect(alpha.classList.contains('ex-issue-target')).toBe(true);
	expect(beta.classList.contains('ex-issue-target')).toBe(true);
	expect(gamma.classList.contains('ex-issue-target')).toBe(false);
	// The panel names each entry by its element; the fallback gave Alpha and Beta their ids.
	const missingExpiryEntries = (): string[] =>
		texts(fixture, '.ex-issues li').filter((entry): boolean => entry.includes(missingExpiry));
	for (const alternative of [alpha, beta]) expect(alternative.id).toMatch(/^ex-comparison-option-/);
	await expect
		.poll(
			(): number =>
				missingExpiryEntries().filter((entry) => entry.startsWith(`section#${alpha.id}: `)).length,
		)
		.toBe(1);
	expect(
		missingExpiryEntries().filter((entry) => entry.startsWith(`section#${beta.id}: `)),
	).toHaveLength(1);
	// The page total adds the first comparison's #second-option, which also lacks expiry.
	expect(missingExpiryEntries()).toHaveLength(3);
	expect(
		missingExpiryEntries().filter((entry) => entry.startsWith('section#second-option: ')),
	).toHaveLength(1);
	expect(
		texts(fixture, '.ex-issues li').filter((entry): boolean =>
			entry.includes('Text directly inside a topic comparison'),
		),
	).toHaveLength(1);
});

test('an invalid topic comparison sidebar copy keeps its topic script, loose note and every alternative independently', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture(
		'ui',
		'',
		'topic-comparisons-invalid.html',
	);
	const owner = requiredElement(fixture, '#unnamed-alternatives');
	await expect.poll((): boolean => owner.hasAttribute('prepared')).toBe(true);
	const mainNote = requiredElement(fixture, '#alpha-note');
	await fixtureLocator(frame, mainNote).fill('Main Alpha note');
	owner.scrollIntoView({ block: 'start', behavior: 'instant' });
	await fixtureLocator(frame, owner).hover();
	await frame
		.getByRole('button', { name: 'Open Unnamed alternatives in a sidebar', exact: true })
		.click();
	const drawer = frame.getByRole('complementary', { name: 'Unnamed alternatives', exact: true });
	await expect.element(drawer).toBeVisible();
	const copy = requiredElement(fixture, '.ex-inspect-body > ex-compare[data-inspector-copy]');
	await expect.poll((): boolean => copy.hasAttribute('prepared')).toBe(true);
	const pane = requiredElement(fixture, '.ex-inspect-body');
	// The loose note sits at the top of the copy; keep the pane at its start so the frame shows it.
	pane.scrollTo({ top: 0, left: 0, behavior: 'instant' });
	await page.screenshot({ path: browserScreenshotPath('topics-invalid-sidebar-1600-light.png') });

	expect(copy).not.toBe(owner);
	// The independent copy retains the authored topic metadata exactly.
	expect(copy.querySelector(':scope > script[data-compare-topics]')?.textContent).toBe(
		requiredElement(owner, ':scope > script[data-compare-topics]').textContent,
	);
	// It also retains the loose owner note as direct, rendered text inside the sidebar pane.
	const looseNote = [...copy.childNodes].find(
		(node): boolean => (node.textContent ?? '').trim() === 'Loose owner note stays readable.',
	);
	if (!looseNote) throw new Error('The sidebar copy lost the loose owner note.');
	const noteRange = fixture.createRange();
	noteRange.selectNodeContents(looseNote);
	const noteBounds = noteRange.getBoundingClientRect();
	const paneBounds = pane.getBoundingClientRect();
	expect(noteBounds.width).toBeGreaterThan(0);
	expect(noteBounds.height).toBeGreaterThan(0);
	expect(noteBounds.left).toBeGreaterThanOrEqual(paneBounds.left - 1);
	expect(noteBounds.right).toBeLessThanOrEqual(paneBounds.right + 1);
	expect(noteBounds.top).toBeGreaterThanOrEqual(paneBounds.top - 1);
	expect(noteBounds.bottom).toBeLessThanOrEqual(paneBounds.bottom + 1);
	// Every alternative and supplied body stays available, with no pair selector.
	expect(copy.querySelector('.ex-comparison-choice')).toBeNull();
	const copiedAlternatives = [...copy.querySelectorAll<HTMLElement>('.ex-comparison-option')];
	expect(
		copiedAlternatives.map((alternative): string => alternative.getAttribute('label') ?? ''),
	).toEqual(['Alpha', 'Beta', 'Gamma']);
	expect(copiedAlternatives.filter((alternative): boolean => alternative.hidden !== false)).toEqual(
		[],
	);
	await Promise.all(
		['Alpha owner body.', 'Beta owner body.', 'Gamma owner body.', 'Gamma expiry body.'].map(
			(body): Promise<void> =>
				expect.element(drawer.getByText(body, { exact: true })).toBeVisible(),
		),
	);
	// Nested control state is independent between the copy and the page.
	const copyNote = drawer.getByLabelText('Alpha reviewer note', { exact: true });
	await expect.element(copyNote).toHaveValue('Main Alpha note');
	await copyNote.fill('Copy Alpha note');
	await expect.element(fixtureLocator(frame, mainNote)).toHaveValue('Main Alpha note');
	await expect.element(copyNote).toHaveValue('Copy Alpha note');
	expect(requiredElement(fixture, '#alpha-note')).toBe(mainNote);
});
