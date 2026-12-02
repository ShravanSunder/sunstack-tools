# Demistify reader demo

From the monorepo root, run `pnpm build` and then `pnpm preview`. Open `/experiments/agent-written/reader-demo/index.html` on the preview server, or select **Demistify reader demo** from the app home.

The fictional session-recovery initiative gives the four pages a common example. The Initiative Overview links milestones and projects to details. The Project Overview distinguishes milestone membership from deliverable dependencies, exposes task and check progress, and has a delivery walkthrough. Decisions links two record snapshots for the same choice. Work Log points its verification rows into the full account. Component Examples puts the same badge and table together in four different containers for spacing comparisons.

The build copies the authored pages and fixtures into the PoC app. `navigation.json` supplies the Pages hierarchy, Map, and walkthrough. `records.generated.js` is an illustrative reader fixture in the released record format. Use the typed checker to produce that file for a real project.

Run the demo page check from the root after a build.

```sh
node packages/demistify/bin/demistify.ts check apps/demistify-poc/dist/experiments/agent-written/reader-demo/*.html --site-root apps/demistify-poc/dist
```

The browser suite drives the links, delivery panel, Decisions snapshots, and Work Log evidence at desktop and 390 CSS px.
