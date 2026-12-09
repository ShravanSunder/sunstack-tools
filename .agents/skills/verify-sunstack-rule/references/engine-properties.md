# Engine properties and decoded-field boundaries

This manual route verifies a declared current source/CLI/SDK candidate. Its oracle is `crates/sunstack-evidence/docs/html-evidence.md` (whole-token and exact decoded comparisons), `RequestBudgetSettings`/`TokenAccounting` in the decisions contract, and the exact span and saved-report contracts those entry points expose. It does not replay old version-pinned routes or make provider calls.

## Target and readiness

Pin the source commit, a clean/quiescent checkout, toolchain, CLI bytes and matching SDK wrapper/addon. Inspect the selected test owner and its assertions before reusing a suite receipt. Use the macOS SDK prefix in SKILL.md and `cargo gc` when installed. Keep stdout/stderr, exits, nextest IDs, Hegel seed/reproduction blobs and statistics in the assignment evidence directory. Set `HEGEL_DATABASE` to an owned evidence path so counterexamples survive cleanup. Do not suppress health checks or constrain a failed domain to obtain green.

## Native laws

From the monorepo root, run the selected owners through the existing runner:

```sh
HEGEL_STATISTICS=1 HEGEL_DATABASE=<owned-evidence>/hegel-examples cargo gc nextest run --locked -p sunstack-decisions -p sunstack-evidence --lib
```

The adjacent owners are `request_budgeting_test.rs`, `document_text_projection_test.rs`, `html_decoded_text_test.rs` and `text_token_matching_test.rs`. Read their compiled case count and report the actual run statistics. Budget admission compares full-width arithmetic with a widened independent model; its exact caps, accounting/overflow payloads and admitted bytes must agree. Text properties assert exact raw/decoded values, malformed/non-string refusal and all overlapping Unicode occurrences. Pins preserve the regressions at each exact boundary. A zero-case run proves nothing. Sensitivity to deliberate wrong implementations is separate evidence; never report a deliberate break made later as tests-first history.

## Real boundaries retained

Reuse a same-target workspace pass when it executed these owners; otherwise select them with nextest's existing `-E` test filter:

- `sunstack::lint_commands` exact_text_fields and incomplete_diagnostics: named-file/record selection, original spans, exact membership and stderr/exits.
- `sunstack::rulebook_lint_process` admission_diagnostics: ordinary/case preparation, source/request hashes, native counts and saved show.
- evidence document_fields and target_loading regressions: raw filtering/attachment before decoding, dependent capture and decoded target values in asking views.
- rules selection_run regression: execution-time native admission diagnostics survive selection projection.

These tests keep the real consumer boundaries that pure properties cannot prove. A passing controlled backend establishes payload/transport mechanics, not model judgment accuracy.

## Installed SDK

Build the candidate with the repository's existing SDK scripts, then use the current installed-consumer driver described in [SDK journeys](sdk-journeys.md). Read the driver's output and native contract rather than accepting import/version alone. Run the SDK suite against that matching addon; `document-fields.test.ts` checks decoded configuration, exact membership, cross-record negatives, measurement and saved roots. The generated wrapper, addon and contract revision must agree. Current platform coverage comes from the workflow and native-binding definitions, not a copied historical cell count.

## Return and cleanup

Report the source/artifact identities, generated and pinned cases separately, real-boundary results, exits and unobserved platforms/provider work. Keep counterexamples and raw failed receipts. Stop only processes this observation started and remove only owned rebuildable output after preserving proof. One full passing suite may serve every matching selected native route; add no redundant manual execution for already-decided behavior.
