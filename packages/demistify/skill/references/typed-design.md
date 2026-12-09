# Typed design records

Use typed records when agents refer to a project's needs, rules, decisions and checks by ID. A record is the only home of its text. Pages hold explanation and diagrams, and place records by ID where the reader needs them.

## Commands

```sh
demistify design init <project>
demistify design types [project]
demistify design check [project] [--site-root <directory>] [--write]
demistify design answer <review.md|-> [project] [--site-root <directory>] [--write]
demistify design add <choice|ruling|assumption> [project] --page <page.html> [--words <owner words>] [--author <alias>] [--write]
demistify brief <deliverable> [project] [--site-root <directory>]
demistify open <page.html> [--site-root <directory>]
```

Run the CLI from the selected Demistify binding: prefix `npm exec --` for a local install, or use the exact `pnpm dlx` URL from the matching entry guide. To save `brief` output without pnpm's progress line, run `pnpm --silent dlx <url> brief …`.

- `init` writes `design.ts`, `design-decisions.ts`, `design-assumptions.ts`, `design-delivery.ts` and the generated SDK, seeding Pages, Map and Walkthroughs from an existing `navigation.json`. You write the HTML pages.
- `types` regenerates `design-sdk.generated.ts` and `design-schema.d.ts`. Git ignores both, so run it after a fresh checkout and after adding or renaming an ID, for the editor. `check`, `brief` and `open` build what they need without it.
- `design check` and `initiative check` validate typed inputs and prepared pages in memory, then print deliverable states and design notes. These commands supply the questions, option titles and anchors that the typed HTML refers to. Use `check <page.html>` for ordinary standalone HTML.
- `design answer` applies the owner's copied review to the open choices it answers, and `design add` scaffolds a choice, ruling or assumption with its section item. They work as `initiative answer` and `initiative add` do, with local IDs such as `D3` and no `--namespace`: each previews without `--write`, then writes, runs `design check --write`, and restores every file it changed if that check fails.
- After a checkout or record edit, run `demistify initiative check --write` (or `demistify design check --write` for a standalone project). `--write` writes only after every check passes, so one run is enough. Serve the authored pages with any static HTTP server and the matching runtime. Opened from disk in Chrome, pages show records from `records.generated.js`. Shared navigation and delivery tables still need HTTP. `open` runs the write step for you. One `.gitignore` covers generated files in the enclosing `projects/` folder when the project is directly under it, otherwise in the project root or standalone project folder. Existing ancestor rules that cover all generated files need no update. A browser may show old text until you rerun the write command. Read-only checks tell you when the generated views need refreshing.

Pass `--site-root` with the enclosing docs directory when pages or evidence link outside the project folder.

IF the project belongs to an initiative (several projects, their order numbers or shared decisions), load `typed-design-initiative.md` and return the initiative root, its projects with their numbers and the `initiative check` result.

## Write records

Import the helpers from the project's generated SDK. Each helper supplies the record's `kind`. The CLI reads these files as literal data and never executes them.

```ts
// design.ts
import { defineCheck, defineDesign, defineNeed, defineRealization, defineRule } from './design-sdk.generated.ts';

export default defineDesign({
  pages: [{ id: 'home', title: 'Messages', href: 'index.html', icon: 'envelope' }],
  mapGroups: [{ description: 'Why a row leaves the inbox', icon: 'clock', target: { record: 'R1' } }],
  records: [
    defineNeed({ id: 'U1', statement: 'A reader never sees a message after central has withdrawn it.' }),
    defineRule({
      id: 'R1',
      title: 'Inbox expiry',
      statement: 'An inbox row expires at its arrival time plus the time left that central sent.',
      serves: 'U1',
      governedBy: ['D2'],
      reliesOn: ['A1'],
      cases: [{ given: 'time left 0 or below', expect: 'reject the row' }],
    }),
    defineRealization({ id: 'M1', statement: 'The Mac stores the expiry time with each inbox row.', realizes: 'R1' }),
    defineCheck({
      id: 'V1',
      statement: 'An expired row is gone from the inbox query.',
      checks: 'R1',
      journey: 'inbox-expiry integration test',
      unverified: 'Clock skew between central and the Mac',
      cases: [
        { given: 'time left 60 s, read at 61 s', expect: 'no row' },
        { given: 'time left 60 s, read at 59 s', expect: 'one row' },
        { given: 'time left 0', expect: 'row rejected on arrival' },
      ],
    }),
  ],
});
```

