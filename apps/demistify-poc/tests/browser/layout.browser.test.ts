import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { browserScreenshotPath } from './browser-evidence.ts';
import {
	firstTextRect,
	fixtureLocator,
	insideViewport,
	openFixture,
	requiredElement,
} from './fixture-page.ts';

afterEach(async (): Promise<void> => {
	document.body.replaceChildren();
	await page.viewport(1600, 1000);
});

test('document disclosures retain Reading prose and Canvas visuals without changing island layouts', async (): Promise<void> => {
	const { document: fixture } = await openFixture('layout');
	const bounds = (selector: string): DOMRect =>
		requiredElement(fixture, selector).getBoundingClientRect();
	await expect
		.poll((): boolean => !!fixture.querySelector('#disclosure-code .ex-code-head'))
		.toBe(true);
	const verifyViewport = async (width: number): Promise<void> => {
		await page.viewport(width, 1000);
		const canvas = bounds('#disclosure-code');
		const headingStyle = fixture.defaultView?.getComputedStyle(
			requiredElement(fixture, '#disclosure-heading'),
		);
		if (!headingStyle) throw new Error('Missing disclosure heading style.');
		expect.soft(Number.parseFloat(headingStyle.paddingTop)).toBeGreaterThanOrEqual(24);
		expect.soft(Number.parseFloat(headingStyle.marginTop)).toBeGreaterThanOrEqual(40);
		for (const selector of [
			'#disclosure-heading',
			'#disclosure-prose',
			'#disclosure-list',
			'#nested-disclosure-prose',
		]) {
			const reading = bounds(selector);
			expect.soft(reading.width).toBeLessThanOrEqual(761);
			expect.soft(Math.abs(reading.left - canvas.left)).toBeLessThan(2);
			if (width === 1600) expect.soft(canvas.width - reading.width).toBeGreaterThan(100);
		}
		expect.soft(Math.abs(bounds('#disclosure-table').width - canvas.width)).toBeLessThan(2);
		const column = requiredElement(fixture, '#comparison-prose').parentElement;
		if (!column) throw new Error('Missing comparison column.');
		expect
			.soft(Math.abs(bounds('#comparison-prose').width - column.getBoundingClientRect().width))
			.toBeLessThan(2);
		expect.soft(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width + 1);
	};
	await verifyViewport(1600);
	await verifyViewport(390);
});

test('enlarging a Reading code block uses the inspection width and restores its page size', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('layout');
	const code = requiredElement(fixture, '#reading-code');
	code.scrollIntoView();
	await expect.poll((): boolean => !!code.querySelector('.ex-code-head')).toBe(true);
	const originalWidth = code.getBoundingClientRect().width;
	const originalContent = requiredElement(code, '.ex-code-head');
	expect(originalWidth).toBeCloseTo(760, 0);
	await fixtureLocator(frame, code).hover();
	await frame.getByRole('button', { name: 'Expand Short command', exact: true }).click();
	const modal = frame.getByRole('dialog', { name: 'Short command', exact: true });
	await expect.element(modal).toBeVisible();
	const content = requiredElement(fixture, '.ex-inspect-body > ex-code');
	const body = requiredElement(fixture, '.ex-inspect-body');
	const style = fixture.defaultView?.getComputedStyle(body);
	if (!style) throw new Error('Missing inspection style.');
	const availableWidth =
		body.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
	expect.soft(content.getBoundingClientRect().width).toBeGreaterThan(originalWidth + 100);
	expect.soft(Math.abs(content.getBoundingClientRect().width - availableWidth)).toBeLessThan(2);
	await modal.getByRole('button', { name: 'Close', exact: true }).click();
	// The native close event restores the live nodes after close() has returned.
	await expect.poll(() => code.querySelector('.ex-code-head')).toBe(originalContent);
	expect(code.getAttribute('data-width')).toBe('reading');
	expect(code.getBoundingClientRect().width).toBeCloseTo(originalWidth, 0);
});

test('sequence messages remain readable in both themes and on a narrow screen', async (): Promise<void> => {
	const { document: fixture } = await openFixture('ui', '', 'sequence-readability.html');
	const diagram = requiredElement(fixture, '#sequence');
	await expect.poll((): boolean => diagram.hasAttribute('prepared')).toBe(true);
	await fixture.fonts.ready;
	const message = Array.from(diagram.querySelectorAll<SVGTextElement>('text')).find(
		(text): boolean => text.textContent === 'return the same identity',
	);
	const view = fixture.defaultView;
	if (!message || !view) throw new Error('Missing rendered sequence message.');
	const canvas = fixture.createElement('canvas');
	const context = canvas.getContext('2d');
	if (!context) throw new Error('Missing colour measurement context.');
	const luminance = (colour: string): number => {
		context.clearRect(0, 0, 1, 1);
		context.fillStyle = colour;
		context.fillRect(0, 0, 1, 1);
		const channels = context.getImageData(0, 0, 1, 1).data;
		return [0.2126, 0.7152, 0.0722].reduce((total, weight, index): number => {
			const channel = (channels[index] ?? 0) / 255;
			return (
				total + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
			);
		}, 0);
	};
	for (const theme of ['dark', 'light']) {
		fixture.documentElement.dataset['theme'] = theme;
		const foreground = luminance(view.getComputedStyle(message).fill);
		const background = luminance(
			view.getComputedStyle(fixture.documentElement).getPropertyValue('--surface-page'),
		);
		expect
			.soft((Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05))
			.toBeGreaterThanOrEqual(4.5);
	}
	const verifyViewport = async (width: number): Promise<void> => {
		await page.viewport(width, 1000);
		const renderedSize =
			Number.parseFloat(view.getComputedStyle(message).fontSize) * (message.getScreenCTM()?.a ?? 0);
		expect.soft(renderedSize).toBeGreaterThanOrEqual(15.9);
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width + 1);
	};
	await verifyViewport(1600);
	await verifyViewport(390);
});

