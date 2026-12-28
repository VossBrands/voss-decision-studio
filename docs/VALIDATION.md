# Verification record

## Historical v0.1 private prototype — automated evidence

- Node 24.24.0 Linux: 83/83 passed; Node 26.13.1 Windows: 83/83 passed. No skipped tests, no dependency installation.
- Independent numerical spot test: 450 fully synthetic decision documents; 4,050 score/range comparisons against endpoint enumeration and 28,350 discrete sensitivity score checks passed. These supplemental checks are not counted in the 83 checked-in tests.
- Independent review corrected draft-loss risk, pending invalid edits, numeric underflow, malformed UTF-8 import, tie wording, and CRLF-safe inline hash generation.

## Historical v0.1 real-browser evidence

Existing Microsoft Edge 159.0.4402.78 on Windows, isolated profile, actual local preview and standalone local HTML, fictional presets only. The explicit browser smoke script exercises real page DOM interaction, 1536×1100 and 390×844 layout, point leader, weight-driven leader change, invalid edit rejection, incomplete/uncertain rows, robust result, JSON/ADR export, rejected/accepted import, blank/add forms, mobile overflow and offline HTML interaction. 11 observed requests, zero external requests, blocked requests or browser errors. Screenshots show the actual prototype. Keyboard focus restoration is exercised in DOM tests; physical keyboard traversal and screen-reader compatibility are not certified.

```sh
# Existing trusted Chromium/Edge path via BROWSER_EXE; no download/install.
node scripts/browser-smoke.mjs
```

A fresh QA_OUT directory is required for repeat browser smoke to avoid overwriting evidence. Offline preview may be generated with `node scripts/pack-standalone.mjs decision-preview.html`; serve locally if browser file preview does not execute scripts. No third-party Site or public hosting was provisioned for this historical v0.1 local smoke.

## Historical v0.1 release gate

The v0.1 candidate was kept private and unlicensed for public distribution pending concept review. All comparison numbers in fixtures are fictional; results are not vendor benchmarks or independent verification. No ranking is an automatic approval.

## v0.2 regression guard candidate evidence

- Full Linux Node 24.24 suite: 155/155 passed. On Windows Node 26.13, the isolated browser smoke passed; CLI special-file/symlink checks unavailable on some Windows permission configurations may be skipped explicitly. No assertion failures.
- Checked-in fictional examples exercised the actual CLI: passing baseline + candidate exits 0; changed audit coverage exits 1 (review), with definition intact and four decision assertions failing. Invalid inputs exit 2. No input code is executed.
- Edge 159.0.4402.78 in an isolated browser profile verified both local preview and the standalone HTML, 14 observed local/file requests, zero external requests blocked or observed, zero browser errors. Baseline created with a robust selected alternative, exported, candidate changed, REVIEW appeared, export compared, reset restored PASS, baseline cleared/reimported, mobile viewport and offline guard exercised. Captures: guard-pass.png and guard-review.png.
- Comparison with related public concepts is in PRIOR-ART.md. Differentiation is a reproducible decision regression policy, not a uniqueness, security or patentability claim.
- The original acceptance gates required exact CI, history/privacy review and verified publication. See the public release evidence below for the subsequent outcome.

## Public v0.2.0 release evidence

The [v0.2.0 prerelease](https://github.com/VossBrands/voss-decision-studio/releases/tag/v0.2.0)
is published under the repository's MIT license. The tag resolves to
`4dc42fb853f89c97dfee30cb03bb8ac01f9dbaa5`, which was also the main revision
when this documentation check began.

- GitHub [release-commit CI](https://github.com/VossBrands/voss-decision-studio/actions/runs/51838027559):
  job `validate-and-test` succeeded on Node.js 22.24.0 (155 passed, zero failed,
  zero skipped in the job log).
- The release-linked [GitHub Pages run](https://github.com/VossBrands/voss-decision-studio/actions/runs/51840458321)
  reports successful build, deploy and build-status jobs.
- On 2026-12-28 the [public demo](https://vossbrands.github.io/voss-decision-studio/)
  loaded in a fresh browser without sign-in and presented the v0.2 experimental
  workbench, fictional example, and guard controls. No decision edits, imports,
  exports or new end-to-end tests were performed during this availability check.
- The release notes report the original hosted browser smoke and audit of the
  examined source history for credential indicators. That audit was not repeated
  by this documentation maintenance task, and does not establish absolute safety.
- Documentation-only maintenance candidate: the unchanged automated suite
  ran on Linux Node.js 24.24.0 with 155/155 passing, zero failures or skips.
  This is local regression evidence, not a new deployment or hosted CI result.

These results describe the indicated revision and observed demo only. A later
source revision, hosting configuration or browser requires separate validation.
