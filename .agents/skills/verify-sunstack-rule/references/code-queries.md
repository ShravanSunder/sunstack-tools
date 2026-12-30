# Code queries and static policies

The query sections of the CLI and SDK READMEs at the declared revision supply the expected behavior. Keep native and portable observations separate. No credential or provider is needed.

## Native

Pin the commit, CLI, wrapper and addon hashes, Node version and platform. From the repository root, use the candidate install procedure in the SDK workflow. Run `node packages/sdk/scripts/installed-consumer-check.ts --tarballs <absolute-directory> --evidence <new-absolute-directory>` against the built packages. Check `query-code.log` for two files, three arguments in order (allowed, a, b) and two findings on the same line of panel.ts. The allowed file remains in the matches.

With the pinned CLI, run `sunstack query -l TypeScript -p 'fetch($ARG)' --root <consumer>/query-root 'src/**/*.ts'`. Compare the actual paths and byte slices with the SDK result. Use the SDK snapshot test in `packages/sdk/tests/code-query.test.ts` for the separate claim about applying a policy after a source edit. Check a missing pattern in a real file (complete, exit 0), a missing glob (no_files, exit 3) and a match cap below the actual count (incomplete, exit 3). An empty scope cannot establish a pass.

## Portable

Run the SDK workflow step “Exercise TypeScript queries with Wasm and no native addon” from the declared commit in a fresh directory. It installs the wrapper without optional addons, sets up the parser dependencies, strictly compiles the consumer and runs it. Check `scripts/verify/sunstack-rule/sdk/portable-query.mts` for the fixed observations. Missing grammar must be refused before registration. After registration, require exact text, SHA-256 and UTF-8 positions after caller mutation, path exceptions, sequence captures, invalid encoding, limit and cancellation handling.

For parity, give both hosts identical relative paths, selectors and original bytes. Compare whole results and findings, including all capture names. Use a structural rule with a comment between callee and arguments, an emoji before a call, a trailing comma and two calls on one line. A parser label masquerading as a named capture must fail the comparison. Record the target, exits, compiler output, differences and any missing host proof. A Node Wasm observation leaves browser and Worker behavior open. Remove only owned scratch after saving the receipts.