async function verifyDiagramWidth(width: number): Promise<void> {
	await page.viewport(width, 1000);
	const { document: fixture, frame } = await openFixture('layout');
	const diagram = requiredElement(fixture, '#wide-diagram');
	diagram.scrollIntoView();
	await expect
		.poll((): string => diagram.querySelector('svg')?.textContent ?? '')
		.toContain('Report the observed outcome');
	const first = frame.getByText('Receive a complete request', { exact: false }).first();
	const last = frame.getByText('Report the observed outcome', { exact: false }).first();
	const firstNode = requiredElement(diagram, 'g.node[data-id="input"]');
	const lastNode = requiredElement(diagram, 'g.node[data-id="finish"]');
	expect(diagram.scrollWidth).toBeGreaterThan(diagram.clientWidth + 100);
	await expect.element(first).toBeVisible();
	diagram.scrollLeft = 0;
	expect(firstNode.getBoundingClientRect().left).toBeGreaterThanOrEqual(
		diagram.getBoundingClientRect().left - 2,
	);
	await fixtureLocator(frame, diagram).hover();
	const controls = requiredElement(diagram, '.ex-inspect-controls');
	expect(insideViewport(controls)).toBe(true);
	diagram.scrollLeft = diagram.scrollWidth;
	await expect
		.poll(
			(): boolean =>
				lastNode.getBoundingClientRect().right <= diagram.getBoundingClientRect().right + 2,
		)
		.toBe(true);
	await expect.element(last).toBeVisible();
	expect(insideViewport(controls)).toBe(true);
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width + 2);
	await frame.getByRole('button', { name: 'Expand Wide comparison', exact: true }).click();
	await expect
		.element(frame.getByRole('dialog', { name: 'Wide comparison', exact: true }))
		.toBeVisible();
	await frame.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
	document.body.replaceChildren();
}

test('wide diagrams scroll locally to both endpoints with reachable controls and no outer overflow', async (): Promise<void> => {
	await verifyDiagramWidth(1600);
	await verifyDiagramWidth(390);
});

test('a wide native table scrolls without widening the phone document or moving saved targets', async (): Promise<void> => {
	await page.viewport(390, 900);
	const { document: fixture } = await openFixture('layout', '', 'phone-diagram.html');
	const root = requiredElement(fixture, 'ex-document');
	const table = fixture.createElement('table');
	table.innerHTML =
		'<thead><tr><th>Milestone</th><th>Deliverable</th><th>Repository</th><th>Ownership</th><th>Verification</th><th>Dependencies</th></tr></thead><tbody><tr><td>First</td><td>Second</td><td>Third</td><td>Fourth</td><td>Fifth</td><td>Last</td></tr></tbody>';
	root.append(table);
	table.scrollIntoView();
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);
	expect(table.parentElement).toBe(root);
	expect(table.scrollWidth).toBeGreaterThan(table.clientWidth);
	await expect.poll(() => table.getAttribute('tabindex')).toBe('0');
	table.focus();
	await userEvent.keyboard('{ArrowRight}');
	await expect.poll(() => table.scrollLeft).toBeGreaterThan(0);
	table.scrollLeft = table.scrollWidth;
	expect(table.scrollLeft).toBeGreaterThan(0);
	expect(requiredElement(table, 'td:last-child').getBoundingClientRect().right).toBeLessThanOrEqual(
		390,
	);
	await page.screenshot({ path: browserScreenshotPath('phone-native-table.png') });
	const section = fixture.createElement('ex-section');
	section.id = 'delivery-section';
	section.setAttribute('title', 'Delivery');
	const item = fixture.createElement('ex-section-item');
	item.setAttribute('section', section.id);
	const nested = fixture.createElement('table');
	nested.innerHTML = table.innerHTML;
	nested.tabIndex = -1;
	item.append(nested);
	section.append(item);
	root.append(section);
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);
	expect(nested.scrollWidth).toBeGreaterThan(nested.clientWidth);
	const live = fixture.createElement('table');
	const cell = live.insertRow().insertCell();
	const value = fixture.createTextNode('Short');
	cell.append(value);
	root.append(live);
	const initialWidth = live.clientWidth;
	expect(live.scrollWidth).toBe(initialWidth);
	value.data = 'UnbrokenIdentifier'.repeat(12);
	await expect.poll(() => live.getAttribute('tabindex')).toBe('0');
	expect(live.clientWidth).toBe(initialWidth);
	cell.textContent = 'Short';
	await expect.poll(() => live.hasAttribute('tabindex')).toBe(false);
	await page.viewport(1400, 900);
	await expect.poll(() => table.hasAttribute('tabindex')).toBe(false);
	expect(nested.tabIndex).toBe(-1);
});

