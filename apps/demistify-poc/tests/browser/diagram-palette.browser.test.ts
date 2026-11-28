import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { browserScreenshotPath } from './browser-evidence.ts';
import { fixtureLocator, openFixture, requiredElement } from './fixture-page.ts';

afterEach(async (): Promise<void> => {
	document.body.replaceChildren();
	await page.viewport(1600, 1000);
});

test('prepared diagrams gain default colors without replacing their live SVG on reconnect', async (): Promise<void> => {
	const { document: fixture } = await openFixture('palette');
	const source = requiredElement(fixture, '#er-model');
	source.scrollIntoView();
	await expect.poll((): boolean => source.hasAttribute('prepared')).toBe(true);
	const original = requiredElement(source, 'svg');
	const svg = fixture.createElementNS('http://www.w3.org/2000/svg', 'svg');
	for (const attribute of original.attributes) svg.setAttribute(attribute.name, attribute.value);
	svg.innerHTML = original.innerHTML;
	for (const group of svg.querySelectorAll('[data-diagram-slot]'))
		group.removeAttribute('data-diagram-slot');
	const prepared = fixture.createElement('ex-mermaid');
	prepared.setAttribute('prepared', '');
	prepared.append(svg);
	const documentRoot = requiredElement(fixture, 'ex-document');
	documentRoot.append(prepared);
	await expect.poll((): number => svg.querySelectorAll('[data-diagram-slot]').length).toBe(3);
	prepared.remove();
	documentRoot.append(prepared);
	expect(prepared.querySelector('svg')).toBe(svg);
	expect(svg.querySelectorAll('[data-diagram-slot]').length).toBe(3);
});

test.each([
	['light', 1600],
	['dark', 1600],
	['light', 390],
	['dark', 390],
])(
	'entity field columns do not overlap under the %s theme at %ipx',
	async (theme, width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture } = await openFixture('palette');
		fixture.documentElement.dataset['theme'] = theme;
		const diagram = requiredElement(fixture, '#er-model');
		diagram.scrollIntoView();
		await expect.poll((): boolean => diagram.hasAttribute('prepared')).toBe(true);
		await fixture.fonts.ready;
		for (const entity of diagram.querySelectorAll('g.entity')) {
			const columns = [...entity.querySelectorAll('text.mono')];
			for (let index = 0; index < columns.length; index += 2) {
				const type = columns[index];
				const name = columns[index + 1];
				if (!type || !name) throw new Error('Missing entity attribute columns.');
				expect(type.getBoundingClientRect().right).toBeLessThan(
					name.getBoundingClientRect().left - 2,
				);
				expect(Number.parseFloat(fixture.defaultView?.getComputedStyle(type).fontSize ?? '0')).toBe(
					Number(type.getAttribute('font-size')),
				);
			}
		}
		expect(diagram.querySelector('title')?.textContent).toBe('Stable machine identity');
	},
);

