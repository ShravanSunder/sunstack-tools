# Sections, native disclosures and Map

Use the matching built library and PoC. From the monorepo root, run `node apps/demistify-poc/scripts/verify-story-map.ts`. The command snapshots the complete build and runs the permanent section, disclosure, Map and keyboard cases. It does not build the project or install Chromium.

## Observe the reader

- On the authored example, compare the section headers and Map totals to the number of placed section items. Add and remove an item in the integration fixture to verify both totals update.
- Follow a Map link into a closed native disclosure. Check that its parent disclosure opens, unrelated entries stay closed, and the target clears the sticky section header. Close the target and follow the same link again.
- Open Comments after Map and then reopen Map. Check the same reader controls keep their state and Escape restores focus. Check shortcut ownership during text entry and at desktop/phone widths.
- Check native text selection, keyboard disclosure activation, rich content and evidence links. At 1280 and 390 CSS px in both themes, inspect the section geometry and confirm there is no page-level horizontal scrolling.

The checker exercises authored placement and Map targets. A matching built CLI rejects retired tags and points authors to supported markup. The browser tests exercise registered components and the reader interactions. Keep the source/build identifiers, the snapshot, actual case counts, exit status, screenshots and any unobserved native-host or release behavior.