test.each(['light', 'dark'])(
	'wide flowcharts show how to reveal clipped content in the $theme theme',
	async (theme): Promise<void> => {
		await page.viewport(1400, 1000);
		const { document: fixture, frame } = await openFixture('layout', '', 'phone-diagram.html');
		fixture.documentElement.dataset['theme'] = theme;
		const diagram = requiredElement(fixture, '#request-paths');
		await expect.poll(() => diagram.querySelectorAll('svg .subgraph').length).toBe(2);
		const flowchart = fixtureLocator(frame, diagram);
		const hint = flowchart.getByText('Scroll sideways to see the full diagram', { exact: true });
		expect(diagram.scrollWidth).toBeLessThanOrEqual(diagram.clientWidth + 1);
		await expect.element(hint).not.toBeInTheDocument();
		await page.screenshot({ path: browserScreenshotPath(`phone-diagram-1400-${theme}.png`) });

		await page.viewport(390, 1000);
		diagram.scrollIntoView({ block: 'center' });
		const readLabels = flowchart.getByRole('button', { name: 'Read labels', exact: true });
		await expect.element(readLabels).toBeVisible();
		expect(diagram.scrollWidth).toBeLessThanOrEqual(diagram.clientWidth + 1);
		await expect.element(hint).not.toBeInTheDocument();
		await page.screenshot({ path: browserScreenshotPath(`phone-fit-390-${theme}.png`) });
		await flowchart.getByRole('button', { name: 'Expand Two request paths', exact: true }).click();
		const modal = frame.getByRole('dialog', { name: 'Two request paths', exact: true });
		await expect.element(modal).toBeVisible();
		await modal.getByRole('button', { name: 'Close', exact: true }).click();
		await expect.element(readLabels).toBeVisible();
		await readLabels.click();
		expect(diagram.scrollWidth).toBeGreaterThan(diagram.clientWidth);
		await expect.element(hint).toBeVisible();
		const svg = requiredElement(diagram, 'svg');
		const minLabel = Math.min(
			...Array.from(svg.querySelectorAll('text[font-size]'), (node) =>
				Number.parseFloat(node.getAttribute('font-size') ?? ''),
			),
		);
		expect(Number.isFinite(minLabel)).toBe(true);
		expect(
			(minLabel * svg.getBoundingClientRect().width) / Number(svg.getAttribute('width')),
		).toBeGreaterThanOrEqual(15.9);
		const hintElement = requiredElement(diagram, '.ex-diagram-scroll-hint');
		expect(hintElement.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			requiredElement(diagram, 'svg').getBoundingClientRect().top + 1,
		);
		const last = requiredElement(diagram, 'g.node[data-id="receipt"]');
		expect(last.getBoundingClientRect().right).toBeGreaterThan(
			diagram.getBoundingClientRect().right,
		);
		expect(insideViewport(hintElement)).toBe(true);
		await page.screenshot({ path: browserScreenshotPath(`phone-diagram-390-${theme}.png`) });

		fixture.querySelector<HTMLElement>('#request-paths')?.focus({ preventScroll: true });
		await expect.element(flowchart).toHaveFocus();
		await userEvent.keyboard('{ArrowRight}');
		await expect.poll(() => diagram.scrollLeft).toBeGreaterThan(0);
		diagram.scrollLeft = diagram.scrollWidth;
		expect(last.getBoundingClientRect().right).toBeLessThanOrEqual(
			diagram.getBoundingClientRect().right + 1,
		);
		await expect.poll(() => insideViewport(hintElement)).toBe(true);
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);

		await flowchart.getByRole('button', { name: 'Fit diagram', exact: true }).click();
		await expect.poll(() => diagram.scrollLeft).toBe(0);
		await expect.element(hint).not.toBeInTheDocument();
		const branches = requiredElement(fixture, 'ex-mermaid[label="Three delivery branches"]');
		branches.scrollIntoView({ block: 'center' });
		await fixtureLocator(frame, branches)
			.getByRole('button', { name: 'Read labels', exact: true })
			.click();
		await expect
			.element(fixtureLocator(frame, branches).getByText('Scroll sideways to see the full diagram'))
			.toBeVisible();
		await page.screenshot({
			path: browserScreenshotPath(`phone-diagram-branches-390-${theme}.png`),
		});
		const short = requiredElement(fixture, '#short-path');
		short.scrollIntoView({ block: 'center' });
		await expect.poll(() => short.querySelectorAll('svg .node').length).toBe(1);
		expect(short.querySelector('.ex-diagram-scroll-hint')).toBeNull();
	},
);

