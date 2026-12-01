import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { expect, it } from 'vitest';

const run = promisify(execFile);
const archive = fileURLToPath(new URL('../../dist/demistify-cli.tgz', import.meta.url));
const pageHead =
	'<head><title>Guide</title><link rel="stylesheet" href="https://demistify.getagentstudio.dev/v1/theme.css"><script type="module" src="https://demistify.getagentstudio.dev/v1/runtime.js"></script></head>';

it('runs the packed authoring commands outside a checkout without browser dependencies', async (): Promise<void> => {
	// Arrange: only the released tarball and authored sources exist in the consumer directory.
	const directory = await mkdtemp(join(tmpdir(), 'demistify-cli-consumer-'));
	try {
		await run('tar', ['-xzf', archive, '-C', directory]);
		const cli = join(directory, 'package/demistify.js');
		const help = await run(process.execPath, [cli, '--help'], { cwd: directory });
		expect(help.stdout).toContain(
			'demistify brief <deliverable> [directory] [--site-root <directory>]',
		);
		const source = join(directory, 'guide.source.html');
		const reader = join(directory, 'guide.html');
		await writeFile(join(directory, 'guide.md'), '## Ownership\n\nThe Registry owns the record.');
		await writeFile(
			source,
			`${pageHead}<ex-document><ex-markdown id="guide" src="guide.md"></ex-markdown></ex-document>`,
		);

		// Act: prepare and lint through the bundled executable, including its lazy diagram engine.
		await run(process.execPath, [cli, 'embed', source, reader], { cwd: directory });
		await run(process.execPath, [cli, 'index', reader], { cwd: directory });
		const checked = await run(process.execPath, [cli, 'check', reader], { cwd: directory });
		expect(checked.stdout).toContain('1 file: 0 errors');
		expect(await readFile(reader, 'utf8')).toContain('The Registry owns the record.');
		await writeFile(
			reader,
			`${pageHead}<ex-document><ex-mermaid><script type="text/plain">flowchart TD\n A[Request] --> B[Accepted]</script></ex-mermaid></ex-document>`,
		);
		expect(
			(await run(process.execPath, [cli, 'check', reader], { cwd: directory })).stdout,
		).toContain('1 file: 0 errors');

		// Assert: malformed authoring and an omitted input cannot silently pass.
		const retiredTags = ['ex-story', 'ex-fold-toggle', 'ex-timeline', 'ex-explorer'];
		const legacyMarkup = retiredTags.map((tag) => `<${tag}></${tag}>`).join('');
		await writeFile(reader, `${pageHead}<ex-document>${legacyMarkup}</ex-document>`);
		const rejected: unknown = await run(process.execPath, [cli, 'check', reader], {
			cwd: directory,
		}).catch((error: unknown) => error);
		expect(rejected).toMatchObject({ code: 1 });
		if (!(rejected instanceof Error) || !('stdout' in rejected))
			throw new Error('The packaged checker did not return its diagnostics.');
		for (const tag of retiredTags) expect(rejected.stdout).toContain(`Unknown element <${tag}>.`);
		expect(rejected.stdout).toContain('1 file: 4 errors, 0 warnings');
		await expect(run(process.execPath, [cli, 'check'], { cwd: directory })).rejects.toMatchObject({
			code: 1,
		});
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

it('runs the typed design command in the packed executable with its declared compiler', async (): Promise<void> => {
	const directory = await mkdtemp(join(tmpdir(), 'demistify-design-consumer-'));
	try {
		await run('tar', ['-xzf', archive, '-C', directory]);
		const installed = join(directory, 'package');
		const installedDependencies = join(installed, 'node_modules');
		const require = createRequire(import.meta.url);
		const compilerManifest = require.resolve('typescript/package.json');
		const compiler: unknown = JSON.parse(await readFile(compilerManifest, 'utf8'));
		const manifest: unknown = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));
		expect(compiler).toMatchObject({ version: '5.9.3' });
		expect(manifest).toMatchObject({ dependencies: { typescript: '5.9.3' } });
		await mkdir(installedDependencies);
		await symlink(dirname(compilerManifest), join(installedDependencies, 'typescript'));
		await writeFile(
			join(directory, 'index.html'),
			`${pageHead}<ex-nav for="content" src="./navigation.generated.json"></ex-nav><ex-document id="content"><h1>Guide</h1></ex-document>`,
		);
		const cli = join(installed, 'demistify.js');
		const initialized = await run(process.execPath, [cli, 'design', 'init'], { cwd: directory });
		expect(initialized.stdout).toContain('Supply the declared HTML page (index.html by default)');
		const decisionsFile = join(directory, 'design-decisions.ts');
		const decisions = await readFile(decisionsFile, 'utf8');
		expect(decisions).toContain('satisfies readonly DesignDecision[]');
		expect(await readFile(join(directory, 'design-assumptions.ts'), 'utf8')).toContain(
			'satisfies readonly DesignAssumption[]',
		);
		expect(await readFile(join(directory, 'design-delivery.ts'), 'utf8')).toContain(
			'export default defineDelivery(design, []);',
		);
		await writeFile(decisionsFile, `${decisions}\n// Kept on a second init.\n`);
		await expect(
			run(process.execPath, [cli, 'design', 'init'], { cwd: directory }),
		).rejects.toThrow(/EEXIST/);
		expect(await readFile(decisionsFile, 'utf8')).toContain('// Kept on a second init.');
		const checked = await run(process.execPath, [cli, 'design', 'check', '--write'], {
			cwd: directory,
		});
		expect(checked.stdout).toContain('Checked 1 authored page(s), 1 navigation page(s)');
		expect(await readFile(join(directory, 'design.generated.json'), 'utf8')).toContain(
			'"records": []',
		);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});
