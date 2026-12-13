# @sunstack/sdk

Typed TypeScript access to the Sunstack engine. Load an existing `sunstack.lint.json`
project or author a complete configuration as TypeScript values, check it without
inference, run it against a repository, and read typed results. The Rust engine
(the same one the `sunstack` CLI uses) decides validity, executes rules and returns
every outcome; the declarations are generated from its Rust contracts.

## Install

```sh
npm install @sunstack/sdk
```

Requirements are Node 26 or later on Apple Silicon macOS or glibc Linux
(ARM64 or x64). The package manager installs the matching prebuilt native addon
(`@sunstack/sdk-<platform>`); no Rust toolchain is needed. Zod is not required.

The installed package includes `node_modules/@sunstack/sdk/examples/`. Copy the
examples you need into your consumer project so their imports resolve your installed
SDK. For example:

```sh
cp node_modules/@sunstack/sdk/examples/mechanical-run.ts ./mechanical-run.ts
npx tsc --ignoreConfig --noEmit --strict --types node --target ES2024 --module NodeNext --moduleResolution NodeNext mechanical-run.ts
node mechanical-run.ts /absolute/checked/root
```

Install TypeScript 7 and Node types in the consumer for that compile step. The
keyless mechanical recipe expects at least one `docs/*.md` frontmatter description
beginning with `Use when`. The heading recipe expects headed Markdown/HTML files
under `docs/`; the load/edit recipe expects clean evaluated input for its loaded
rulebook. Their processes exit nonzero for failed admission, no evaluated input,
findings, uncertainty, incomplete acquisition, cancellation or adapter failures.
The inline asking/filter recipe needs a model credential in the environment
and suitable `skills/**/SKILL.md` input.

Type checking is a separate step from running: `node file.ts` strips types and does
not check them. Run `tsc --noEmit` (TypeScript 7) to check a consumer.

## Query code and enforce a static rule

Use `query` to inspect a repository without a lint config, model or credentials.
Use `forbid` to turn the **same returned matches** into findings without another
read or scan. The runnable [query example](examples/query-code.ts) takes an absolute root.

```ts
import { query, forbid } from '@sunstack/sdk';

const result = await query({
	root: process.cwd(),
	files: ['src/**/*.ts'],
	match: { language: 'TypeScript', pattern: 'fetch($ARG)' },
});
if (result.kind === 'complete') {
	console.log(result.files_scanned);
	for (const hit of result.matches) {
		const arg = hit.captures['ARG'];
		console.log(hit.path, hit.line, arg?.text, arg?.byte_start, arg?.byte_end);
	}
}
const check = forbid(result, { message: 'Use the shared client.', except: ['src/client.ts'] });
if (check.kind === 'complete') console.log(check.findings);
else console.error(check); // No pass on empty, incomplete or failed work.
```

The command-line equivalent is `sunstack query -l TypeScript -p 'fetch($ARG)' 'src/**/*.ts'`.
Keep the single quotes. Captures use names without the dollar sign. Locations are
one-based lines and half-open UTF-8 byte offsets into the original file, identified
by SHA-256 in `content_identity`. Read `arg.text` directly. For `fetch(a,)` it
is `a`. For a sequence like `fetch($$$ARGS)` the span includes the inner separators
and trivia. An unbound name is absent. Each finding includes the complete match.
Exceptions are exact root-relative paths. Only a completed scan can produce findings.

A pattern describes syntax, not all possible spellings or resolved symbols.
For example, a comment between `fetch` and `(` can prevent a pattern match.
Use a structured rule to select direct calls with one named argument child even
with such a comment. This example selects calls without binding a named argument.

```ts
const match = {
	language: 'TypeScript',
	rule: {
		kind: 'call_expression',
		all: [
			{ has: { field: 'function', kind: 'identifier', regex: '^fetch$' } },
			{
				has: {
					field: 'arguments',
					kind: 'arguments',
					has: { nthChild: 1 },
					not: { has: { nthChild: 2 } },
				},
			},
		],
	},
} as const;
```