test.each([1600, 390].flatMap((width) => ['dark', 'light'].map((theme) => ({ width, theme }))))(
	'a wide schema fits and can zoom to its labels in one action at $width $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, 900);
		const { document: fixture, frame } = await openFixture('layout');
		fixture.documentElement.dataset['theme'] = theme;
		const schema = fixture.createElement('ex-mermaid');
		schema.setAttribute('label', 'Wide workspace schema');
		schema.id = 'wide-schema';
		const script = fixture.createElement('script');
		script.type = 'text/plain';
		const names = Array.from({ length: 12 }, (_, index) => `workspace_record_${index}`);
		const tables = names.map(
			(name) => `${name} {\n  text record_identifier PK\n  text related_workspace_identifier FK\n}`,
		);
		const relationships = names
			.slice(1)
			.map((name) => `workspace_record_0 ||--o{ ${name} : contains`);
		script.textContent = ['erDiagram', ...relationships, ...tables].join('\n');
		schema.append(script);
		requiredElement(fixture, 'ex-document').append(schema);
		schema.scrollIntoView({ block: 'center' });
		await expect.poll(() => schema.querySelectorAll('svg .entity').length).toBe(tables.length);

		const diagram = requiredElement(schema, 'svg');
		const sourceWidth = Number(diagram.getAttribute('width'));
		const label = requiredElement(schema, 'svg text[font-size="9"]');
		const labelSize = Number(label.getAttribute('font-size'));
		expect((sourceWidth * 16) / labelSize).toBeGreaterThan(schema.clientWidth);
		expect(diagram.getBoundingClientRect().width).toBeLessThanOrEqual(schema.clientWidth + 1);
		expect(schema.scrollWidth).toBeLessThanOrEqual(schema.clientWidth + 1);

		await fixtureLocator(frame, schema).hover();
		await frame.getByRole('button', { name: 'Expand Wide workspace schema', exact: true }).click();
		const inspector = frame.getByRole('dialog', { name: 'Wide workspace schema', exact: true });
		await expect.element(inspector).toBeVisible();
		expect(fixture.querySelector('.ex-inspect-dialog [data-comment-control]')).toBeNull();
		expect(schema.querySelector(':scope > .ex-entity-comment')).not.toBeNull();
		const fittedWidth = diagram.getBoundingClientRect().width;
		const scroller = requiredElement(fixture, '.ex-inspect-dialog .ex-inspect-body');
		expect(fittedWidth).toBeLessThanOrEqual(scroller.clientWidth);
		expect(diagram.getBoundingClientRect().height).toBeLessThanOrEqual(scroller.clientHeight);
		await page.screenshot({ path: browserScreenshotPath(`schema-fit-${width}-${theme}.png`) });
		await inspector.getByRole('button', { name: 'Read labels', exact: true }).click();
		const visibleLabelSize = (labelSize * diagram.getBoundingClientRect().width) / sourceWidth;
		expect(visibleLabelSize).toBeGreaterThanOrEqual(15.9);
		expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
		await page.screenshot({ path: browserScreenshotPath(`schema-labels-${width}-${theme}.png`) });
		await inspector.getByRole('button', { name: 'Reset zoom', exact: true }).click();
		expect(diagram.getBoundingClientRect().width).toBeCloseTo(fittedWidth, 0);
		await inspector.getByRole('button', { name: 'Close', exact: true }).click();
		expect(schema.querySelector('svg')).toBe(diagram);
	},
);

