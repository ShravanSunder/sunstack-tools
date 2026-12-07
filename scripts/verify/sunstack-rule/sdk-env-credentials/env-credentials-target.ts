/** Pin a fresh workspace or installed SDK target and resolve both `@sunstack/sdk` and `@sunstack/sdk/rules`. */
import { spawnSync } from 'node:child_process';
import filesystem from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { z } from 'zod';

import {
	confirmSdkTarget,
	containedPath,
	fileDigest,
	importInstalledSdk,
	inspectInstalledSdkContract,
	requireSdk,
	sdkTargetSchema,
} from '../sdk/sdk-target.ts';

const digestSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const absolutePathSchema = z.string().refine(path.isAbsolute, 'Use an absolute path');
const callSchema = z.custom<(...arguments_: unknown[]) => Promise<unknown>>(
	(value) => typeof value === 'function',
	'SDK module must export a callable entry',
);
const sdkExportsSchema = z.object({
	load: callSchema,
	check: callSchema,
	run: callSchema,
	contractInfo: callSchema,
	inspect: callSchema,
});
const sdkRulesExportsSchema = z.object({
	evaluateRules: callSchema,
	inspectEvidence: callSchema,
	loadRuleSet: callSchema,
	prepareRules: callSchema,
});

export type EnvSdkExports = z.infer<typeof sdkExportsSchema>;
export type EnvSdkRulesExports = z.infer<typeof sdkRulesExportsSchema>;

const workspaceTargetSchema = z.strictObject({
	kind: z.literal('workspace'),
	sourceRoot: absolutePathSchema,
	commit: z.string().regex(/^[a-f0-9]{40}$/u),
	packageRoot: absolutePathSchema,
	entry: absolutePathSchema,
	rulesEntry: absolutePathSchema,
	addon: absolutePathSchema,
	entrySha256: digestSchema,
	rulesEntrySha256: digestSchema,
	addonSha256: digestSchema,
	release: z.string().min(1),
	contractRevision: z.number().int().nonnegative(),
	platform: z.enum(['darwin', 'linux']),
	arch: z.enum(['arm64', 'x64']),
	libc: z.enum(['none', 'glibc', 'musl']),
});

const installedTargetSchema = sdkTargetSchema.extend({
	kind: z.literal('installed'),
	rulesEntry: absolutePathSchema,
	rulesEntrySha256: digestSchema,
});

export const envCredentialsTargetSchema = z.discriminatedUnion('kind', [
	workspaceTargetSchema,
	installedTargetSchema,
]);
export type EnvCredentialsTarget = z.infer<typeof envCredentialsTargetSchema>;

export interface LoadedEnvSdk {
	readonly sdk: EnvSdkExports;
	readonly rules: EnvSdkRulesExports;
	readonly contract: unknown;
}

function platformCell(target: Pick<EnvCredentialsTarget, 'platform' | 'arch' | 'libc'>): string {
	return `${target.platform}-${target.arch}${target.libc === 'none' ? '' : `-${target.libc === 'glibc' ? 'gnu' : 'musl'}`}`;
}

function confirmHostCell(target: Pick<EnvCredentialsTarget, 'platform' | 'arch' | 'libc'>): void {
	requireSdk(Number(process.versions.node.split('.')[0]) === 26, 'SDK journey requires Node 26');
	requireSdk(
		process.platform === target.platform && process.arch === target.arch,
		'Wrong execution platform/architecture',
	);
	requireSdk((target.platform === 'darwin') === (target.libc === 'none'), 'Invalid libc cell');
	if (target.platform === 'linux') {
		const { header } = z
			.object({ header: z.object({ glibcVersionRuntime: z.string().optional() }) })
			.parse(process.report.getReport());
		requireSdk(
			(header.glibcVersionRuntime ? 'glibc' : 'musl') === target.libc,
			'Wrong runtime libc',
		);
	}
}

