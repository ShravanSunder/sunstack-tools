import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from '../../../packages/demistify/node_modules/parse5/dist/index.js';
import { loadExampleRecords } from './example-records.mjs';

const source = dirname(fileURLToPath(import.meta.url));
const site = resolve(process.argv[2] ?? 'tmp/standard-pages-review/site');
const pages = new Map();
const files = new Set(
	(await readdir(site, { recursive: true })).map((name) => name.split(sep).join('/')),
);

function walk(node, observe) {
	observe(node);
	for (const child of node.childNodes ?? []) walk(child, observe);
	if (node.content) walk(node.content, observe);
}

const htmlFiles = [...files].filter((name) => extname(name) === '.html');
const contents = await Promise.all(htmlFiles.map((name) => readFile(resolve(site, name), 'utf8')));
for (const [index, name] of htmlFiles.entries()) {
	const html = contents[index];
	const ids = new Set();
	const edges = [];
	walk(parse(html), (node) => {
		for (const { name: attribute, value } of node.attrs ?? []) {
			if (attribute === 'id') {
				assert(!ids.has(value), `${name} repeats #${value}`);
				ids.add(value);
			}
			if (attribute === 'href' || attribute === 'src') edges.push(value);
		}
	});
	pages.set(name, { ids, edges, html });
}

let checked = 0;
for (const [name, { edges }] of pages) {
	for (const edge of edges) {
		const target = new URL(edge, new URL(name, 'https://review.invalid/'));
		if (target.origin !== 'https://review.invalid') continue;
		const route = decodeURIComponent(target.pathname).slice(1);
		assert(files.has(route), `${name} has missing destination ${edge}`);
		if (target.hash)
			assert(
				pages.get(route)?.ids.has(decodeURIComponent(target.hash.slice(1))),
				`${name} has missing fragment ${edge}`,
			);
		checked++;
	}
}
assert.equal(pages.size, 39);
for (const [snapshot, initiativeAccepted, projectAccepted] of [
	['before', 1, 1],
	['after', 2, 2],
]) {
	const initiative = pages.get(`${snapshot}/index.html`);
	const project = pages.get(`${snapshot}/project.html`);
	assert(initiative.html.includes(`value="${initiativeAccepted}" max="3"`), snapshot);
	assert(project.html.includes(`value="${projectAccepted}" max="2"`), snapshot);
	assert(initiative.ids.has('M2'));
	assert(project.ids.has('Resume'));
	assert(pages.get(`${snapshot}/decisions.html`).ids.has('D1'));
	assert(pages.get(`${snapshot}/full-account.html`).ids.has('entry-retention'));
	assert(
		pages
			.get(`${snapshot}/pilot.html`)
			.html.includes('No decisions need your attention for this project.'),
	);
}
assert(pages.get('before/index.html').html.includes('decisions.html#D1'));
assert(!pages.get('after/index.html').html.includes('decisions.html#D1'));
assert(pages.get('after/project.html').html.includes('decisions.html#D2'));
for (const snapshot of ['before', 'after']) {
	const initiative = pages.get(`${snapshot}/index.html`).html;
	const project = pages.get(`${snapshot}/project.html`).html;
	assert.match(initiative, /aria-label="Review navigation"[\s\S]*ph-path/);
	assert.match(project, /aria-label="Design documents"[\s\S]*ph-book-open/);
	for (const overview of [initiative, project]) {
		assert.match(overview, /<th scope="col">Date<\/th>/);
		assert.match(overview, /<time datetime="2026-11-26">2026-11-26<\/time>/);
		assert.match(overview, /<ex-badge tone="note">Needs review<\/ex-badge>/);
		assert.match(overview, /href="\.\.\/overview-theme\.css"/);
	}
}
assert.match(pages.get('before/index.html').html, /class Planning planned/);
assert.match(pages.get('before/index.html').html, /class Pilot risk/);
assert.match(pages.get('after/index.html').html, /class Recovery done/);
assert(pages.get('before/project.html').html.includes('class Resume current'));
assert(pages.get('after/project.html').html.includes('class Resume done'));
for (const snapshot of ['before', 'after']) {
	const pilot = pages.get(`${snapshot}/pilot.html`).html;
	const start = pilot.indexOf('id="decisions"');
	const pending = pilot.slice(start, pilot.indexOf('<div hidden>', start));
	assert(pending.includes('No decisions need your attention for this project.'));
	assert.doesNotMatch(pending, /decisions\.html#/);
}
assert(
	pages
		.get('before/planning.html')
		.html.includes('No deliverables are registered for this project.'),
);
assert(
	pages.get('before/pilot.html').html.includes('No design pages are registered for this project.'),
);
assert(pages.get('before/project.html').html.includes('href="verification-design.html"'));
assert(
	pages.get('after/deliverables.html').html.includes('href="full-account.html#entry-acceptance"'),
);
assert(!pages.get('before/full-account.html').ids.has('entry-acceptance'));
assert(pages.get('after/full-account.html').ids.has('entry-acceptance'));
assert(
	pages.get('after/full-account.html').html.includes('Sample release reviewer accepted DEL-02'),
);
assert(pages.get('before/work-log.html').html.includes('pending the retention decision'));
assert(
	pages.get('after/work-log.html').html.includes('Reconnect offered a new session after expiry.'),
);
assert(
	pages.get('before/pilot-deliverables.html').html.includes('No verification checks are recorded'),
);

const verified = loadExampleRecords(true, false);
const recovery = verified.projects.find(({ id }) => id === 'Recovery');
const resume = recovery.deliveries.find(({ record }) => record.id === 'recovery/DEL-02');
assert.equal(resume.record.verification.checks[0].state, 'passed');
assert.equal(resume.record.state, 'ready-for-acceptance');
assert(!verified.entries.some(({ id }) => id === 'entry-acceptance'));
assert(pages.get('before/verification-design.html').html.includes('Failing condition'));
assert(pages.get('before/requirements.html').ids.has('scope'));
assert(pages.get('before/program-design.html').ids.has('interfaces'));

const original = JSON.parse(await readFile(resolve(source, 'example-pages.json'), 'utf8'));
function expectRejection(change, reason) {
	const input = structuredClone(original);
	change(input);
	const result = spawnSync(
		process.execPath,
		[resolve(source, 'build-review.mjs'), resolve(site, '../rejected'), '-'],
		{ input: JSON.stringify(input), encoding: 'utf8' },
	);
	assert.equal(result.status, 1);
	assert.match(result.stderr, reason);
}

expectRejection((input) => {
	input.pages[1].content = '<p>Replace the overview</p>';
}, /"code": "unrecognized_keys"[\s\S]*"content"/);
expectRejection((input) => {
	input.pages = input.pages.filter(({ path }) => path !== 'project.html');
}, /Project Recovery must register/);
expectRejection((input) => {
	delete input.decisionExplanations.D1.options.week;
}, /D1 needs explanation for option week/);
expectRejection((input) => {
	input.projectIntros.Unknown = 'An introduction for an unregistered project.';
}, /unregistered ID: Unknown/);
expectRejection((input) => {
	input.workLog.changes[0].entry = 'entry-unknown';
}, /outside the cutoff: entry-unknown/);
process.stdout.write(
	`Verified ${pages.size} HTML pages, ${checked} internal references, 2 snapshots, verification without acceptance, and 5 invalid author inputs.\n`,
);