test('tree multiline text stays beside its first-line icon and preserves inline code and loose paragraphs', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('layout');
	const tree = requiredElement(fixture, '#tight-labels');
	tree.scrollIntoView();
	await expect
		.poll((): string => tree.querySelector('.ex-tree-node')?.textContent ?? '')
		.toContain('Short and multiline labels');
	for (const text of ['Short label', 'A deliberately long label', 'Keep']) {
		const label = Array.from(tree.querySelectorAll('.ex-tree-label')).find((element): boolean =>
			(element.textContent ?? '').trim().startsWith(text),
		);
		if (!label) throw new Error(`Missing tree scenario: ${text}`);
		const row = label.parentElement;
		if (!row) throw new Error('Missing tree row.');
		const icon = requiredElement(row, '.ex-tone-icon');
		const textRect = firstTextRect(label);
		const iconRect = icon.getBoundingClientRect();
		expect(Math.abs(textRect.top - iconRect.top)).toBeLessThan(10);
		expect(textRect.left).toBeGreaterThanOrEqual(iconRect.right);
		if (text === 'A deliberately long label')
			expect(label.getBoundingClientRect().height).toBeGreaterThan(40);
	}
	const code = requiredElement(tree, 'code');
	const codeRect = code.getBoundingClientRect();
	const label = requiredElement(tree, 'code').closest('.ex-tree-label');
	if (!label) throw new Error('Inline code lost its label.');
	expect(Math.abs(codeRect.top - firstTextRect(label).top)).toBeLessThan(10);
	const loose = requiredElement(fixture, '#loose-labels');
	await expect
		.poll((): number => loose.querySelectorAll('.ex-tree-label p').length)
		.toBeGreaterThan(1);
	const paragraphs = loose.querySelectorAll('.ex-tree-label p');
	const firstParagraph = paragraphs[0];
	const secondParagraph = paragraphs[1];
	if (!firstParagraph || !secondParagraph) throw new Error('Loose paragraphs were flattened.');
	expect(secondParagraph.textContent).toContain('A second paragraph retains');
	expect(secondParagraph.getBoundingClientRect().top).toBeGreaterThan(
		firstParagraph.getBoundingClientRect().bottom + 3,
	);
	expect(
		Math.abs(
			secondParagraph.getBoundingClientRect().left - firstParagraph.getBoundingClientRect().left,
		),
	).toBeLessThan(2);
	await frame.getByText('A deliberately long label', { exact: false }).click();
	await expect
		.element(frame.getByText('A nested child has the same alignment', { exact: false }))
		.toBeVisible();
	const branchLabel = Array.from(tree.querySelectorAll('.ex-tree-label')).find(
		(element): boolean =>
			element.textContent?.trim().startsWith('A deliberately long label') ?? false,
	);
	const branch = branchLabel?.closest('.ex-tree-node');
	if (!branch) throw new Error('Missing tree branch.');
	const disclosure = fixtureLocator(frame, requiredElement(branch, '.ex-tree-disclosure'));
	await disclosure.click();
	await expect
		.element(frame.getByText('A nested child has the same alignment', { exact: false }))
		.not.toBeVisible();
	await disclosure.click();
	await expect
		.element(frame.getByText('A nested child has the same alignment', { exact: false }))
		.toBeVisible();
});

/**
 * A glyph size where whole-pixel bound rounding is negligible. Small-size bounds can be rounded to
 * whole pixels on some platforms (inferred for Linux Chromium from CI, not observed directly).
 */
const glyphMeasurementSizePx = 1024;

/**
 * Horizontal distance of the caret glyph's ink centre from its icon box centre, in CSS px: the loaded
 * icon font's ink bounds against its advance, read at the glyph measurement size and scaled to the
 * rendered size, plus the glyph's local transform. The icon rotates about its own centre, so an ink
 * offset here moves the open (down) caret low.
 */
function caretInkOffsetX(icon: Element): number {
	const view = fixtureWindow(icon.ownerDocument);
	const glyphStyle = view.getComputedStyle(icon, '::before');
	const context = icon.ownerDocument.createElement('canvas').getContext('2d');
	if (!context) throw new Error('Missing glyph measurement context.');
	context.font = `${glyphMeasurementSizePx}px ${glyphStyle.fontFamily}`;
	const glyph = context.measureText(glyphStyle.content.replaceAll('"', ''));
	const toRenderedPx = Number.parseFloat(glyphStyle.fontSize) / glyphMeasurementSizePx;
	const glyphShift = new view.DOMMatrixReadOnly(
		glyphStyle.transform === 'none' ? undefined : glyphStyle.transform,
	);
	return (
		((glyph.actualBoundingBoxRight - glyph.actualBoundingBoxLeft - glyph.width) / 2) *
			toRenderedPx +
		glyphShift.e
	);
}

/** The caret's ink and its icon box both sit on the disclosure circle's centre. */
function expectCaretCentred(disclosure: Element, state: string): void {
	const icon = requiredElement(disclosure, '.ph');
	const button = disclosure.getBoundingClientRect();
	const box = icon.getBoundingClientRect();
	expect.soft(button.width, `${state} circle width`).toBeCloseTo(16, 1);
	expect
		.soft(Math.abs(box.x + box.width / 2 - (button.x + button.width / 2)), `${state} icon box x`)
		.toBeLessThanOrEqual(0.1);
	expect
		.soft(Math.abs(box.y + box.height / 2 - (button.y + button.height / 2)), `${state} icon box y`)
		.toBeLessThanOrEqual(0.1);
	expect.soft(Math.abs(caretInkOffsetX(icon)), `${state} caret ink x`).toBeLessThanOrEqual(0.1);
}

/**
 * Checks one branch caret open, collapses it with a pointer and reopens it from the keyboard,
 * checking centring, the announced state and child visibility at each step.
 */