Supply exactly one pattern or rule. Use relative globs and an absolute root.
The native query uses repository ignore rules, skips symlinks and deduplicates
overlaps. `complete` with zero matches means files were scanned. `no_files`
means the scope selected none. Handle `incomplete`, `invalid`, `cancelled` and
`failed` separately. Pass an optional second argument `{ signal }` to `query`.
Positive integer `limits` default to `max_files: 2000`, `max_file_bytes: 1048576`,
`max_total_bytes: 67108864` and `max_matches: 10000`. Reaching a limit that prevents
completion returns incomplete with the count of fully scanned files. No partial list
is presented as a final answer.

## Query supplied TypeScript in Wasm

Use `@sunstack/sdk/portable` for the same matches and `forbid` policy on bytes you already have.
The portable entry imports no Node or native modules. Your host initializes the Rust ast-grep
Wasm matcher and registers the TypeScript grammar once. The following setup uses Node 26
with its experimental Wasm module imports. A bundler must support loading the parser
and grammar assets. No grammar is downloaded by the query.

```sh
npm install --omit=optional --ignore-scripts @sunstack/sdk @ast-grep/wasm@0.51.0 web-tree-sitter@0.26.3 tree-sitter-typescript@0.23.2
```

```ts
import { fileURLToPath } from 'node:url';

import * as wasm from '@ast-grep/wasm';
import { createPortableQuery, forbid } from '@sunstack/sdk/portable';

await wasm.initializeTreeSitter();
await wasm.registerDynamicLanguage({
	typescript: {
		libraryPath: fileURLToPath(
			import.meta.resolve('tree-sitter-typescript/tree-sitter-typescript.wasm'),
		),
	},
});
const query = createPortableQuery(wasm);
const result = await query({
	sources: [{ path: 'src/app.ts', bytes: new TextEncoder().encode('fetch(url)') }],
	match: { language: 'TypeScript', pattern: 'fetch($ARG)' },
});
const policy = forbid(result, { message: 'Use the shared client.' });
```

Use unique, normalized relative paths. Supply only selected sources. The SDK snapshots
the bytes, computes SHA-256 with Web Crypto and translates parser string positions to
original UTF-8 ranges. The same limits and outcome tags apply. TypeScript is the first
supported grammar. Missing registration yields `invalid` with `unsupported_language`.
The host owns the grammar registry and must keep it stable for the duration of a scan.
Parsing is synchronous per file. Cancellation is checked at call and file boundaries.
The Wasm parser materializes a file's matches before the SDK can apply the match cap,
so use a conservative per-file byte limit for untrusted input.

## Evaluate rules over code and conversations

Import `@sunstack/sdk/rules` to admit a rule set, inspect native evidence, preview exact model requests, or evaluate a document or conversation in one call. Use `codex_rollout_jsonl` for Codex and `claude_code_jsonl` for Claude Code. The packaged recipe includes both a TypeScript document and a Codex rollout. [General rules example](examples/general-rules.md)

Commit-to-commit selectors budget source reads on the diff. If a required selector
hits a discovery limit, `inspectEvidence` returns `incomplete`, with a refusal
diagnostic and any available Git coverage in `change_selections`. A completed
selection can still contain zero matches. Optional selectors report the
refusal on the selection itself.

Use `chunk_settings.grouping: 'single_group'` in a `related_units` evidence
declaration. Native `related_units` queries also accept `per_seed`.

## Author a configuration in TypeScript

Every definition is a typed value: rulebook Markdown, marker-linked rule entries,
ast-grep matchers and utilities, evidence kinds, filters, questions, decision
graphs, model settings and limits. No definition files are written or read.

