# Verified private candidate

## Automated evidence

- Node 24.24.0 Linux: 83/83 passed; Node 26.13.1 Windows: 83/83 passed. No skipped tests, no dependency installation.
- Independent numerical spot test: 450 fully synthetic decision documents; 4,050 score/range comparisons against endpoint enumeration and 28,350 discrete sensitivity score checks passed. These supplemental checks are not counted in the 83 checked-in tests.
- Independent review corrected draft-loss risk, pending invalid edits, numeric underflow, malformed UTF-8 import, tie wording, and CRLF-safe inline hash generation.

## Real-browser evidence

Existing Microsoft Edge 159.0.4402.78 on Windows, isolated profile, actual local preview and standalone local HTML, fictional presets only. The explicit browser smoke script exercises real page DOM interaction, 1536×1100 and 390×844 layout, point leader, weight-driven leader change, invalid edit rejection, incomplete/uncertain rows, robust result, JSON/ADR export, rejected/accepted import, blank/add forms, mobile overflow and offline HTML interaction. 11 observed requests, zero external requests, blocked requests or browser errors. Screenshots show the actual prototype. Keyboard focus restoration is exercised in DOM tests; physical keyboard traversal and screen-reader compatibility are not certified.

```sh
# Existing trusted Chromium/Edge path via BROWSER_EXE; no download/install.
node scripts/browser-smoke.mjs
```

A fresh QA_OUT directory is required for repeat browser smoke to avoid overwriting evidence. Offline preview may be generated with `node scripts/pack-standalone.mjs decision-preview.html`; serve locally if browser file preview does not execute scripts. No third-party Site or public hosting is provisioned.

## Release gate

The v0.1 candidate was kept private and unlicensed for public distribution pending concept review. All comparison numbers in fixtures are fictional; results are not vendor benchmarks or independent verification. No ranking is an automatic approval.

## v0.2 regression guard release candidate

- Full Linux Node 24.24 suite: 155/155 passed. On Windows Node 26.13, the isolated browser smoke passed; CLI special-file/symlink checks unavailable on some Windows permission configurations may be skipped explicitly. No assertion failures.
- Checked-in fictional examples exercised the actual CLI: passing baseline + candidate exits 0; changed audit coverage exits 1 (review), with definition intact and four decision assertions failing. Invalid inputs exit 2. No input code is executed.
- Edge 159.0.4402.78 in an isolated browser profile verified both local preview and the standalone HTML, 14 observed local/file requests, zero external requests blocked or observed, zero browser errors. Baseline created with a robust selected alternative, exported, candidate changed, REVIEW appeared, export compared, reset restored PASS, baseline cleared/reimported, mobile viewport and offline guard exercised. Captures: guard-pass.png and guard-review.png.
- Comparison with related public concepts is in PRIOR-ART.md. Differentiation is a reproducible decision regression policy, not a uniqueness, security or patentability claim.
- The public experimental release is owner-authorized subject to exact CI, history/privacy audit and verified publication. The final CI and publication outcome are recorded in the pull request. No public source or demo availability is claimed before those checks.
