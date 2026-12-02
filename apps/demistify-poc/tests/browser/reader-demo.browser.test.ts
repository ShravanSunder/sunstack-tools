import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { openFixture } from './fixture-page.ts';

afterEach(async (): Promise<void> => {
	document.body.replaceChildren();
	await page.viewport(1600, 1000);
});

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
		await panel.getByRole('link', { name: 'Open delivery plan', exact: true }).click();
		await frame
			.getByRole('link', { name: 'D1 · How long should a result be retained?', exact: true })
			.click();
		await expect
			.element(frame.getByText('How long should a saved result be retained?', { exact: true }))
			.toBeVisible();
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