```ts
import { check, run } from '@sunstack/sdk';
import type { Configuration } from '@sunstack/sdk';

const configuration = {
	id: 'instruction-standards',
	base_directory: import.meta.dirname,
	marker_prefix: 'K',
	check: { files: ['skills/**/SKILL.md'] },
	decision_model: { model: 'jev-latest' },
	limits: { max_file_bytes: 1_048_576n }, // u64 limits are bigint
	evidence: {
		kind: 'inline',
		utilities: {},
		matchers: { paragraph: { language: 'Markdown', rule: { kind: 'paragraph' } } },
		kinds: { paragraph: { rule: 'paragraph', fields: { body: { from: 'remainder' } } } },
	},
	rulebooks: [
		{
			kind: 'inline',
			id: 'ownership-standards',
			markdown: '# Standards\n\nEach instruction names its responsible actor. <!-- K001 -->\n',
			entries: {
				K001: {
					name: 'instruction_actor',
					evidence: 'paragraph',
					severity: 'warn',
					questions: {
						actor: {
							type: 'noul',
							instructions: { check: 'body', against: 'standard', task: 'Is the actor named?' },
						},
					},
					decision: {
						start: 'actor',
						steps: {
							actor: {
								ask: 'actor',
								yes_at_or_above: 0.8,
								no_at_or_below: 0.2,
								yes: 'pass',
								no: { finding: 'Name the actor.', at: 'body' },
								uncertain: 'uncertain',
							},
						},
					},
				},
			},
		},
	],
} satisfies Configuration;

const admission = await check(configuration); // no credential, provider or checked file
if (admission.kind !== 'valid') {
	console.error(admission);
	process.exit(1);
}
const outcome = await run(configuration, { root: '/abs/path/to/repo', scope: { kind: 'all' } });
```

`examples/inline-configuration.ts` is the complete version with a filter, a choice
question and a gated rule.

Ordinary `run` continues independent local checks when the model credential is
absent. Reached model work and blocked dependents remain `unavailable`, each with
a required reason, and the run returns `incomplete` with its report. No request is
created for unavailable work. A graph that settles before an ask keeps its actual
ending. See `outcome.report.diagnostics` for missing-credential guidance.

```ts
if (outcome.kind === 'incomplete') {
	for (const result of outcome.report.results) {
		if (result.outcome === 'unavailable') console.log(result.name, result.reason.kind);
	}
	console.log(outcome.report.unavailable_counts.rule_pieces); // readonly bigint
}
```

`unavailable_counts` keeps rule pieces, filter folders, selection candidates and
blocked evidence scopes separate. The Rust engine derives these counts from the
report's retained facts. Contract revision 20 preserves those facts through
`serialize`/`deserialize`; the native reader refuses a count snapshot that disagrees
with them. A reportless `unavailable` outcome still means definitions could not be
acquired, separately from incomplete evaluation.

## Load and edit an existing configuration

`load` uses the CLI's discovery from an absolute directory, reads every referenced
definition once, and returns frozen, editable typed values with their origins. A
changed copy executes the change and reports it as `edited`; the loaded value and
the files on disk are untouched. Calls never reread a loaded definition.

```ts
import { load, run } from '@sunstack/sdk';
import type { Configuration } from '@sunstack/sdk';

const loaded = await load({ directory: '/abs/path/to/project' });
if (loaded.kind === 'loaded') {
	const changed = {
		...loaded.value.configuration,
		limits: { ...loaded.value.configuration.limits, max_files: 100 },
	} satisfies Configuration;
	const outcome = await run(changed, { root: '/abs/path/to/repo', scope: { kind: 'all' } });
}
```

See `examples/load-and-edit.ts`.

## Inspect evidence and save exact typed data

`inspect` returns selected pieces with original text, `piece.where.span` (source
identity plus exact byte/line positions), file counts, limits, exclusions and any
incomplete reasons. It evaluates no rule questions. Static matchers are keyless;
model-backed evidence selection requires an environment credential.
An inspection may use `rulebooks: []`; ordinary `load`, `check`, `run` and CLI
configuration admission still require rulebooks. Supplied definitions must remain
valid. Inspection performs its own admission before acquisition.

