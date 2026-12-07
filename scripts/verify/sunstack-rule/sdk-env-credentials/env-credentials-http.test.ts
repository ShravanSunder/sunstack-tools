import { expect, it } from 'vitest';

import { runSequence } from '../rulebook/rulebook-fixture-support.ts';
import { EnvCredentialsBackend } from './env-credentials-http.ts';

it('classifies synthetic Authorization headers over real loopback without storing raw tokens', async () => {
	const namespacedToken = 'SYNTHETIC_HTTP_TEST_NAMESPACED';
	const fallbackToken = 'SYNTHETIC_HTTP_TEST_FALLBACK';
	const backend = new EnvCredentialsBackend({ namespacedToken, fallbackToken });
	await backend.start();
	const body = JSON.stringify({
		model: 'jev-latest',
		state: {},
		questions: { verdict: { type: 'noul', instructions: 'Test' } },
	});
	try {
		const cases = [
			{ header: `Bearer ${namespacedToken}`, expected: 'namespaced' },
			{ header: `Bearer ${fallbackToken}`, expected: 'fallback' },
			{ header: 'Bearer SOME_OTHER_TOKEN', expected: 'unexpected' },
			{ header: undefined, expected: 'absent' },
		] as const;
		await runSequence(cases, async (item) => {
			const headers: Record<string, string> = { 'content-type': 'application/json' };
			if (item.header !== undefined) headers['authorization'] = item.header;
			const response = await fetch(backend.endpoint, { method: 'POST', headers, body });
			expect(response.status).toBe(200);
			await response.text();
		});
		expect(backend.errors).toEqual([]);
		expect(backend.captures.map((item) => item.authorizationLabel)).toEqual([
			'namespaced',
			'fallback',
			'unexpected',
			'absent',
		]);
		const serialized = JSON.stringify(backend.captures);
		expect(serialized).not.toContain(namespacedToken);
		expect(serialized).not.toContain(fallbackToken);
		expect(serialized).not.toContain('SOME_OTHER_TOKEN');
	} finally {
		await backend.close();
	}
});
