import { expect, test } from 'vitest';

import { vocabulary } from '../vocabulary.ts';
import { checkHtml } from './check.ts';

const pageHead =
	'<head><title>Retired elements</title><link rel="stylesheet" href="theme.css"><script type="module" src="runtime.js"></script></head>';

test.each([
	['ex-story', 'ex-section'],
	['ex-fold-toggle', 'details'],
	['ex-timeline', 'ex-trace'],
	['ex-explorer', 'ex-mermaid'],
	['ex-zoom', 'ex-mermaid'],
	['ex-decision', 'ex-choice'],
	['ex-diagram-diff', 'ex-diff'],
	['ex-layer', 'ex-layers'],
	['ex-requirements', 'ex-tree'],
])(
	'the checker rejects retired %s and metadata omits it',
	async (tag, alternative): Promise<void> => {
		const html = `<!doctype html><html lang="en">${pageHead}<body><ex-document><h1>Retired elements</h1><${tag}></${tag}></ex-document></body></html>`;
		const findings = await checkHtml(html);
		const problem = findings.find(
			({ rule, severity, message }) =>
				rule === 'unknown-element' &&
				severity === 'error' &&
				message.startsWith(`Unknown element <${tag}>.`),
		);
		expect(problem?.message).toContain(alternative);
		expect(vocabulary).not.toHaveProperty(tag);
	},
);