```ts
import { deserialize, inspect, serialize } from '@sunstack/sdk';

const outcome = await inspect(configuration, {
	root: '/absolute/checked/root',
	scope: { kind: 'all' },
	evidence_kind: 'call',
});
if (outcome.kind !== 'inspected') {
	// Handle diagnostics, incomplete progress, cancellation or adapter failure.
	process.exit(1);
}
// clean means listing completion; no rule was evaluated, so it says nothing
// about whether this code has violations. Inspect file_counts and coverage too.
const saved = serialize({ kind: 'inspection_outcome', value: outcome });
if (saved.kind !== 'serialized') throw new Error(saved.message);
// The application writes saved.json and later reads it as text.
const restored = await deserialize(saved.json);
if (restored.kind !== 'decoded') throw new Error(restored.kind);
if (restored.value.kind === 'inspection_outcome') {
	const heldOutcome = restored.value.value; // narrow heldOutcome.kind to read its report
}
```

`examples/inspect-and-save.ts` is a complete keyless recipe. Copy it from the
installed package, strict-check it as above, then run:

```sh
node inspect-and-save.ts /absolute/checked/root inspection.sdk.json
```

It expects TypeScript under `src/` with at least one `console.log(...)` call,
prints locations and coverage, writes `inspection.sdk.json`, restores that exact
typed outcome and demonstrates revision refusal. A no-match or partial target
exits nonzero for this recipe even though a zero-match listing can validly be clean.
The application owns file paths, writes, atomicity and retention.

`serialize` is synchronous and loads no addon. It supplies the SDK contract
revision and tagged payload framing automatically, writing bigint as exact numeric
tokens. Select one of the generated roots: `configuration`, `loaded_configuration`,
`load_outcome`, `check_outcome`, `run_outcome`, `inspection_outcome`, `report`, or
`inspection_report`. It returns `serialized` or `rejected` (`unsupported_runtime`
or `invalid_data`). Encoding success does not admit a configuration.

`deserialize` validates original text in Rust through the matched addon, returning
`decoded`, `incompatible`, `invalid`, or `failed`. Invalid reasons distinguish
malformed JSON, invalid document/value shapes and unsupported numbers; diagnostics
carry JSON paths. It accepts only the current contract revision, without migration
or format guesses. It restores exact readonly integer types; ordinary `JSON.parse`
can round wide numeric tokens and is not this document's read path. Decoding reads
no referenced files, performs no admission/execution and does not authenticate a
report's producer. Admit a restored configuration separately before using it.

## Document conventions

HTML and Markdown conventions are configuration, set on any evidence form (`inline`,
`captured` or `project`) next to `kinds`. With none set, the standard defaults apply:
`<template>` contents stay out of HTML section outlines, `alt` and `aria-label` are
read as asking text, and Markdown heading fragments are not resolved.

```ts
import type { Configuration, HtmlEvidenceSettings, MarkdownEvidenceSettings } from '@sunstack/sdk';

// The 0.14.1 conventions, restored explicitly.
const restored = {
	html: { skip_tags: ['ex-markdown'], text_attributes: { 'ex-mermaid': ['label'] } },
	markdown: { heading_anchors: 'github' },
} as const satisfies { html: HtmlEvidenceSettings; markdown: MarkdownEvidenceSettings };

const configured = {
	...configuration,
	evidence: { ...configuration.evidence, ...restored },
} satisfies Configuration;
```

- `html.skip_tags` leaves headings inside the named tags out of the section outline;
  their text is still asking text.
- `html.text_attributes` reads the listed attributes of a tag as `[name: value]`
  tokens of asking text, in source order. Raw fields, spans and locations stay the
  source.
