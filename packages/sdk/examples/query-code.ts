import { inspect } from 'node:util';

import { forbid, query } from '@sunstack/sdk';

const result = await query({
	root: process.argv[2] ?? process.cwd(),
	files: ['src/**/*.ts'],
	match: { language: 'TypeScript', pattern: 'fetch($ARG)' },
});
if (result.kind !== 'complete') {
	process.stderr.write(inspect(result, { depth: null }) + '\n');
	process.exit(1);
}
const checked = forbid(result, { message: 'Use the shared client.', except: ['src/client.ts'] });
if (checked.kind !== 'complete') throw new Error(checked.kind);
process.stdout.write(
	JSON.stringify({
		files: result.files_scanned,
		arguments: result.matches.map((hit) => hit.captures['ARG']?.text),
		findings: checked.findings.map((hit) => hit.path + ':' + hit.line),
	}) + '\n',
);
