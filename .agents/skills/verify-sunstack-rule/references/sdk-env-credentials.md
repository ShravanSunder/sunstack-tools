# SDK environment-only credential acquisition

This lasting journey checks environment-only credential acquisition across all four public Node SDK inference entry points (`run`, model-backed `inspect`, direct `evaluateRules`, and admitted-rule-set `evaluateRules`). Its adopted source is the owner request and contract recorded in `docs/wip/2026-12-07-sdk-environment-credentials.md` (7 December 2026).

Status: **operable on macOS arm64** (exercised against workspace candidate `a233f99fb4d9929c357f0318753b862f2f21ce52`, `0.25.0` / rev `24`, exit `3` partial coverage). Repeat per declared target; apparatus checks qualify the driver and oracles only and are not product proof.

## What this journey verifies

- **Environment-only precedence:** SDK inference reads the first nonblank value from `SUNSTACK_OPENROUTER_API_KEY`, then `OPENROUTER_API_KEY`. Whitespace-only values count as absent. Keys are never printed or returned in outcomes.
- **All four SDK inference entry points:** `@sunstack/sdk` `run`, model-backed `@sunstack/sdk` `inspect`, direct `@sunstack/sdk/rules` `evaluateRules`, and admitted `loadRuleSet` + `evaluateRules`.
- **Missing-credential outcomes and actionable feedback:** When neither variable is nonblank, `run` returns `incomplete` (preserving exact mechanical findings, marking judged rules `credential_unavailable`, recording zero HTTP/model requests, and including a `credential_missing` diagnostic); model-backed `inspect` returns `invalid` with `credential_missing`; direct and admitted `evaluateRules` return `invalid` diagnostics. Every missing-credential message names both `SUNSTACK_OPENROUTER_API_KEY` and `OPENROUTER_API_KEY`, states that SDK calls do not read Keychain, and omits CLI Keychain-save or approval instructions.
- **Preserved keyless and data-only boundaries:** `check`, static `inspect`, `loadRuleSet`, `prepareRules`, `inspectEvidence`, and pre-aborted cancellation succeed with zero HTTP. Adding a secret/credential field to `Configuration` / `decision_model` is refused as `unknown_field`.

## Prerequisites and target declaration

Declare a clean quiescent product commit and fresh matched native addon before running. The driver accepts a strict target JSON (`envCredentialsTargetSchema` in `scripts/verify/sunstack-rule/sdk-env-credentials/env-credentials-target.ts`) in either mode:

- `kind: "workspace"`: pins `sourceRoot`, full 40-char `commit`, `packageRoot`, `entry` (`dist/index.js`), `rulesEntry` (`dist/rules.js`), `addon` (`npm/<cell>/sunstack-sdk.<cell>.node`), their SHA-256 digests (`entrySha256`, `rulesEntrySha256`, `addonSha256`), `release`, `contractRevision`, and host `platform`/`arch`/`libc`.
- `kind: "installed"`: extends `sdkTargetSchema` (`scripts/verify/sunstack-rule/sdk/sdk-target.ts`) with `kind: "installed"`, `rulesEntry`, and `rulesEntrySha256` for a freshly packed external consumer.

Readiness requires matching Node 26, platform/arch/libc, clean product source at `commit`, verified SHA-256 digests, addon resolution matching the pinned `.node` file, and `contractInfo()` matching `release`, `contractRevision`, and Rust target triple. The driver refuses inherited `SUNSTACK_OPENROUTER_API_KEY` and `OPENROUTER_API_KEY`, sets `SUNSTACK_CREDENTIAL_STORE=off` in-process so real Keychain is never touched even on a regressed build, uses synthetic loopback tokens only, and restores touched environment variables on exit.

## Run the driver

From the monorepo root:

```sh
node scripts/verify/sunstack-rule/sdk-env-credentials/verify-sdk-env-credentials.ts --help
node scripts/verify/sunstack-rule/sdk-env-credentials/verify-sdk-env-credentials.ts \
  --target <absolute-target.json> \
  --evidence <new-absolute-evidence-directory>
```