- `html.embedded_markdown: [{ tag: 'script', attributes: { type: 'text/markdown' } }]`
  makes the selected elements' inner bytes available to Markdown matchers and units.
  `tag` is required; omitted `attributes` matches every element of that tag. Names
  are case-insensitive and attribute values are exact. No wrapper or MIME type is
  selected by default. Raw text and spans still refer to the original HTML; each
  island keeps its own Markdown context. Only closed, outermost selected elements
  produce islands, and the usual match budgets cover both languages.
- `markdown.heading_anchors: 'github'` resolves heading fragments with GitHub's slugs.
  Without it, a heading fragment is `{ status: 'unsupported', reason:
  'heading_scheme_not_configured' }`. Explicit HTML `id` and anchor `name` values
  resolve either way. A fragment into another kind of document is unsupported with
  reason `unsupported_document`.

The conventions are root settings. A loaded project whose conventions are unchanged
keeps its file origin; an edited copy reports the root as `edited`. A change on disk
takes effect only when you call `load` again. Blank names, unknown keys and unknown
schemes are refused by the engine.

An `inside` field can collect a configured kind within a containing section:
`{ from: 'inside', kind: 'picture', scope: { section_prefix: 'outline' } }` collects
pieces before the subject; `{ section: 'outline' }` collects the full section.
Both forms return ordered text lists and original source spans, including across
configured HTML/Markdown kinds. A scoped field requires `kind` and excludes `rule`;
the existing unscoped `inside` rule/kind forms keep their behavior. Missing or
unreadable containers remain unavailable rather than falling back to the page.

## Document fields

Document fields accept a scalar path or an ordered candidate list, relative to
the subject's source file:

```ts
import type { FieldSource } from '@sunstack/sdk';

const verification = {
	from: 'document',
	path: ['verification.md', 'verification-design.md'],
	rule: 'whole-document',
} as const satisfies FieldSource;
```

The first existing candidate is recorded as `FieldValue` state `document`, with
`path`, `values` and original `spans`. A successful scalar path retains state
`texts`. If every candidate is missing, state `missing_document` records their
paths; a mechanical `complete` check returns no so a decision can skip or find.
Unreadable, outside-root or scan-limited input stays unavailable/incomplete and
does not fall through. `serialize`/`deserialize` preserve these variants and path
order under SDK contract revision 14; older revisions are refused explicitly.

## Section heading fields

Native section kinds (`html_units`, or `markdown_units` with units exactly `['section']`)
can read a section's own heading and the headings that enclose it:

```ts
import type { FieldSource, FieldValue } from '@sunstack/sdk';

const headingFields = {
	heading: { from: 'section', text: 'heading' }, // one text
	heading_path: { from: 'enclosing', kind: 'outline', text: 'heading' }, // outermost first
} as const satisfies Readonly<Record<string, FieldSource>>;

function texts(value: FieldValue | undefined): readonly string[] {
	if (value?.state === 'text') return [value.value];
	if (value?.state === 'texts') return value.values;
	return [];
}
```

- **HTML:** a heading is the h1–h6 element's text, with entities decoded once:
  `&lt;Widget&gt;` reads `<Widget>`.
- **Markdown:** a heading keeps its inline source and drops only the ATX `#` markers or
  the setext underline.
- **Values and spans:** stored values and the asking view hold the same heading text,
  and spans point at the original heading.
- **Enclosing kind:** the kind it names (`outline` above) must itself be a native
  section kind. The engine refuses heading text from other kinds, from `same_file`,
  and through a target's `as_kind`.

`examples/heading-fields.ts` runs this without a model.

## Typed outcomes

No call throws for a domain or detectable native ending. Narrow on `kind`:

| Call    | Outcomes                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `load`  | `loaded`, `invalid`, `unavailable` (a definition could not be read), `failed`                                                              |
| `check` | `valid`, `invalid`, `unavailable`, `cancelled`, `failed`                                                                                   |
| `run`   | `completed` (status `clean`, `nothing_selected`, `findings` or `uncertain`), `invalid`, `unavailable`, `incomplete`, `cancelled`, `failed` |