async function exerciseBranchDisclosure(
	fixture: Document,
	frame: ReturnType<typeof page.frameLocator>,
	branch: { readonly name: string; readonly label: string; readonly child: string },
	evidenceSuffix: string,
): Promise<void> {
	const tree = requiredElement(fixture, '#tight-labels');
	const label = Array.from(tree.querySelectorAll('.ex-tree-label')).find((element): boolean =>
		(element.textContent ?? '').trim().startsWith(branch.label),
	);
	const row = label?.closest('.ex-tree-node');
	if (!row) throw new Error(`Missing ${branch.name} tree branch.`);
	const disclosure = requiredElement(row, '.ex-tree-disclosure');
	if (!(disclosure instanceof fixtureWindow(fixture).HTMLElement))
		throw new Error('Tree disclosure is not an HTML element.');
	const child = frame.getByText(branch.child, { exact: false });
	expect(disclosure.getAttribute('aria-expanded')).toBe('true');
	await expect.element(child).toBeVisible();
	expectCaretCentred(disclosure, `${branch.name} expanded`);

	await fixtureLocator(frame, disclosure).click();
	expect(disclosure.getAttribute('aria-expanded')).toBe('false');
	await expect.element(child).not.toBeVisible();
	const icon = requiredElement(disclosure, '.ph');
	await expect.poll((): number => icon.getAnimations().length).toBe(0);
	expectCaretCentred(disclosure, `${branch.name} collapsed`);
	await page.screenshot({
		element: fixtureLocator(frame, tree),
		path: browserScreenshotPath(`tree-caret-${branch.name}-collapsed-${evidenceSuffix}.png`),
	});

	disclosure.focus();
	await userEvent.keyboard('{Enter}');
	expect(disclosure.getAttribute('aria-expanded')).toBe('true');
	await expect.element(child).toBeVisible();
	await expect.poll((): number => icon.getAnimations().length).toBe(0);
}

test.each([1600, 390].flatMap((width) => ['dark', 'light'].map((theme) => ({ width, theme }))))(
	'tree disclosure carets stay centred in their circle when collapsed and reopened at $width $theme',
	async ({ width, theme }): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('layout');
		fixture.documentElement.dataset['theme'] = theme;
		const tree = requiredElement(fixture, '#tight-labels');
		await expect.poll((): number => tree.querySelectorAll('.ex-tree-disclosure').length).toBe(3);
		tree.scrollIntoView({ block: 'center' });
		const evidenceSuffix = `${width}-${theme}`;
		await exerciseBranchDisclosure(
			fixture,
			frame,
			{ name: 'plain', label: 'A deliberately long label', child: 'A nested child has' },
			evidenceSuffix,
		);
		await exerciseBranchDisclosure(
			fixture,
			frame,
			{ name: 'requirement', label: 'Keep', child: 'A requirement child keeps' },
			evidenceSuffix,
		);
		await page.screenshot({
			element: fixtureLocator(frame, tree),
			path: browserScreenshotPath(`tree-caret-expanded-${evidenceSuffix}.png`),
		});
		await page.screenshot({
			path: browserScreenshotPath(`tree-caret-frame-${evidenceSuffix}.png`),
		});
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width + 1);
	},
);

function fixtureWindow(fixture: Document): Window & typeof globalThis {
	const window = fixture.defaultView;
	if (!window) throw new Error('Fixture document has no window.');
	return window;
}

test('narrow enlargement hides only sidebar controls, fills the viewport and restores live content', async (): Promise<void> => {
	await page.viewport(390, 900);
	const { document: fixture, frame } = await openFixture('layout');
	const code = requiredElement(fixture, '#reading-code');
	await expect.poll((): boolean => !!code.querySelector('.ex-code-head')).toBe(true);
	code.scrollIntoView();
	const head = requiredElement(code, '.ex-code-head');
	const sidebar = requiredElement(code, '.ex-inspect-sidebar');
	expect(fixture.defaultView?.getComputedStyle(sidebar).display).toBe('none');
	await frame.getByRole('button', { name: 'Expand Short command', exact: true }).click();
	const modal = frame.getByRole('dialog', { name: 'Short command', exact: true });
	await expect.element(modal).toBeVisible();
	const bounds = requiredElement(fixture, '.ex-inspect-dialog').getBoundingClientRect();
	expect(bounds.left).toBeCloseTo(0, 0);
	expect(bounds.width).toBeCloseTo(390, 0);
	expect(bounds.height).toBeCloseTo(900, 0);
	await modal.getByRole('button', { name: 'Close', exact: true }).click();
	expect(requiredElement(code, '.ex-code-head')).toBe(head);
	await page.viewport(1600, 1000);
	await expect
		.poll((): string | undefined => fixture.defaultView?.getComputedStyle(sidebar).display)
		.not.toBe('none');
});

