# Demistify reader demo

From the monorepo root, run `pnpm build` and then `pnpm preview`. Open `/experiments/agent-written/reader-demo/index.html` on the preview server, or select **Demistify reader demo** from the app home.

The fictional session-recovery initiative gives the four pages a common example. The Initiative Overview links milestones and projects to details. The Project Overview distinguishes milestone membership from deliverable dependencies, exposes task and check progress, and has a delivery walkthrough. Decisions links two record snapshots for the same choice. Work Log points its verification rows into the full account. Component Examples puts the same badge and table together in four different containers for spacing comparisons.

The PoC build calls the reusable page layouts with the example records in `src/experiment-builders/reader-demo-records.ts` and writes the HTML under `dist/experiments/agent-written/reader-demo/`. Change the source records or the corresponding layout and rebuild to update the preview. `navigation.json` supplies the Pages hierarchy, Map, and walkthrough. The fixture’s record bindings use the same registration script as the typed checker. `components.html` is an authored comparison page.

Run the demo page check from the root after a build.

```sh
node packages/demistify/bin/demistify.ts check apps/demistify-poc/dist/experiments/agent-written/reader-demo/*.html --site-root apps/demistify-poc/dist
```

The browser suite drives the links, delivery panel, Decisions snapshots, and Work Log evidence at desktop and 390 CSS px.