`failed` is an adapter failure: `before_dispatch` has no effects (unsupported runtime
or platform, missing addon, contract mismatch, unencodable input);
`after_dispatch` means effects are unknown and the SDK does not retry. A native task
that stops unexpectedly during a run is `failed` after dispatch, never `incomplete`;
its report holds the progress made so far, or is absent if nothing had run. Diagnostics
keep the definition `origin` separate from the checked input `path` that stopped a run.
`json_path` comes in two forms:

- **Decoder refusals:** when the value itself does not decode, `json_path` lists one
  segment per key, for example `['limits', 'max_file_bytes']`.
- **Admission refusals:** for a decoded value the engine refuses, it holds the engine's
  rendered path as one string, for example `['check.files']`.
- **Rule-file refusals:** these name the refused field when the decoder may disclose it,
  for example `['only_when']`.

```ts
if (outcome.kind === 'completed' && outcome.report.status.kind === 'findings') {
	for (const finding of outcome.report.findings)
		console.log(finding.file, finding.line, finding.message);
}
```

Integers follow their Rust types and always cross exactly:

- **Engine full-width fields** (u64 and usize, such as `max_file_bytes` or result
  line numbers) are `bigint`.
- **ast-grep positions** follow the pinned upstream schema: a safe integer stays a
  `number`, and a wider value is a `bigint`. Pass a `bigint` when you need an exact
  large position.
- **Structured JSON values**, such as rule references, keep finite floats as
  `number` and integers exactly, so read them as `number | bigint`.

Unsafe `number` integers, non-finite numbers, functions, cycles and other non-data
values are refused before dispatch.

## Run options

- `root` is an absolute checked directory, used exactly as `sunstack lint --root`.
  File globs, filter folders and named `paths` resolve against it. It may differ
  from the configuration's `base_directory`, which resolves definition references only.
- `scope`: `{ kind: 'default' }` (staged, unstaged and untracked changes; needs Git),
  `{ kind: 'since', rev }` or `{ kind: 'all' }`.
- `case_selection`: optional label-free rule/filter bindings. Omit it for ordinary
  execution; `[]` selects no execution owners. Each binding names an id and either
  a rule/file/exact line range/text digest, or a filter/folder/read digest. Rule
  bindings may also supply `bytes`, an exact readonly bigint pair `[start, end]`
  for a nonempty half-open range in the original UTF-8 source. Required `lines`
  must still match the piece's reported first and last lines; both pairs retain
  Rust's full width as `bigint`. Current checked content must match.
- `signal`: an `AbortSignal` that cancels only this call. An already-aborted signal
  starts no work.

```ts
import { createHash } from 'node:crypto';

import type { CaseBinding } from '@sunstack/sdk';

const sha256OfOriginalLineBytes = createHash('sha256')
	.update('The reviewer checks each change.\n')
	.digest('hex');
const cases = [
	{
		id: 'guide-opening',
		kind: 'rule',
		rule: 'instruction_actor',
		file: 'skills/guide/SKILL.md',
		lines: [3n, 3n],
		text_sha256: sha256OfOriginalLineBytes,
	},
] as const satisfies readonly CaseBinding[];
const selected = await run(configuration, {
	root: '/absolute/checked/root',
	scope: { kind: 'all' },
	case_selection: cases,
});
if (selected.kind === 'completed') {
	console.log(selected.report.case_selection?.bindings);
	console.log(selected.report.case_selection?.excluded);
}
```

