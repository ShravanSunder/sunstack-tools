# Demistify standard pages review

Start with [the requirements](requirements.html) and then [the design](index.html). The design leads to separate page-type explanations and two linked sample snapshots. The snapshots share the same renderer and illustrate different record states.

- [Author declarations and prose](example-pages.json) show the entire authoring input. A page declaration carries its type and scope.
- [Sample records](example-records.mjs) provide the initiative, projects, decisions, verification, and evidence at each illustrative cutoff.
- [The experiment renderer](build-review.mjs) validates the two inputs and assembles the complete HTML with existing Demistify components.
- [The experiment check](check-review.mjs) verifies routes and anchors, the two projected states, and rejection of invalid author input.

From the repository root, after installing the workspace dependencies:

```sh
pnpm --filter @sunstack/demistify build
node docs/wip/2026-12-02-demistify-standard-pages/build-review.mjs
node docs/wip/2026-12-02-demistify-standard-pages/check-review.mjs
python3 -m http.server 53260 --bind 127.0.0.1 --directory tmp/standard-pages-review/site
```

To try a change, copy `example-pages.json` to a scratch file, edit it, and pass its path as the generator's third argument:

```sh
node docs/wip/2026-12-02-demistify-standard-pages/build-review.mjs tmp/standard-pages-review/author-draft tmp/author-draft.json
```

The `before/` and `after/` routes are generated. Resolve an evidence ID from the Full Account in a built preview or from `example-records.mjs`.

The review opens at [the local review URL](http://127.0.0.1:53260/index.html). The HTML imports the 1.47.2 Demistify runtime and fonts from the v1 CDN. The sample pages load the theme built from this review branch, including its drawer and navigation styles. The example records are fictional. The review does not change the public component API or adopt the layouts in Central.

## Authoring against real records

For delivery status, read the delivery's `record.state`. Read the check result from
`record.verification.checks[].state`. When a historical receipt and the current structured
status differ, attribute both to their sources and keep the structured status in the overview.
Copy the exact fragment from the check's evidence URL to link a Work Log claim.

In the local Wakes exercise, `initiative.intro.html` and `project.intro.html` fill the two
intro positions, and `d99.body.html` fills the decision explanation. The structured record
supplies the decision text, options, state, and selected answer. These filenames belong to
the earlier exercise adapter. The current preview runs the supported Overview compiler with
the HTML slot syntax, using the same checked record shapes as the typed CLI.
