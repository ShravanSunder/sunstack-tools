import { expect, test } from 'vitest';

import { checkHtml } from './check.ts';

const pageHead =
	'<head><title>Trace markup</title><link rel="stylesheet" href="theme.css"><script type="module" src="runtime.js"></script></head>';

const wrap = (content: string): string =>
	`<!doctype html><html lang="en">${pageHead}<body><ex-document><h1>Trace markup</h1><ex-trace title="Run evidence" zoom>${content}</ex-trace></ex-document></body></html>`;

test('Trace accepts only named disclosure steps', async (): Promise<void> => {
	await expect(
		checkHtml(
			wrap(
				'<details open tone="done" tag="Observed"><summary>Review outcomes</summary><p>Evidence.</p></details>',
			),
		),
	).resolves.toEqual([]);
	const bad = await checkHtml(
		wrap('<section>Old event body</section><details><p>Missing summary</p></details>'),
	);
	expect(bad.filter(({ rule }): boolean => rule === 'trace')).toHaveLength(2);
});