The line-only example above remains valid: without `bytes`, `text_sha256` hashes
original inclusive source lines, including their line endings. With `bytes`, it
hashes exactly the original source bytes in `[start, end)`, using the archived
source when running a revision-bound case file. Invalid geometry and known
captured out-of-bounds ranges are refused; a captured digest mismatch is `stale`.
Selection happens before rule/filter request construction and preserves selected
request payloads. Multiple case ids may share one unique execution owner: it runs
once, with every id retained in accounting. `case_selection` reports binding
outcomes (`selected`, `unmatched`, `ambiguous`, `stale`, `selection_pending`,
`incomplete`, `unavailable`, `cancelled`) separately from excluded execution owners. Shared
model-backed evidence selection may still be needed before final pieces exist.
Bindings contain no expected labels, and inspection keeps its existing options.

For model inference, `run`, model-backed `inspect`, and both forms of
`evaluateRules` read the first nonblank value of `SUNSTACK_OPENROUTER_API_KEY`,
then `OPENROUTER_API_KEY`. SDK calls do not read Keychain or other OS credential
stores. The SDK never changes the process working directory or environment.

## Validation without Zod

The generated declarations constrain keys, variants, outcomes and result access at
compile time; the Rust engine decides refinements (nonzero limits, globs, references,
marker binding, patterns). Zod or any other validator is optional and not shipped.

## Developing this package

From the repository root:

```sh
pnpm --filter @sunstack/sdk generate        # regenerate declarations from Rust
pnpm --filter @sunstack/sdk build:native    # build this host's addon
pnpm --filter @sunstack/sdk build:typescript
pnpm --filter @sunstack/sdk typecheck
pnpm --filter @sunstack/sdk lint
pnpm --filter @sunstack/sdk test
pnpm --filter @sunstack/sdk pack:candidate  # pack the SDK and this host's platform package
```

## Publishing

The CLI, SDK wrapper and three addons share a version. A stable CLI tag runs the
three-platform SDK build and candidate install checks through `sdk.yml`, then
`release.yml` publishes the addons before the SDK. Every package gets npm
provenance through GitHub OIDC. The release smoke installs that exact SDK version
from npm on Linux and macOS and exercises the native engine.

Before enabling `SDK_NPM_TRUSTED_PUBLISHING=true` in the repository variables,
the owner must bootstrap each package name and configure its npm trusted
publisher. The existing `NPM_TRUSTED_PUBLISHING=true` variable also remains
required. On each package's npm Settings page, select GitHub Actions, enter
organization/user `ShravanSunder`, repository `sunstack-tools`, workflow filename
`release.yml`, leave environment blank, and enable the `npm publish` action.
Configure trusted publishers for `@sunstack/sdk`, `@sunstack/sdk-darwin-arm64`,
`@sunstack/sdk-linux-arm64-gnu`, and `@sunstack/sdk-linux-x64-gnu`.

[npm requires the package to exist before configuring trust](https://docs.npmjs.com/cli/v11/commands/npm-trust#prerequisites).
The first publication therefore uses the owner's interactive npm login and 2FA,
or a one-time granular token managed by the owner. Reserve an unused bootstrap
version under a `bootstrap` dist-tag so the tagged release version remains
available. This workflow accepts no npm token. After bootstrap, configure
[publishing trust](https://docs.npmjs.com/trusted-publishers) and run the first
OIDC release within npm's two-day configuration validation window.

PR CI runs `npm pack --dry-run --offline` on all four candidate tarballs, verifies the
exact file lists, native library headers, platform metadata and same-version
optional dependencies, and saves `package-checks.json` in the `sdk-candidate`
artifact. A failed addon build or candidate install blocks publication. npm
publishes packages individually: a publication failure can leave some addons
published. The SDK publication waits until all three addon publications succeed;
recovery from a partial publication requires maintainer action.

`captures` collects distinct regex results from the piece or a named text field
(`of`). `document` and AST-backed `same_file` fields accept
`attach: { until: 'boundary-rule', max_siblings: 12 }` to collect following
siblings. A cap marks raw list values `cut: true` and asking state `cut-fields`;
use `complete` to guard pass routes. These types and cut flags round-trip through
SDK contract revision 18. See the engine README's capture/attachment example.
