import { basename, dirname } from 'node:path';

import type { DesignRecordView } from '../../core/design-record-view.ts';
import {
	commitDesignOutputs,
	generatedJsonIsCurrent,
	generatedTextIsCurrent,
	planGeneratedJson,
	planGeneratedText,
} from './design-output.ts';
import { generatedDesignPaths, planDesignIgnore } from './generated-ignore.ts';
import { recordRegistrationScript } from './record-output.ts';

export async function generatedViewNotes(
	kind: 'design' | 'initiative',
	generated: ReadonlyMap<string, unknown>,
	recordOutputs: ReadonlyMap<string, DesignRecordView>,
): Promise<string[]> {
	const current = await Promise.all([
		...[...generated].map(([file, value]) => generatedJsonIsCurrent(file, value)),
		...[...recordOutputs].map(([file, view]) =>
			generatedTextIsCurrent(
				file,
				recordRegistrationScript(view),
				Object.keys(view.pages).length === 0,
			),
		),
	]);
	return current.every(Boolean)
		? []
		: [
				`Generated views are missing or stale. Run demistify ${kind} check --write to refresh them.`,
			];
}

export async function writeDesignBuild(
	directories: readonly string[],
	verify: () => Promise<void>,
	generated: ReadonlyMap<string, unknown>,
	recordOutputs: ReadonlyMap<string, DesignRecordView>,
	ignoreDirectory: string,
): Promise<void> {
	const generatedPaths = generatedDesignPaths(
		[...generated.keys()]
			.filter((file) => basename(file) === 'design.generated.json')
			.map((file) => dirname(file)),
		[...generated.keys(), ...recordOutputs.keys()],
	);
	await commitDesignOutputs(
		[...directories, ignoreDirectory],
		[
			{
				verify,
				plan: () =>
					Promise.all([
						planDesignIgnore(ignoreDirectory, generatedPaths),
						...[...generated].map(([file, value]) => planGeneratedJson(file, value)),
						...[...recordOutputs].map(([file, view]) =>
							planGeneratedText(file, recordRegistrationScript(view), {
								omitIfAbsent: Object.keys(view.pages).length === 0,
							}),
						),
					]),
			},
		],
	);
}
