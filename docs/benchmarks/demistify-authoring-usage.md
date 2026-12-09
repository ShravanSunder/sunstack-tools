# Demistify authoring usage tracker

Use this tracker to compare authoring costs as Demistify changes. Measure the files an author reads and writes, the model’s recorded token usage, and whether the result works in the browser.

![Four bar charts showing reader source and model output for historical Luna pairs and two stages of the Terra Project Overview run](demistify-authoring-usage.png)

## Measured runs

The October [Session recovery benchmark](demistify-authoring-2026-10-17.md) has matched raw HTML/CSS/JS and Demistify 1.2.0 runs for Luna high and Luna xhigh. At high effort, Demistify reduced reader source from 5,963 to 3,487 tokens while model output rose from 11,899 to 19,230 tokens. At xhigh effort, reader source and model output both fell. The [original dataset](demistify-authoring-2026-10-17.json) retains all six runs, including Sol.

The November Project Overview trial has one fresh Terra authoring session on a local Demistify 1.46.0 preview. There is no matched Luna result for this fixture yet. Each row below is a checkpoint in the same Terra session.

| Checkpoint | Reader source bytes | Reader source tokens | Uncached input tokens | Cached input tokens | Output tokens | Reasoning tokens within output |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First handback | 6,933 | 1,962 | 53,283 | 292,480 | 3,266 | 209 |
| After one correction | 7,045 | 1,989 | 57,242 | 635,776 | 4,208 | 262 |

Terra’s initial project data and guide were 4,357 and 5,482 bytes respectively, or 1,170 and 1,386 source tokens. The author also consulted component references. The first draft rendered the correct dependency arrows, membership links, and details sidebar. It omitted the core acceptance count and targeted a hidden tab panel directly, so the last walkthrough stop did not open the directory. One follow-up added the count and targeted the table inside the tab. It consumed **942 additional output tokens** and added **27 reader-source tokens**. The static checks passed on both handbacks. After the correction, all four walkthrough stops passed in Chrome at 1,800 and 390 CSS px.

The [tracking data](demistify-authoring-usage.json) stores aggregate measurements and fingerprints of the initial inputs. Reader-source tokens are counts of the delivered HTML, CSS, or JavaScript using `js-tiktoken@1.0.21` with `o200k_base`. Model usage comes from Codex’s cumulative counters at each handback. Uncached input is total input minus cached input. Output includes reasoning. Host system context, tool calls, and the author’s own checks contribute to usage. Parent verification, billing, and library asset transfer are outside these measurements.

## Add a comparable run

1. Freeze the brief, project data, completion rubric, and Demistify build and guide. Keep their version or digest with the run. Use the same fixture and evidence requirements for each model. When measuring a library change, vary the library and its matching guide while keeping the task and project records fixed.
2. Start a fresh Terra and Luna session for each matched setting. Record the exact model, effort, harness, and any change to the handoff. Record each run independently. Omit an unrun comparison or a checkpoint missing either plotted token count. Record the gap in the handback so it remains visible.
3. Capture the first handback before feedback. Record its source bytes and tokens, cumulative model input/cache/output counters, and static and browser results. Record the next checkpoint separately after any correction.
4. Compare graph relationships, sidebar contents, plan links, the directory reveal, and viewport containment against the same source. Append the aggregate row to the tracker and regenerate the figure. Preserve raw usage receipts in their existing private location.

The figure groups results by fixture. It can show whether an approach used fewer tokens in a particular pair. It takes repeated runs on the same fixture to assess reliability or trends across versions.

Regenerate from the monorepo root:

```sh
uv run --isolated --no-project --python 3.13 --with matplotlib==3.10.7 --with pydantic==2.11.10 python docs/benchmarks/plot_demistify_authoring_usage.py
```
