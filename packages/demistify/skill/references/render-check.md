# Explicit rendering checks

For a requested render check or a concrete rendering defect, work from the directory containing the affected pages and their local assets. Use the matching CLI prefix in the main guide with `check --render overview.html`. Pass explicit HTML files. The current directory must resolve Playwright and have its Chromium browser available. If they are missing, install them in the authoring workspace:

```sh
pnpm add -D playwright
pnpm exec playwright install chromium
```

Chromium checks the page at 1400 and 390 CSS pixels. The command reports local link and fragment failures, page overflow, visible components with render failures, and raw markup in table cells. Fix the listed file and viewport, then rerun the command.