## Deciding observations

| Case | Entry points exercised | Expected observation |
| --- | --- | --- |
| Keyless controls | `run` (mechanical), `check`, static `inspect`, `inspectEvidence`, direct & admitted `prepareRules`, `loadRuleSet`, pre-aborted `run` | Every keyless control completes/cancels normally with zero loopback HTTP requests. |
| Data-only config | `check` with extra `decision_model.api_key` | Refused as `invalid` with `unknown_field` diagnostic and zero HTTP. |
| `SUNSTACK_OPENROUTER_API_KEY` only | `run`, model `inspect`, direct & admitted `evaluateRules` | Each entry authenticates with `Authorization: Bearer <namespaced>` (recorded as safe label `namespaced`) and completes. |
| `OPENROUTER_API_KEY` only | `run`, model `inspect`, direct & admitted `evaluateRules` | Each entry authenticates with `Authorization: Bearer <fallback>` (label `fallback`) and completes. |
| Both variables set | `run`, model `inspect`, direct & admitted `evaluateRules` | `SUNSTACK_OPENROUTER_API_KEY` wins on every entry (label `namespaced`). |
| Whitespace-only `SUNSTACK_OPENROUTER_API_KEY` + `OPENROUTER_API_KEY` | `run`, model `inspect`, direct & admitted `evaluateRules` | Blank namespaced value falls back to `OPENROUTER_API_KEY` (label `fallback`). |
| Both absent & both whitespace-only | `run`, model `inspect`, direct & admitted `evaluateRules` | Zero HTTP; `run` returns `incomplete` with exact mechanical parity, `credential_unavailable` results/counts, and `credential_missing` diagnostic; `inspect` returns `invalid` (`credential_missing`); direct/admitted `evaluateRules` return `invalid`. All messages name both variables, state SDK does not read Keychain, omit Keychain-save/approval advice, and leak no tokens. |

## Required joins outside this driver

The driver exits `3` for partial coverage because public loopback runs cannot close four boundaries alone:

1. **No OS-store access when store is enabled:** Join native Rust injected store-trap and acquisition-policy tests at `provider_credentials` and all four SDK host entries (`sdk_host::run`, `sdk_host::inspect`, `host_services::general_rules`) proving no Keychain/Secret Service call happens with `store_enabled = true` (including interactive terminals).
2. **CLI fallback retention:** Join CLI/Rust injected-store-seam proof showing CLI `lint`, `exec`, and `credentials save` keep `SUNSTACK_OPENROUTER_API_KEY` -> `OPENROUTER_API_KEY` -> OS-store behavior without touching personal credentials.
3. **Hosted inference:** Controlled loopback proves local routing, headers, and typed outcomes only, not hosted OpenRouter inference.
4. **Other platform cells:** Running on one host cell does not prove other OS/architecture/libc cells.

## Apparatus checks

From the monorepo root (no Rust compilation required):

```sh
pnpm exec tsc -p scripts/verify/sunstack-rule/tsconfig.json
pnpm exec oxlint --type-aware --type-check --tsconfig scripts/verify/sunstack-rule/tsconfig.json --max-warnings 0 scripts/verify/sunstack-rule/sdk-env-credentials/*.ts
pnpm exec oxfmt --check scripts/verify/sunstack-rule/sdk-env-credentials/*.ts
pnpm exec vitest run scripts/verify/sunstack-rule/sdk-env-credentials/
```

## Evidence and owned cleanup

Supply a new absolute `--evidence` directory outside `sourceRoot` (and outside `consumerRoot` in `installed` mode). The driver writes `target.json`, `native-contract.json`, `observations.json`, `controlled-http.json` (redacted header labels only, never raw Authorization headers), and `receipt.json` (or `failure.json` on error). Teardown closes only the owned loopback listener and restores `SUNSTACK_OPENROUTER_API_KEY`, `OPENROUTER_API_KEY`, and `SUNSTACK_CREDENTIAL_STORE`. Reopen `receipt.json` after exit to verify evidence survived.
