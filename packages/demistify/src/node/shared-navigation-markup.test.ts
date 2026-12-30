import { join } from 'node:path';

import { expect, test } from 'vitest';

import { checkHtml, createCheckCache, documentFragmentIds } from './check.ts';

const page =
	'<!doctype html><html><head><link rel="stylesheet" href="theme.css"><script type="module" src="runtime.js"></script></head><body><ex-nav src="./navigation/catalog.json" for="content"></ex-nav><ex-document id="content"><h1>Work</h1></ex-document></body></html>';

test('the checker rejects a missing or malformed shared navigation source', async (): Promise<void> => {
	const missing = await checkHtml(page, {
		diagrams: false,
		readSource: async (): Promise<undefined> => undefined,
	});
	expect(
		missing.some(
			(finding): boolean => finding.rule === 'shared-navigation' && finding.severity === 'error',
		),
	).toBe(true);
	const malformed = await checkHtml(page, {
		diagrams: false,
		readSource: async (): Promise<string> => '{"version":999}',
	});
	expect(
		malformed.some(
			(finding): boolean => finding.rule === 'shared-navigation' && finding.severity === 'error',
		),
	).toBe(true);
});

test('the checker follows shared relative page addresses and rejects a missing destination fragment', async (): Promise<void> => {
	const navigation = JSON.stringify({
		version: 1,
		pages: [{ id: 'peer', title: 'Peer', href: '../pages/peer.html', icon: 'path' }],
		map: [
			{
				title: 'Lost',
				description: 'Find the missing target.',
				icon: 'user',
				target: { page: 'peer', fragment: 'missing' },
			},
		],
	});
	const sources: Readonly<Record<string, string>> = {
		'./navigation/catalog.json': navigation,
		'pages/peer.html': '<h1 id="real">Peer</h1>',
	};
	const findings = await checkHtml(page, {
		diagrams: false,
		readSource: async (reference): Promise<string | undefined> => sources[reference],
	});
	expect(
		findings.some(
			(finding): boolean =>
				finding.rule === 'shared-navigation' && finding.message.includes('missing'),
		),
	).toBe(true);
});

test('concurrent checks share menu and page reads while reporting each caller’s relative paths', async (): Promise<void> => {
	const missing = { page: 'peer', fragment: 'missing-id' };
	const menu = JSON.stringify({
		version: 1,
		pages: [
			{ id: 'lost', title: 'Lost', href: 'sub/missing.html', icon: 'file' },
			{ id: 'peer', title: 'Peer', href: 'docs/peer%20page.html', icon: 'file' },
		],
		map: [
			{ title: 'Missing', icon: 'file', target: missing },
			{ title: 'Valid', icon: 'file', target: { page: 'peer', fragment: 'notes--recovery' } },
		],
		walkthroughs: [
			{
				id: 'tour',
				title: 'Tour',
				description: 'Review both links.',
				steps: [
					{ narration: 'Repeated', target: missing },
					{ narration: 'Last', target: { page: 'peer', fragment: 'last' } },
				],
			},
		],
	});
	const sources: Readonly<Record<string, string>> = {
		'navigation.json': menu,
		'other.json': menu,
		'docs/peer page.html': '<ex-markdown id="notes" src="notes.md"></ex-markdown>',
		'docs/notes.md': '## Recovery',
	};
	const callers = [
		['.', './navigation.json', ''],
		['sub', '../navigation.json', '../'],
		['sub/nested', '../../navigation.json', '../../'],
		['sub', '../other.json', '../'],
	] as const;
	const reads = new Map<string, number>();
	const cache = createCheckCache();
	await Promise.all(
		callers.map(async ([directory, reference, prefix]) => {
			const source = page.replace('./navigation/catalog.json', reference);
			const resolveSourceKey = (path: string): string => join(directory, path);
			const findings = await checkHtml(source, {
				cache,
				resolveSourceKey,
				readSource: async (path): Promise<string | undefined> => {
					const key = resolveSourceKey(path);
					reads.set(key, (reads.get(key) ?? 0) + 1);
					return sources[key];
				},
			});
			const standalone = await checkHtml(source, {
				readSource: async (path): Promise<string | undefined> => sources[resolveSourceKey(path)],
			});
			expect(findings).toEqual(standalone);
			expect(findings.map(({ message }) => message)).toEqual([
				`Missing shared page: ${prefix}sub/missing.html`,
				`Missing shared navigation target: ${prefix}docs/peer page.html#missing-id`,
				`Missing shared navigation target: ${prefix}docs/peer page.html#last`,
			]);
		}),
	);
	expect(Object.fromEntries(reads)).toEqual({
		'navigation.json': 1,
		'other.json': 1,
		'sub/missing.html': 1,
		'docs/peer page.html': 1,
		'docs/notes.md': 1,
	});
});

test('the checker rejects two authored navigation owners even when the shared lists are empty', async (): Promise<void> => {
	const navigation = JSON.stringify({
		version: 1,
		pages: [{ id: 'peer', title: 'Peer', href: '../pages/peer.html', icon: 'path' }],
	});
	const sources: Readonly<Record<string, string>> = {
		'./navigation/catalog.json': navigation,
		'pages/peer.html': '<h1>Peer</h1>',
	};
	const mixed = page.replace(
		'</ex-nav>',
		'<nav slot="pages"><a href="peer.html">Peer</a></nav></ex-nav>',
	);
	const findings = await checkHtml(mixed, {
		diagrams: false,
		readSource: async (reference): Promise<string | undefined> => sources[reference],
	});
	expect(
		findings.some(
			(finding): boolean =>
				finding.rule === 'shared-navigation' && finding.message.includes('also own authored'),
		),
	).toBe(true);
});

test('linked raw typed records declare the same virtual anchors the authoring checker projects', async (): Promise<void> => {
	const raw = `<!doctype html><html><head><script type="module" src="runtime.js"></script></head><body><ex-document id="content">
<p data-design-record="N1"></p>
<ex-section id="settled" title="Settled" holds="settled"></ex-section>
<ex-section-item record="initiative/D1"><p>Recorded reason.</p></ex-section-item>
<ex-section-item record="initiative/D2"><ex-choice><ex-option data-option="keep"></ex-option><ex-option data-option="replace"><template slot="details"><p id="option-context">Explanation.</p></template></ex-option></ex-choice></ex-section-item>
<span data-design-status="D99"></span>
</ex-document></body></html>`;
	const anchors = await documentFragmentIds(raw);
	expect([...anchors]).toEqual(
		expect.arrayContaining([
			'N1',
			'initiative/D1',
			'initiative/D1--details',
			'initiative/D2',
			'initiative/D2--keep',
			'initiative/D2--option--replace--details',
		]),
	);
	expect(anchors.has('D99')).toBe(false);
	expect((await documentFragmentIds(raw.replace('runtime.js', 'unrelated.js'))).has('N1')).toBe(
		false,
	);
	const malformed = raw.replace(
		'<p data-design-record="N1"></p>',
		'<ex-card data-design-record="N1"></ex-card>',
	);
	expect((await documentFragmentIds(malformed)).has('N1')).toBe(false);
	expect(anchors.has('no-such-record')).toBe(false);
});