test('swipe and free-board read canvases keep initially visible card rails inside their scroll clip', async (): Promise<void> => {
	await page.viewport(390, 900);
	const { document: fixture, frame } = await openFixture('layout');
	const documentRoot = requiredElement(fixture, 'ex-document');
	const examples = fixture.createElement('section');
	examples.innerHTML =
		'<ex-grid id="rail-swipe" swipe><ex-card title="First" tone="note" zoom><p>First card.</p></ex-card><ex-card title="Second" tone="note" zoom><p>Second card.</p></ex-card></ex-grid><ex-board id="rail-free"><div style="position:relative;width:700px;height:250px"><ex-card style="position:absolute;top:0;left:0;width:280px" title="Placed card" tone="note" zoom><p>Placed content.</p></ex-card></div></ex-board>';
	documentRoot.append(examples);
	await expect
		.poll(
			(): number => examples.querySelectorAll('.ex-inspect-controls > .ex-inspect-trigger').length,
		)
		.toBe(6);
	await expect
		.poll((): number => examples.querySelectorAll('ex-card > .ex-entity-comment').length)
		.toBe(3);
	for (const selector of ['#rail-swipe', '#rail-free > .ex-board-canvas']) {
		const clip = requiredElement(examples, selector);
		const card = requiredElement(clip, 'ex-card');
		clip.scrollIntoView({ block: 'center' });
		expect(card.querySelectorAll(':scope > .ex-entity-comment')).toHaveLength(1);
		const top = clip.getBoundingClientRect().top;
		for (const control of card.querySelectorAll(
			'.ex-inspect-controls > button, :scope > .ex-entity-comment',
		)) {
			if (control.getBoundingClientRect().width === 0) continue;
			expect(control.getBoundingClientRect().top).toBeGreaterThanOrEqual(top);
		}
	}
	const board = requiredElement(examples, '#rail-free');
	await fixtureLocator(frame, board).getByRole('button', { name: 'Map view', exact: true }).click();
	await expect.poll((): string | null => board.getAttribute('data-mode')).toBe('map');
	const placed = requiredElement(board, 'ex-card');
	await expect
		.poll(
			(): number =>
				requiredElement(
					placed,
					'.ex-inspect-trigger:not(.ex-inspect-sidebar)',
				).getBoundingClientRect().top - board.getBoundingClientRect().top,
		)
		.toBeGreaterThanOrEqual(0);
});

test('four tabs, Markdown first-heading text and multi-file paths remain clear of floating controls', async (): Promise<void> => {
	await page.viewport(390, 900);
	const { document: fixture } = await openFixture('layout');
	const examples = fixture.createElement('section');
	examples.innerHTML =
		'<ex-tabs id="four-tabs" label="Four views" zoom><section label="Design">First</section><section label="Build">Second</section><section label="Inspect">Third</section><section label="Deliver">Fourth</section></ex-tabs><ex-markdown id="first-heading"><script type="text/markdown"># A heading for the whole delivery</script></ex-markdown><ex-card id="headed-card" title="Card body" tone="note"><ex-markdown><script type="text/markdown"># First body heading</script></ex-markdown></ex-card><ex-board><ex-region id="headed-region" title="Region body" tone="note"><ex-markdown><script type="text/markdown"># First region heading</script></ex-markdown></ex-region></ex-board><ex-code id="long-path-diff" lang="diff"><script type="text/plain">diff --git a/verylongunbrokencomponentsegmentthatdoesnotfitinanarrowcolumn/design.ts b/verylongunbrokencomponentsegmentthatdoesnotfitinanarrowcolumn/design.ts\n--- a/verylongunbrokencomponentsegmentthatdoesnotfitinanarrowcolumn/design.ts\n+++ b/verylongunbrokencomponentsegmentthatdoesnotfitinanarrowcolumn/design.ts\n@@ -1 +1 @@\n-old\n+new\ndiff --git a/builder.ts b/builder.ts\n--- a/builder.ts\n+++ b/builder.ts\n@@ -1 +1 @@\n-old\n+new</script></ex-code>';
	requiredElement(fixture, 'ex-document').append(examples);
	await expect
		.poll((): boolean => requiredElement(examples, '#first-heading').hasAttribute('prepared'))
		.toBe(true);
	await expect
		.poll((): number => examples.querySelectorAll('#four-tabs [role="tab"]').length)
		.toBe(4);
	for (const selector of ['#four-tabs [role="tab"]', '#first-heading h1']) {
		for (const label of examples.querySelectorAll(selector)) {
			const owner = label.closest('ex-tabs,ex-markdown');
			if (!owner) throw new Error('Missing control owner');
			const range = fixture.createRange();
			range.selectNodeContents(label);
			const control = requiredElement(
				owner,
				'.ex-inspect-controls > .ex-inspect-trigger:not(.ex-inspect-sidebar)',
			).getBoundingClientRect();
			for (const text of range.getClientRects()) {
				expect(
					Math.min(text.right, control.right) > Math.max(text.left, control.left) &&
						Math.min(text.bottom, control.bottom) > Math.max(text.top, control.top),
					`${selector} text overlaps ${owner.localName} rail`,
				).toBe(false);
			}
		}
	}
	for (const selector of ['#headed-card', '#headed-region']) {
		const owner = requiredElement(examples, selector);
		const band = requiredElement(owner, '.ex-card-head,.ex-region-head');
		const heading = requiredElement(owner, 'ex-markdown h1');
		expect(
			Math.abs(heading.getBoundingClientRect().top - band.getBoundingClientRect().bottom - 20),
			selector + ' retains one body inset',
		).toBeLessThan(1);
		const source = requiredElement(
			owner,
			'ex-markdown > .ex-inspect-controls',
		).getBoundingClientRect();
		const range = fixture.createRange();
		range.selectNodeContents(heading);
		expect(
			[...range.getClientRects()].length,
			'section heading must render glyphs',
		).toBeGreaterThan(0);
		for (const text of range.getClientRects()) {
			expect(
				Math.min(text.right, source.right) > Math.max(text.left, source.left) &&
					Math.min(text.bottom, source.bottom) > Math.max(text.top, source.top),
				selector + ' heading clears source rail',
			).toBe(false);
		}
	}
	const code = requiredElement(examples, '#long-path-diff');
	await expect.poll((): number => code.querySelectorAll('.ex-code-file').length).toBe(2);
	for (const path of code.querySelectorAll('.ex-code-file > summary')) {
		expect(path.scrollWidth).toBeLessThanOrEqual(code.clientWidth + 1);
	}
});