function confirmCleanProductSource(sourceRoot: string, commit: string): void {
	const head = spawnSync('git', ['rev-parse', 'HEAD'], {
		cwd: sourceRoot,
		encoding: 'utf8',
	});
	const dirty = spawnSync(
		'git',
		[
			'status',
			'--porcelain',
			'--',
			'crates',
			'packages/sdk',
			'Cargo.toml',
			'Cargo.lock',
			'package.json',
			'pnpm-lock.yaml',
			'pnpm-workspace.yaml',
			'rust-toolchain.toml',
			'.cargo',
		],
		{ cwd: sourceRoot, encoding: 'utf8' },
	);
	requireSdk(
		head.status === 0 && head.stdout.trim() === commit && dirty.status === 0 && dirty.stdout === '',
		'Product source moved or is dirty',
	);
}

export function confirmEnvCredentialsTarget(target: EnvCredentialsTarget): void {
	if (target.kind === 'installed') {
		const { kind: _kind, rulesEntry, rulesEntrySha256, ...installed } = target;
		confirmSdkTarget(installed);
		requireSdk(
			filesystem.realpathSync(rulesEntry) === rulesEntry &&
				containedPath(target.packageRoot, rulesEntry),
			'Installed rules entry must be canonical and inside installed SDK package',
		);
		requireSdk(fileDigest(rulesEntry) === rulesEntrySha256, 'Installed rules entry digest differs');
		const resolver = createRequire(path.join(target.consumerRoot, 'package.json'));
		requireSdk(
			resolver.resolve('@sunstack/sdk/rules') === rulesEntry,
			'Consumer resolves another @sunstack/sdk/rules entry',
		);
		return;
	}
	confirmHostCell(target);
	confirmCleanProductSource(target.sourceRoot, target.commit);
	for (const file of [target.packageRoot, target.entry, target.rulesEntry, target.addon]) {
		requireSdk(
			filesystem.realpathSync(file) === file,
			`Workspace target path must be canonical: ${file}`,
		);
		requireSdk(
			containedPath(target.sourceRoot, file),
			`Workspace target path escapes source root: ${file}`,
		);
	}
	requireSdk(
		containedPath(target.packageRoot, target.entry) &&
			containedPath(target.packageRoot, target.rulesEntry) &&
			containedPath(target.packageRoot, target.addon) &&
			target.addon.endsWith('.node'),
		'Workspace SDK entry, rules entry and addon must live under packageRoot',
	);
	const manifest = z
		.object({ name: z.literal('@sunstack/sdk'), version: z.string() })
		.parse(
			JSON.parse(filesystem.readFileSync(path.join(target.packageRoot, 'package.json'), 'utf8')),
		);
	requireSdk(manifest.version === target.release, 'Workspace SDK package release differs');
	requireSdk(fileDigest(target.entry) === target.entrySha256, 'Workspace SDK entry digest differs');
	requireSdk(
		fileDigest(target.rulesEntry) === target.rulesEntrySha256,
		'Workspace SDK rules entry digest differs',
	);
	requireSdk(fileDigest(target.addon) === target.addonSha256, 'Workspace addon digest differs');
	const resolvedAddon = createRequire(target.entry).resolve(
		`@sunstack/sdk-${platformCell(target)}`,
	);
	requireSdk(
		filesystem.realpathSync(resolvedAddon) === target.addon,
		'Workspace SDK resolves a different native addon',
	);
}

export async function loadEnvCredentialsSdk(target: EnvCredentialsTarget): Promise<LoadedEnvSdk> {
	confirmEnvCredentialsTarget(target);
	let rawSdk: unknown;
	if (target.kind === 'installed') {
		const {
			kind: _kind,
			rulesEntry: _rulesEntry,
			rulesEntrySha256: _digest,
			...installed
		} = target;
		rawSdk = await importInstalledSdk(installed);
	} else {
		rawSdk = await import(pathToFileURL(target.entry).href);
	}
	const sdk = sdkExportsSchema.parse(rawSdk);
	const rules = sdkRulesExportsSchema.parse(await import(pathToFileURL(target.rulesEntry).href));
	const contract = await inspectInstalledSdkContract(sdk, target);
	return { sdk, rules, contract };
}