| Record | Helper | Fields |
| --- | --- | --- |
| Need | `defineNeed` | `statement`; optional `governedBy`, `reliesOn` |
| Rule | `defineRule` | `statement`; optional `serves` (needs), `governedBy`, `reliesOn`, `cases` |
| Realization | `defineRealization` | `statement`, `realizes` (rules); optional `governedBy`, `reliesOn` |
| Planned check | `defineCheck` | `statement`, `checks` (one rule or several), `journey`, `unverified`, three or more `cases`; optional `governedBy`, `reliesOn` |
| Choice | `defineChoice` in `design-decisions.ts` | `question`, `options`, `recommended`, `authority` |
| Ruling | `defineRuling` in `design-decisions.ts` | `statement`, settled `authority` |
| Assumption | `defineAssumption` in `design-assumptions.ts` | `statement`, `by`, `weight`, `status` and the fields for that status |

Write a rule as one sentence and put its detail in `cases`. `title` is an optional short label for the Tree, Map and outline, which otherwise show the statement. On a need, rule, realization or check, `governedBy` names decisions and `reliesOn` names assumptions. Add a link where the record depends on that item. The check rejects links to the wrong record kind. Agent decisions named by a need or rule’s `governedBy` must have `weight: 'design'`. Assumptions named by a need or rule’s `reliesOn` must also have design weight.

When a project covers more than one subject, put each subject’s needs, rules, realizations and checks in `records/<subject>.ts`. Export an array of helper calls that import from `../design-sdk.generated.ts`. In `design.ts`, import each array and spread it directly inside `records`. Keep these records in `design.ts` for a single-subject project. A realization or check that spans subjects goes in the file for the first rule it names. IDs and links still span the project.

### Decisions and assumptions

Use a **choice** when someone is weighing alternatives or weighed them to reach a decision. Give it a question, at least two options with stable IDs, and either `recommended: 'none'` or `recommended: { option, by: { alias, role } }`. Keep every option after the choice is answered, including its page summary.

Use a **ruling** for a settled decision made without weighing alternatives. Write the ruling in `statement`. An **assumption** records something the work relies on while its truth is still being established, or the result of settling it.

| Authority | Fields |
| --- | --- |
| Open owner question | `state: 'owner-open'` on a choice |
| Owner decided | `state: 'owner-decided'`, `decidedOn`, `sourceKind: 'owner-words'` for the owner's own decision or `'owner-accepted'` for explicit approval, and `source: { href, excerpt }` |
| Agent decided | `state: 'agent-decided'`, `by: { alias, role }`, `weight`, `rationale`, `decidedOn`, and `sourceKind: 'author'` or `'contract'`. A contract also requires `source: { href, excerpt }`. |

A settled choice also has `chosen` (one option ID) and `decision` (the answer in words) inside its authority. Write dates as `YYYY-MM-DD`. Record an agent's decision within that agent's authority. If a Lead adopts a decision the helper made within its remit, use the helper's alias and role for `by`.

Use the registered alias from `agents-identity.ts` in a project. Store the alias in `by.alias` and the agent's role at the time in `by.role`. Supported roles are `lead`, `implementer`, `verifier`, `reviewer` and `advisor`. Use the same actor shape for a recommendation and an assumption.

| Weight | When to use it |
| --- | --- |
| `design` | Changes what the system does, stores or exposes, or changes its structure, including ownership, boundaries, contracts or dependencies. |
| `process` | Changes only how the work is done. |
| `minor` | A detail that leaves both the design and the working process as they were. |

An assumption takes the weight of the work that rests on it. If a design decision or rule depends on it, use `design`.

```ts
// design-decisions.ts
import { defineChoice } from './design-sdk.generated.ts';

export default [
  defineChoice({
    id: 'D2',
    question: 'Should an expired row stay visible until the reader scrolls?',
    options: [
      { id: 'hide-at-once', title: 'Hide at once' },
      { id: 'grey-until-scroll', title: 'Grey until scroll' },
    ],
    recommended: 'none',
    authority: { state: 'owner-open' },
  }),
];
```

Write a ruling and an assumption in their respective sidecars.

