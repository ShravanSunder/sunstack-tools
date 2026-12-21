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
		await Promise.all(panelElement.getAnimations().map((animation) => animation.finished));
		expect(panelElement.getBoundingClientRect().width).toBeCloseTo(width === 390 ? 390 : 560);
		expect(
			view.getComputedStyle(requiredElement(panelElement, '.ex-inspect-body p')).fontSize,
		).toBe(view.getComputedStyle(requiredElement(example, '#sidebar-size-reference')).fontSize);
		const copy = requiredElement(panelElement, 'ex-mermaid');
		const svg = requiredElement(copy, 'svg');
		await expect.element(panel.getByText('Scroll sideways to see the full diagram')).toBeVisible();
		const text = requiredElement(svg, 'g.node > text');
		const fontSize = Number(text.getAttribute('font-size'));
		const sourceWidth = Number(svg.getAttribute('width'));
		const renderedFontSize = (fontSize * svg.getBoundingClientRect().width) / sourceWidth;
		expect(renderedFontSize).toBeGreaterThanOrEqual(fontSize - 0.2);
		expect(renderedFontSize).toBeLessThanOrEqual(fontSize + 0.2);
		expect(copy.scrollWidth).toBeGreaterThan(copy.clientWidth);
		copy.scrollLeft = copy.scrollWidth;
		expect(copy.scrollLeft).toBeGreaterThan(0);
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width + 1);
		copy.scrollLeft = 0;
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

