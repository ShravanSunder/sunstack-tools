# Sections and the page Map

Use sections for related items and native HTML disclosures for optional evidence. The page Map is a navigation panel. For a drawing, use a [Board](maps.md) or [Tree](trees.md).

## Sections

An `ex-section` is an empty declaration. Write its content in separate `ex-section-item` elements outside it.

```html
<ex-section id="decide" title="For you to decide" icon="user" holds="needs-owner"></ex-section>
<ex-section id="know" title="Things to know" icon="file"></ex-section>
<ex-section-item section="know"><p>The alarm follows the existing cadence.</p></ex-section-item>
```

A record item uses `record="D5"`. Demistify places it using the checked decision or assumption state. Author one item per record. Within each section, items keep their source order. Declare each reachable `holds` value once, using the [routing table for typed records](typed-design.md#place-records-on-pages). For authored content, use `section="know"` to target a section without `holds`. Each item takes one destination. The header and Map share the count: each placed item counts once.

Give a section a semantic `tone` to set its default icon and header tint. Use `icon` to choose a different subject icon or `series` to choose a different palette tint. For authored items using `section`, a toned section supplies the item surface, tinted rail, and spacing. The Section supplies its own `h3`. Start each authored item with an `h4` so it appears beneath that section in the outline. Put the summary, links, and evidence directly inside the item. Use `details` with a `summary` for optional evidence, and keep existing fragment IDs on the original targets. Use a [badge row](small-parts.md#short-status-labels) under the heading when an item has status chips. Place a [Canvas table wrapper](tables.md) directly in the item for a full-width check table. The wrapper uses the standard text gap when it immediately follows the heading.

Place a Flow directly in the section item when cards and arrows explain the change or dependency. The section keeps its rail and spacing. The Flow’s cards supply the surfaces.

```html
<ex-section id="next" title="What’s done / what’s next" tone="note"></ex-section>
<ex-section-item section="next">
  <h4>Import checks</h4>
  <div class="ex-badge-row">
    <ex-badge tone="note">Local fixture passed</ex-badge>
  </div>
  <p>A run against the deployed service is next.</p>
</ex-section-item>
```

## The page Map

A page has at most one `ex-map`. Its `for` names the page scope (normally the `ex-document` id), and it contains exactly one `ex-tree` whose Markdown list is the hierarchy. Place it after the sections, at the end of the scope; when the reader opens it, its tree shows in the shared side panel. For every `ex-section` in the scope, give exactly one top-level list item whose own text links to the section with a fragment-only `#id` href, and write no total in that label: the Map appends each section's total from the same membership the header reads. Other branches may group links to titled items or evidence, and a branch can start closed with `folded:`. IF a Map branch combines `folded:` with a tone or checklist marker, load `trees.md` and return its marker order and literal-marker cases.

The checker reports a missing local target, a duplicated section branch and a typed total on a section label as errors. A missing section branch is an error too, or, when any Map link isn't fragment-only, a warning that the branch can't be established without the deployed address. Either one means the section lacks its branch: give it exactly one top-level branch with a fragment-only `#id` href rather than reading the warning as coverage.

What the reader gets, with no page script, style or overlay from you:

- The Map button sits with the shared reader controls; its tooltip reads "Show or hide Map (M)". Pressing M, upper or lower case, toggles the same panel with the same protections as C for Comments: it ignores the key with Meta, Ctrl or Alt held, a repeat, an event another handler already prevented, composition input, and typing in a field, text area, select or other editable element.
- The Map opens in the one shared, non-modal side panel and replaces Comments there, and opening Comments replaces the Map. Closing returns the panel's contents and the trigger's state.
- A Map link uses ordinary fragment navigation, which reveals a target inside closed disclosures, including on a repeat click after the reader folded it again. Below 900px the panel closes after a local link so the destination is visible; at 760px and below the controls move to the top and the toolbar clears them.

## An example with both destinations

```html
<ex-section id="open" title="For you to decide" holds="needs-owner"></ex-section>
<ex-section id="settled" title="You decided" holds="settled"></ex-section>
<ex-section id="agent" title="Decided without you" holds="decided-by-agent"></ex-section>
<ex-section-item record="D5">
  <ex-choice>
    <ex-option data-option="keep"><template slot="summary">Keep the current value.</template></ex-option>
    <ex-option data-option="change"><template slot="summary">Store the replacement.</template></ex-option>
  </ex-choice>
</ex-section-item>
```

The decision record supplies the question, option IDs and titles. Write the record ID once, on `ex-section-item`. Put the explanation, option summary templates and optional Details templates inside its one native `ex-choice`. Keep all options after the decision, using the same IDs. A ruling or assumption uses the same section item with its authored explanation as direct content. Demistify supplies its title, chips and card surface, and shows the date from settled decision authority.

```html
<ex-section id="assumed" title="Assumed" holds="assumed"></ex-section>
<ex-section-item record="A1"><p>The planned check uses a restart fixture.</p></ex-section-item>
```

Run the typed design checker after editing the page or the record.

## When to stop

Run the matching page or initiative check. Confirm that supplied IDs, links, order and native disclosure states survived. Each section has one declaration and, when the page has a Map, one top-level fragment link. Confirm that each record item has its reachable section declarations.