```ts
// design-decisions.ts
import { defineRuling } from './design-sdk.generated.ts';

export default [
  defineRuling({
    id: 'D3',
    statement: 'Keep the five-minute mark in the restart fixture name.',
    authority: {
      state: 'agent-decided',
      by: { alias: 'messages-lead', role: 'lead' },
      weight: 'minor',
      rationale: 'The mark makes the fixture easy to find.',
      decidedOn: '2026-11-24',
      sourceKind: 'author',
    },
  }),
];
```

```ts
// design-assumptions.ts
import { defineAssumption } from './design-sdk.generated.ts';

export default [
  defineAssumption({
    id: 'A1',
    statement: 'The fixture can reproduce a restart between two marks.',
    by: { alias: 'messages-lead', role: 'lead' },
    weight: 'design',
    status: 'open',
    settles: 'Run the restart fixture and observe the two marks in its trace.',
  }),
];
```

When an assumption is `confirmed` or `refuted`, replace `settles` with `settledBy` (a name or alias) and `resolution: { href, excerpt }`. Choices, rulings and assumptions may also carry `sources`. Source links are relative to the owning design. Set `verbatim: true` when the excerpt must occur in the linked page. To show the owner a cleaned sentence while keeping their exact words, keep the exact words in `excerpt` with `verbatim: true` and add `shown: 'The cleaned sentence.'`. The record then owns the exact words, so the linked page need not repeat them; `href` still says where they were said. The record face labels `shown` as your tidied wording and keeps the exact words one disclosure away.

When the owner explicitly approves an agent's decision, keep the record ID and answer. Replace the authority with `{ state: 'owner-decided', sourceKind: 'owner-accepted', decidedOn, source: { href, excerpt } }`, keeping `chosen` and `decision` for a choice. Link to and quote the approval. A reversal is a new settled decision with `supersedes: 'D3'`. Settle an open owner choice before using it to supersede a decision. Keep the earlier record for history and move active dependencies to the replacement. An owner decision can only be superseded by another owner decision.

When the owner reviews a decision that remains the agent's, add `ownerReview: { reviewedOn: '2026-11-26', href: 'review.html#D3' }` within its `agent-decided` authority. The link points to local evidence of the review. Record it only when there is evidence the owner reviewed that decision. The review keeps the agent's authorship and lets the decision leave the overview. Delivery can proceed while the decision awaits review.

## Place records on pages

Place needs, rules, realizations and planned checks with empty `data-design-record` elements beside their explanation. The placement supplies the anchor. After generating the views, the runtime adds `id="R1"` and the statement when the page loads, so any page can link to `#R1`. It finds the record data beside the page’s generated navigation source, or beside the initiative overview source if the page has no generated navigation. A declared external page with neither binding can use `<meta name="demistify-records" content="../project/records.generated.js">`.

```html
<head>
  <link rel="stylesheet" href="https://demistify.getagentstudio.dev/v1/theme.css">
  <script type="module" src="https://demistify.getagentstudio.dev/v1/runtime.js"></script>
</head>
<ex-nav for="content" src="./navigation.generated.json"></ex-nav>
<ex-document id="content">
  <h2>Inbox expiry</h2>
  <p data-design-record="R1"></p>
  <p>The sweep runs on one timer per inbox, so a burst of arrivals does not multiply wakeups.</p>
  <ex-tree data-design-need="U1"></ex-tree>
</ex-document>
```

- Use `p`, `div`, `span`, `li`, `dt`, `dd`, `td`, `th`, `blockquote` or a heading. A long statement in a heading fills the outline and wraps badly on a phone, so put a full rule in a `p` under an ordinary heading.
- Write no text, `id` or `title` on the placement. The check fails on copied text, a hand-written anchor, an unknown ID or a second placement of one record.
- A record need not be placed. Briefs and deliverables still list it, without a link.
- `<ex-tree data-design-need="U1"></ex-tree>` draws the need and the rules that serve it, linked to their placements.
- Each page in the project keeps one `ex-nav` whose `src` resolves to its `navigation.generated.json`.

Give each choice, ruling and assumption one `ex-section-item record="ID"`. Declare each needed section once with `holds`. Keep every `ex-section` empty and write the items beside it. Declare all reachable destinations so an answer can move a record to its new section without moving its authored body. An open choice can reach `decided-by-agent` because an agent may decide it within its own authority.