test.each([
	[1440, 'light'],
	[1440, 'dark'],
	[1024, 'light'],
	[1024, 'dark'],
	[390, 'light'],
	[390, 'dark'],
] as const)(
	'overview details share the toolbar grid and preserve group rings at %i CSS px in %s',
	async (width, theme): Promise<void> => {
		await page.viewport(width, 940);
		const { document: fixture, frame } = await openFixture('palette');
		fixture.documentElement.dataset['theme'] = theme;
		const example = fixture.createElement('section');
		example.innerHTML = `
			<ex-mermaid label="Initiative projects"><script type="text/plain">
flowchart LR
  release["Staging release"] --> harness["Harness contract"]
  harness --> reference["Reference"]
			</script></ex-mermaid>
			<ex-card id="reference" label="Reference" title="Reference" tone="note">
				<p>Related reference text.</p>
			</ex-card>
			<details>
				<summary>Details as a list</summary>
				<ex-overview-details id="release" label="Staging release">
					<ex-progress compact label="Deliverables accepted" value="1" max="3"></ex-progress>
					<div><p><strong>Implementation tasks</strong><ex-progress compact label="Tasks completed" value="0" max="3"></ex-progress></p></div>
					<p><strong>Verification checks for all the deployment environments in this release</strong><ex-progress compact label="Checks passed" value="1" max="2"></ex-progress></p>
					<ex-mermaid label="Milestone deliverables"><script type="text/plain">
flowchart LR
  subgraph staging["Project · Staging"]
    login["Machine login · DEL-01"] --> link["Connect both sides · DEL-02"]
  end
  link --> verify["Verify in staging · DEL-03"]
					</script></ex-mermaid>
					<ul aria-label="Projects">
						<li><ex-progress compact label="Staging accepted" value="1" max="2"></ex-progress> Staging</li>
						<li><ex-progress compact label="Verification accepted" value="0" max="1"></ex-progress> Verification</li>
					</ul>
					<ul aria-label="Deliverables">
						<li><ex-badge state="accepted"></ex-badge> Provision a host</li>
						<li><ex-badge state="awaiting-verification"></ex-badge> Connect the host</li>
						<li><ex-badge state="dependency-blocked"></ex-badge> Verify on staging <small>Requires the staging host.</small></li>
						<li><ex-badge state="planned"></ex-badge> Release the build</li>
					</ul>
				</ex-overview-details>
				<ex-overview-details id="harness" label="Harness contract">
					<ex-progress compact label="Deliverables accepted" value="1" max="4"></ex-progress>
					<ex-mermaid label="Project deliverables"><script type="text/plain">
flowchart LR
  subgraph provision["Milestone · Provision on staging"]
    provider["Provider interface · DEL-01"] --> proof["Verify a real run · DEL-02"]
  end
					</script></ex-mermaid>
					<ul aria-label="Milestones">
						<li><ex-progress compact label="Provision accepted" value="1" max="4"></ex-progress> Provision on staging</li>
					</ul>
				</ex-overview-details>
			</details>`;
		requiredElement(fixture, 'ex-document').prepend(example);
		await frame.getByRole('button', { name: 'Open Staging release', exact: true }).click();

		const staging = frame.getByRole(width === 390 ? 'dialog' : 'complementary', {
			name: 'Staging release',
			exact: true,
		});
		await expect.element(staging.getByText('Staging release', { exact: true })).toBeVisible();
		const panel = requiredElement(
			fixture,
			'[data-presentation="overview-details"]:is(aside,dialog)',
		);
		const header = requiredElement(panel, '.ex-inspect-header');
		const content = requiredElement(panel, 'ex-overview-details');
		const total = requiredElement(content, ':scope > ex-progress');
		const diagram = requiredElement(content, ':scope > ex-mermaid');
		const groups = requiredElement(content, 'ul[aria-label="Projects"]');
		const rings = groups.querySelectorAll('ex-progress');
		await Promise.all(panel.getAnimations().map((animation) => animation.finished));
		expect(header.getBoundingClientRect().height).toBeCloseTo(44);
		const expectedWidth = width === 390 ? 390 : Math.min(720, width * 0.6);
		expect(Math.abs(panel.getBoundingClientRect().width - expectedWidth)).toBeLessThan(1);
		const toolbar = requiredElement(fixture, '.ex-document-toolbar');
		if (width !== 390)
			expect(header.getBoundingClientRect().bottom).toBeCloseTo(
				toolbar.getBoundingClientRect().bottom,
			);
		const fixtureWindow = fixture.defaultView;
		if (!fixtureWindow) throw new Error('Fixture has no browser window.');
		const colorProbe = fixture.createElement('span');
		panel.append(colorProbe);
		colorProbe.style.backgroundColor = 'var(--surface-reader-sidebar)';
		expect(fixtureWindow.getComputedStyle(panel).backgroundColor).toBe(
			fixtureWindow.getComputedStyle(colorProbe).backgroundColor,
		);
		if (theme === 'light')
			expect(fixtureWindow.getComputedStyle(panel).backgroundColor).toBe('rgb(228, 231, 235)');
		expect(fixtureWindow.getComputedStyle(header).backgroundColor).toBe(
			fixtureWindow.getComputedStyle(toolbar).backgroundColor,
		);
		colorProbe.remove();
		expect(panel.querySelectorAll('ex-card, .ex-card-head')).toHaveLength(0);
		expect(header.querySelectorAll('button[aria-label^="Zoom"]')).toHaveLength(0);
		expect(rings).toHaveLength(2);
		for (const label of ['Tasks completed', 'Checks passed']) {
			const progress = requiredElement(content, `ex-progress[label="${label}"]`);
			const row = progress.parentElement;
			if (!row) throw new Error('Missing overview progress row.');
			const title = requiredElement(row, 'strong').getBoundingClientRect();
			const progressBounds = progress.getBoundingClientRect();
			const rowBounds = row.getBoundingClientRect();
			expect(progressBounds.left - title.right).toBeGreaterThanOrEqual(12);
			expect(progressBounds.right).toBeCloseTo(rowBounds.right, 0);
			expect(progressBounds.top + progressBounds.height / 2).toBeCloseTo(
				title.top + title.height / 2,
				0,
			);
		}
		const left = total.getBoundingClientRect().left;
		expect(diagram.getBoundingClientRect().left).toBe(left);
		expect([...rings].every((ring) => ring.getBoundingClientRect().left === left)).toBe(true);
		const statuses = content.querySelectorAll('ul[aria-label="Deliverables"] ex-badge');
		expect([...statuses].map((badge) => [badge.textContent, badge.getAttribute('tone')])).toEqual([
			['Done', 'done'],
			['In progress', 'note'],
			['Blocked', 'risk'],
			['Not started', 'planned'],
		]);
		await expect.element(staging.getByText('Requires the staging host.')).toBeVisible();
		await expect.poll((): boolean => diagram.querySelector('svg') !== null).toBe(true);
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(width + 1);
		await page.screenshot({
			path: browserScreenshotPath(`overview-details-${width}-${theme}.png`),
		});

		if (width === 1024) {
			const resize = requiredElement(panel, '[aria-label="Resize panel"]');
			if (!(resize instanceof fixtureWindow.HTMLElement))
				throw new Error('Missing resize control.');
			resize.focus();
			await userEvent.keyboard('{ArrowRight}');
			expect(panel.getBoundingClientRect().width).toBeLessThan(expectedWidth - 30);
			await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
			expect(Math.abs(panel.getBoundingClientRect().width - expectedWidth)).toBeLessThan(1);
		}

		await staging.getByRole('button', { name: 'Close', exact: true }).click();
		if (width === 1024) {
			await frame.getByRole('button', { name: 'Open Reference', exact: true }).click();
			const reference = requiredElement(fixture, 'aside[data-presentation="standard"]');
			await Promise.all(reference.getAnimations().map((animation) => animation.finished));
			expect(reference.getBoundingClientRect().width).toBeCloseTo(560);
			await userEvent.keyboard('{Escape}');
		}
		await frame.getByRole('button', { name: 'Open Harness contract', exact: true }).click();
		const harness = frame.getByRole(width === 390 ? 'dialog' : 'complementary', {
			name: 'Harness contract',
			exact: true,
		});
		await expect.element(harness.getByRole('list', { name: 'Milestones' })).toBeVisible();
		await userEvent.keyboard('{Escape}');
		await expect
			.element(frame.getByRole('button', { name: 'Open Harness contract', exact: true }))
			.toHaveFocus();
	},
);