test.each([
	'er-model',
	'flow-model',
	'sequence-model',
	'state-model',
	'class-model',
	'chart-model',
])(
	'%s uses distinguishable shared colors with readable text in both themes',
	async (identity): Promise<void> => {
		const { document: fixture } = await openFixture('palette');
		const owner = requiredElement(fixture, `#${identity}`);
		owner.scrollIntoView();
		await expect.poll((): boolean => owner.hasAttribute('prepared')).toBe(true);
		await fixture.fonts.ready;
		const view = fixture.defaultView;
		const context = fixture.createElement('canvas').getContext('2d');
		if (!view || !context) throw new Error('Missing browser color measurement.');
		const luminance = (color: string): number => {
			context.clearRect(0, 0, 1, 1);
			context.fillStyle = color;
			context.fillRect(0, 0, 1, 1);
			const channels = context.getImageData(0, 0, 1, 1).data;
			return [0.2126, 0.7152, 0.0722].reduce((total, weight, index): number => {
				const value = (channels[index] ?? 0) / 255;
				return (
					total + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
				);
			}, 0);
		};
		for (const theme of ['light', 'dark']) {
			fixture.documentElement.dataset['theme'] = theme;
			const shapes = [
				...owner.querySelectorAll<SVGElement>(
					'g[data-diagram-slot] > rect:first-of-type, .xychart-bar',
				),
			];
			const fills = new Set(shapes.map((shape): string => view.getComputedStyle(shape).fill));
			expect(fills.size).toBeGreaterThanOrEqual(2);
			for (const shape of shapes) {
				const foreground = luminance(
					view.getComputedStyle(fixture.documentElement).getPropertyValue('--ink'),
				);
				const background = luminance(view.getComputedStyle(shape).fill);
				expect(
					(Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
				).toBeGreaterThanOrEqual(4.5);
			}
		}
	},
);

test.each([
	[1440, 'dark'],
	[1440, 'light'],
	[390, 'dark'],
	[390, 'light'],
] as const)(
	'linked groups and authored colors retain readable sidebar diagrams at %i CSS px in %s',
	async (width, theme): Promise<void> => {
		await page.viewport(width, 900);
		const { document: fixture, frame } = await openFixture('palette');
		fixture.documentElement.dataset['theme'] = theme;
		const example = fixture.createElement('section');
		example.innerHTML = `
			<p id="sidebar-size-reference">Page text</p>
			<ex-mermaid label="Milestone progress"><script type="text/plain">
flowchart LR
  subgraph milestone["Milestone checkpoint"]
    completed["Accepted"] --> fallback["Running"]
  end
  classDef accepted fill:#123c28,stroke:#56bb82,stroke-width:4px
  class completed accepted
			</script></ex-mermaid>
			<ex-card id="milestone" title="Milestone details">
				<p>Milestone explanation</p>
				<ex-mermaid label="Deliverable dependencies"><script type="text/plain">
flowchart LR
  intake["Receive signed enrolment"] --> authorize["Authorize using live staging"]
  authorize --> provision["Provision the staging machine"]
  provision --> collect["Collect verification evidence"]
  collect --> accept["Accept the release candidate"]
				</script></ex-mermaid>
			</ex-card>
			<ex-card id="completed" title="Accepted details" tone="risk"><p>Accepted details</p></ex-card>
			<ex-card id="fallback" title="Running details" tone="note"><p>Running details</p></ex-card>
		`;
		requiredElement(fixture, 'ex-document').prepend(example);
		const diagram = requiredElement(example, 'ex-mermaid');
		await expect.poll((): boolean => diagram.hasAttribute('prepared')).toBe(true);
		const group = requiredElement(example, 'g.subgraph[data-id="milestone"]');
		const view = fixture.defaultView;
		if (!view) throw new Error('Fixture has no browser window.');

		expect(group.hasAttribute('data-diagram-slot')).toBe(false);
		const authoredShape = requiredElement(diagram, 'g.node[data-id="completed"] > rect');
		const authored = view.getComputedStyle(authoredShape);
		expect(authored.fill).toBe('rgb(18, 60, 40)');
		expect(authored.stroke).toBe('rgb(86, 187, 130)');
		expect(authored.strokeWidth).toBe('4px');
		const fallbackShape = requiredElement(diagram, 'g.node[data-id="fallback"] > rect');
		const probe = fixture.createElement('span');
		probe.style.color = 'var(--tone-note)';
		example.append(probe);
		expect(view.getComputedStyle(fallbackShape).stroke).toBe(view.getComputedStyle(probe).color);

		const header = frame.getByRole('button', { name: 'Open Milestone details', exact: true });
		const headerRect = requiredElement(group, ':scope > rect:nth-of-type(2)');
		await fixtureLocator(frame, headerRect).click();
		const panel = frame.getByRole(width === 390 ? 'dialog' : 'complementary', {
			name: 'Milestone details',
			exact: true,
		});
		await expect.element(panel.getByText('Milestone explanation')).toBeVisible();
		const panelElement = requiredElement(
			fixture,
			'[aria-label="Milestone details"]:is(aside,dialog)',
		);
		expect(panelElement.getBoundingClientRect().width).toBe(width === 390 ? 390 : 560);
		expect(
			view.getComputedStyle(requiredElement(panelElement, '.ex-inspect-body p')).fontSize,
		).toBe(view.getComputedStyle(requiredElement(example, '#sidebar-size-reference')).fontSize);
		const copy = requiredElement(panelElement, 'ex-mermaid');
		const svg = requiredElement(copy, 'svg');
		await expect.element(panel.getByText('Scroll sideways to see the full diagram')).toBeVisible();
		const text = requiredElement(svg, 'g.node > text');
		const fontSize = Number(text.getAttribute('font-size'));
		const sourceWidth = Number(svg.getAttribute('width'));
		expect((fontSize * svg.getBoundingClientRect().width) / sourceWidth).toBeGreaterThanOrEqual(16);
		expect(copy.scrollWidth).toBeGreaterThan(copy.clientWidth);
		copy.scrollLeft = copy.scrollWidth;
		expect(copy.scrollLeft).toBeGreaterThan(0);
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width + 1);
		copy.scrollLeft = 0;
		await Promise.all(panelElement.getAnimations().map((animation) => animation.finished));
		await page.screenshot({
			path: browserScreenshotPath(`milestone-sidebar-${width}-${theme}.png`),
		});

		await panel.getByRole('button', { name: 'Close', exact: true }).click();
		const keyboardControl = group.querySelector<SVGTextElement>(':scope > text');
		keyboardControl?.focus();
		await expect.element(header).toHaveFocus();
		await userEvent.keyboard('{Enter}');
		await expect.element(panel).toBeVisible();
		await userEvent.keyboard('{Escape}');
		await expect.element(header).toHaveFocus();
	},
);
