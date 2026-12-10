# Compare corresponding topics

Use compact local topic labels, as the bold paragraphs in the example do. Repeated document headings in every alternative can flood the page outline; reserve real headings for independently navigable sections. Topic keys establish correspondence; similar labels alone do not.

Use `ex-compare` when readers need to judge alternatives on the same topics. Each child section is one alternative and may contain ordinary HTML, Markdown, code, diagrams, Tree, Trace or an ordinary picture. Link to a dedicated Gallery page when readers need screenshot browsing. The agent chooses the presentation and width; readers choose content.

```html
<ex-compare label="Session lifetime" data-width="canvas">
  <section id="current" label="Current" icon="code">
    <section data-compare-row="owner"><p><strong>Owner</strong></p><p>The Transport owns lookup.</p></section>
    <section data-compare-row="disconnect"><p><strong>Disconnect</strong></p><ex-code lang="typescript"><script type="text/plain">registry.delete(id);</script></ex-code></section>
  </section>
  <section id="proposed" label="Proposed" icon="git-branch">
    <section data-compare-row="owner"><p><strong>Owner</strong></p><p>The Registry retains lookup.</p></section>
    <section data-compare-row="disconnect"><p><strong>Disconnect</strong></p><ex-code lang="typescript"><script type="text/plain">transport.close();</script></ex-code></section>
  </section>
</ex-compare>
```

Matching `data-compare-row` keys share CSS Grid tracks, including when one side has more content. Give all topic sections a key and use the same topic order where possible. A missing topic appears as **Not supplied**, rather than letting unrelated content drift into that row. Without keyed topic sections, each alternative keeps its own ordinary flow; no correspondence is inferred from similar text. There is no fixed criteria schema.

## Shared topic rows

Use `view="topics"` when two or more alternatives answer the same fixed questions and each answer may hold long prose, Markdown, code or a diagram. One inline topic list owns the order, the shared row labels and optional curated subject icons; each label appears once above its row, across every alternative.

```html
<ex-compare label="Credential storage alternatives" view="topics" data-width="canvas">
  <script type="application/json" data-compare-topics>[{"id":"restart","label":"After restart","icon":"clock"}]</script>
  <section id="host-secret" label="Host secret" tag="A">
    <section data-compare-row="restart"><p>Existing credentials still verify.</p></section>
  </section>
  <section id="memory-only" label="Process memory" tag="B">
    <section data-compare-row="restart"><ex-markdown><script type="text/markdown">Clients request **new credentials**.</script></ex-markdown></section>
  </section>
</ex-compare>
```

- The script is inline metadata: exactly `type="application/json"`, no `src`, one per comparison. It is an ordered, nonempty array of `{ "id", "label", "icon"? }`; ids are unique and contain no spaces, labels are nonempty, and `icon` is a curated subject icon. The generated JSON Schema is published beside the editor metadata, for v1 at `https://demistify.getagentstudio.dev/v1/compare-topics.schema.json`.
- Each direct `<section label>` is one alternative, shown as a column with a neutral badge before its title. Optional `tag="B1"` sets the badge; omitted tags default to A, B, C… by position. Badges are compared after trimming, so `tag=" A "` and `tag="A"` collide. Headers show no subject icon, so an alternative's `icon` draws a warning. Text belongs inside a topic body, not directly in the comparison or an alternative.
- Each alternative contains exactly one direct `<section data-compare-row="id">` per declared topic, in any order; the topic list sets the row order. Do not repeat the topic label or icon inside the body, and do not add headings to stand in for it.
- Bodies hold any supported content: paragraphs, `ex-markdown` with Mermaid fences, `ex-mermaid`, code, Trace, Tree, pictures and nested controls. Rows grow with their tallest body; narrow pages scroll the comparison sideways inside its own region.
- `choose`, `selected` and `slider` do not apply. Use the columns view with `choose` for pairwise selection, `view="tabs"` for one alternative at a time, and `slider` for two pictures.

The checker rejects malformed JSON, unknown fields, duplicate topic ids, empty or duplicate tags, a default tag that collides with an authored one, bodies for undeclared topics, a topic supplied twice, a missing topic body and loose text, each at its element. In the page, an invalid topic comparison reports the same issues as authoring issues and shows every alternative in the ordinary columns view, ignoring `choose` and `selected`, so nothing disappears. Runtime authoring issues include warnings; only the CLI separates errors from warnings.

## Columns, tabs and choice

Choose columns for two or three short alternatives. Use `view="tabs"` when each alternative needs its full reading width or a long explanation; sections become content tabs with the normal arrow/Home/End keys. A tabbed comparison uses one alternative at a time. `data-width="reading"` and `data-width="canvas"` apply to the whole comparison.

For a larger set, add `choose` to show two content selectors, anchored like gallery Filters. Optional `selected="current proposed"` names the initial child IDs in display order. Selecting the other pane's current alternative swaps the pair; it never duplicates a live island. This is content selection, not a reader-facing layout or column-count setting.

Comparisons grow to fit their content in normal document flow; the page owns vertical scrolling and column headings stay sticky. Topic-view headers stay in place above their columns. Nested viewers such as code retain their own local controls. Narrow layouts stack alternatives and retain their topic order. A heading, fragment or walkthrough target inside a hidden alternative reveals that alternative and updates its selector/tab.

Sidebar inspection is an independent interactive copy; fullscreen uses the live content and returns it. When the user requests verification or a concrete defect is being diagnosed, exercise nested state, choice, deep links and inspection for the actual composition being authored. A source comparison does not establish that either implementation ran.

The existing `slider` form remains for two same-size pictures; see [pictures](pictures.md). It is a different comparison task from aligning rich topic rows.

Complete when the chosen form holds and the initial pair isn't presented as a decision. For aligned topics, every topic section in every alternative has a key, a shared meaning shares one key, and a topic an alternative lacks shows as **Not supplied** rather than an invented placeholder. For independent alternatives, the topic sections stay unkeyed and no alignment is implied. For `view="topics"`, the inline topic list declares every row once and every alternative supplies exactly one body per declared topic. Use the main guide's lint pass.