| Record on this page | Declare one section for each of |
| --- | --- |
| Open owner choice | `needs-owner`, `decided-by-agent`, `settled` |
| Agent-decided choice or ruling | `decided-by-agent`, `settled` |
| Owner-decided choice or ruling | `settled` |
| Any assumption | `assumed` |

Place one native `ex-choice` inside the item for a choice. The record supplies the question, anchor and option titles. Put each option's Markdown in a `template slot="summary"`. Add a `template slot="details"` with HTML only when it adds something to the summary. An `ex-markdown` inside Details can render richer Markdown. Put shared explanation or a diagram in one `template data-record-body` placed directly inside the `ex-choice`, beside its options; the choice reads it only there. Use direct authored prose or rich content inside a ruling or assumption item.

```html
<ex-section id="open" title="For you to decide" holds="needs-owner"></ex-section>
<ex-section id="agent" title="Decided without you" holds="decided-by-agent"></ex-section>
<ex-section id="settled" title="You decided" holds="settled"></ex-section>
<ex-section id="assumptions" title="Assumed" holds="assumed"></ex-section>
<ex-section-item record="D2">
  <ex-choice>
    <ex-option data-option="hide-at-once">
      <template slot="summary">The row disappears when it expires.</template>
    </ex-option>
    <ex-option data-option="grey-until-scroll">
      <template slot="summary">The row stays, greyed, until the reader scrolls.</template>
      <template slot="details"><p>Moves DEL-02 into the core plan.</p></template>
    </ex-option>
  </ex-choice>
</ex-section-item>
<ex-section-item record="D3"><p>The test author can search for the mark in the fixture list.</p></ex-section-item>
<ex-section-item record="A1"><p>The restart must fall between two alarm marks.</p></ex-section-item>
```

The library derives the destination section, record and option anchors, state and weight chips, chosen and recommended markers, and the visible decision date. Author the decision, evidence, record links and explanatory content once. See [Sections and Map](sections-and-map.md) for the section and navigation rules.

To show the state next to another paragraph, use an empty `<span data-design-status="D2"></span>`. It needs the record's existing page placement and becomes a linked status chip.

## Map and Walkthrough by record ID

A Map node or Walkthrough step in `design.ts` targets `{ record: 'R1' }` and links to that record's placement. A record-bound Map node may omit `title` but keeps its `description` and `icon`. A Walkthrough step keeps its narration: `steps: [{ target: { record: 'U1' }, narration: 'Start with the need.' }]`. A mistyped ID fails the check with `TS2322`.

## Plan deliverables

`design-delivery.ts` lists one module per deliverable under `deliverables/`, each with an optional `blockedBy` list of deliverables that must be accepted first. A `core` deliverable has a scope and is checked. A `later` one is only `defineDeliverable({ kind: 'later', id: 'DEL-02', title: 'Grey out expired rows' })`: listed, not checked, and without a brief.

```ts
// design-delivery.ts
import design from './design.ts';
import { defineDelivery } from './design-sdk.generated.ts';
import expireRows from './deliverables/del-01-expire-inbox-rows.ts';
import greyRows from './deliverables/del-02-grey-expired-rows.ts';

export default defineDelivery(design, [{ deliverable: expireRows }, { deliverable: greyRows }]);
```

```ts
// deliverables/del-01-expire-inbox-rows.ts
import { defineDeliverable } from '../design-sdk.generated.ts';

export default defineDeliverable({
  kind: 'core',
  id: 'DEL-01',
  title: 'Expire inbox rows',
  destination: { page: 'index.html', fragment: 'DEL-01' },
  scope: {
    needs: ['U1'],
    rules: ['R1'],
    designItems: ['M1'],
    issues: [
      { id: 'store-expiry', title: 'Store each row\'s expiry time' },
      { id: 'sweep-expired', title: 'Sweep expired rows' },
    ],
    verificationChecks: ['V1'],
  },
});
```

`destination` names a real `id` on a declared page, such as `<h2 id="DEL-01">`. Optional `needs` lists the needs this deliverable covers. `designItems` lists scoped realizations. `issues` lists the work items, each with a stable `id` and a `title` that names the work in plain words. Each scoped check must cover a scoped rule. Progress goes in the same module:

- `implementation: { closedIssues, candidate, evidence }`: the IDs of closed issues, the build, evidence links.
- `verification: { build, outcomes }`, keyed by check ID. An outcome is `{ kind: 'passed' | 'failed', observation, evidence }` or `{ kind: 'blocked', reason }`. When the assigned checks change, move the old receipt to `verificationHistory`.

Record acceptance in `design.ts` as `acceptances: [{ deliverableId: 'DEL-01', build: 'build-87', evidence: 'acceptance.md' }]`, where `build` equals the implementation candidate. The check holds a core deliverable short of acceptance while:

- its scope has no rules or no issues, an issue is open, or no candidate is recorded;
- a scoped rule serves no need, or no assigned check covers it;
- no scoped rule serves one of its explicitly scoped needs;
- a check outcome is missing, failed, blocked, or recorded on another build;
- a governing open owner question or refuted assumption blocks the work, or a governing assumption is still open;
- a deliverable in its `blockedBy` is not accepted.

Known loss: the check does not flag a rule that changed after acceptance. Treat such an edit as new scope and verify it again.

Design notes include each authored need that no rule in the checked design or initiative serves, even if the need is outside delivery scope. The check also notes scoped rules without a realization. These notes are informational and stay visible after acceptance.
The check adds one informational note per need, rule, realization or planned check whose statement has more than one sentence or more than 40 whitespace-delimited words.

### Place a project overview

On the project home, write the explanation and diagrams around one generated view:

```html
<ex-project-overview src="./project-overview.generated.json">
  <a slot="decision-history" href="./decisions.html#decisions">All decisions</a>
</ex-project-overview>
```

The checker writes this file with the other generated views. The overview shows accepted core deliverables and their plan links, later deliverables, registered Requirements, Specification, Program Design and Verification Design pages, decisions needing owner attention, and dated work-log links. The four design documents use the conventional filenames `requirements.html`, `specification.html`, `program-design.html` and `verification.html` (or `verification-design.html`) within the project. Include them in `design.ts` Pages. The decision table shows open choices first, then agent decisions awaiting owner review. Its status icons explain the difference. Use the `decision-history` link to point to the project's full Decisions section.

For a dated work log, declare the page in `pages` and add its page ID and calendar date to `workLogs` in `design.ts`, for example `workLogs: { 'november-26': '2026-11-26' }`. The overview sorts logs newest first. The date belongs to the authored log entry. The generated view displays links to the original pages.

Show progress with `<ex-deliverables src="./deliverables.generated.json" label="Delivery progress"></ex-deliverables>`: each deliverable's state, open checks and evidence, linked to the governing records.

## Brief a deliverable

`demistify brief DEL-01 <project>` prints a Markdown brief with the title, the deliverables it is blocked by, scoped needs, rules, realizations and checks, issues, open owner questions and assumptions, and coverage gaps and notes. It validates the typed inputs without preparing HTML or writing files. Give the helper this brief and run the typed check to validate the pages.

### Compile the standard Overview with optional HTML slots

Use the standard layout when you want Demistify to assemble progress, diagrams, the directory, decisions, and drawers. Keep the heading and reader navigation in the normal HTML shell. Use an Overview element with at most one direct child for each named slot:

```html
<ex-project-overview src="./project-overview.generated.json" initiative-src="../../initiative.generated.json">
  <p slot="intro">Show the work that must land before the pilot.</p>
  <section slot="context">
    <h2>Rollout context</h2>
    <p>The team will exercise one staging pair first.</p>
  </section>
</ex-project-overview>
```

The optional `intro` appears before progress. The optional `context` follows the diagram and directory tabs. Both accept ordinary authored HTML and supported Demistify content. An absent slot leaves that region empty. Unknown or duplicate slots are errors. The authoring file stays separate from the generated reader page.

From the checked project directory, use the matching Demistify CLI:

```sh
demistify overview overview.source.html overview.html
```

Run the typed check with `--write` first so the generated records exist. For a member project, `initiative-src` lets the layout resolve cross-project prerequisites and declared milestone membership. A standalone project can omit it. The output must sit beside the authoring file so links keep their original base. Open or publish the output HTML with the matching runtime and stylesheet. The standard layout uses the checked records to build the graph and its clickable drawers. Decisions retain their existing record binding and authored HTML around each choice.