test('bare Markdown section headings retain document margin rhythm and clear source controls', async (): Promise<void> => {
	await page.viewport(390, 900);
	const { document: fixture } = await openFixture('layout');
	const example = fixture.createElement('ex-document');
	example.id = 'section-rhythm';
	example.innerHTML = [2, 3, 4, 5, 6]
		.map(
			(level): string =>
				`<ex-card id="before-heading-${level}" title="Before section" tone="note"><p>Existing content.</p></ex-card>\n\n${'#'.repeat(level)} Section heading ${level} for the delivery\n\nSection content.\n\n`,
		)
		.join('');
	fixture.body.append(example);
	await expect.poll((): number => example.querySelectorAll('ex-markdown[prepared]').length).toBe(5);
	const outside = fixture.createElement('section');
	outside.id = 'outside-sections';
	outside.innerHTML = [
		'Section heading 2 example',
		'Delivery overview example',
		'Choose the owner example',
		'Review this change example now',
	]
		.map(
			(title): string =>
				'<ex-markdown><script type="text/markdown">## ' + title + '</script></ex-markdown>',
		)
		.join('');
	fixture.body.append(outside);
	const aside = fixture.createElement('aside');
	aside.innerHTML =
		'<ex-markdown><script type="text/markdown">## Delivery architecture</script></ex-markdown>';
	example.append(aside);
	await expect.poll((): number => outside.querySelectorAll('ex-markdown[prepared]').length).toBe(4);
	await expect.poll((): number => aside.querySelectorAll('ex-markdown[prepared]').length).toBe(1);
	expect(outside.querySelectorAll('h2'), outside.innerHTML).toHaveLength(4);
	expect(aside.querySelectorAll('h2'), aside.innerHTML).toHaveLength(1);
	const section = requiredElement(example, 'ex-markdown h2');
	const preceding = requiredElement(example, '#before-heading-2');
	expect(
		section.getBoundingClientRect().top - preceding.getBoundingClientRect().bottom,
	).toBeCloseTo(40, 0);
	for (const heading of example.querySelectorAll('ex-markdown > :is(h2,h3,h4,h5,h6)')) {
		const markdown = heading.parentElement;
		if (!markdown) throw new Error('Missing Markdown owner');
		expect(fixture.defaultView?.getComputedStyle(markdown).paddingTop).toBe('0px');
		const control = requiredElement(markdown, '.ex-inspect-controls').getBoundingClientRect();
		const range = fixture.createRange();
		range.selectNodeContents(heading);
		for (const text of range.getClientRects()) {
			expect(
				Math.min(text.right, control.right) > Math.max(text.left, control.left) &&
					Math.min(text.bottom, control.bottom) > Math.max(text.top, control.top),
				heading.tagName + ' clears source rail',
			).toBe(false);
		}
	}
	let reachesControlColumn = false;
	for (const heading of [...outside.querySelectorAll('h2'), ...aside.querySelectorAll('h2')]) {
		const markdown = heading.parentElement;
		if (!markdown) throw new Error('Missing external Markdown owner');
		expect(fixture.defaultView?.getComputedStyle(markdown).paddingTop).toBe('0px');
		const control = requiredElement(markdown, '.ex-inspect-controls').getBoundingClientRect();
		const range = fixture.createRange();
		range.selectNodeContents(heading);
		expect(
			[...range.getClientRects()].length,
			markdown.outerHTML + ' external h2 must render glyphs',
		).toBeGreaterThan(0);
		for (const text of range.getClientRects()) {
			if (Math.min(text.right, control.right) > Math.max(text.left, control.left))
				reachesControlColumn = true;
			expect(
				Math.min(text.right, control.right) > Math.max(text.left, control.left) &&
					Math.min(text.bottom, control.bottom) > Math.max(text.top, control.top),
				heading.textContent + ' outside section styling clears source rail',
			).toBe(false);
		}
	}
	expect(reachesControlColumn, 'external h2 fixture must reach the source-control column').toBe(
		true,
	);
});
