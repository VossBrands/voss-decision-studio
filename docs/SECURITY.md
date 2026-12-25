# Security and privacy

This tool is designed for local processing of fictional
decision documents. It has no operating backend, login, telemetry or
external data-fetching runtime.

## Data boundary

Validate imports before analysis or display. The model must reject
unsupported fields, properties with accessors, inherited data, bad IDs,
duplicate records, missing or unexpected rating pairs, nonfinite numbers,
inconsistent bounds and oversized documents. Never evaluate document text
as executable code or follow imported network addresses or file paths.

Use textual DOM APIs for document-controlled content and avoid dynamic raw
HTML. Report Markdown should preserve input as literal data and never
construct links or HTML from it. Recompute report analysis from the validated
document rather than serialize caller-supplied metadata or stale results.

The source document and assessment export may contain decisions, internal
criteria, measurements, and evidence. Do not assume "local-first" prevents
you from manually sending or publicly committing a sensitive file. Be
deliberate about imports, exports, logs, and screenshots. Do not include
secrets or actual private decision content in sample data.

## Guard baseline and local CLI

Treat an imported baseline as an untrusted, unsigned document, not a
trusted authorization. Validate its exact schema and selected policy,
validate the embedded decision document, and recompute the baseline and
candidate assertions using the local engine. A baseline import must fail
when its embedded decision fails its own policy. An apparently passing
verdict is still only a model decision-support result.

Decision source files are bounded to 128 KiB and baseline files to 256 KiB.
The CLI must read regular local files, reject oversized or invalid UTF-8
input and avoid publishing raw error paths or private data in diagnostics.
It does not execute any data, contact external sources, write files, or
replace the baseline. No automated approval is introduced by using the CLI
in a review workflow.

A baseline contains the complete original decision model, including
potentially confidential notes and measurements. A candidate and baseline
must be reviewed as source documents before distribution. A guard report
omits raw before/after evidence text and rating values in its cell-change
list, but identifiers, selected alternative, scores and leader IDs may
still reveal private information. Do not consider a minimized report
anonymous or safe to publish automatically.

For traceability record the reviewed baseline and candidate revisions in
an authorized private version-control workflow. This format is not tamper-proof and has no
cryptographic signing or independent proof of provenance; a reviewer must
verify that the baseline policy was explicitly approved and has not been
silently weakened. Review file permission and privacy boundaries before
running the CLI against private data, and do not forward its output to
external automation without authorization.

## Preview

Use the loopback preview only for local development, from a trusted
checkout. Restrict serving to intended application assets; never turn it into
arbitrary file access, a reverse proxy, a remote upload endpoint or a
production server. Block unsupported routes and avoid serving repository
metadata, credentials, logs, fixtures or local/private documents.

## Decision safety

A score is not independent factual verification. Document uncertain and
missing evidence, threshold behavior and modeling limitations. Do not
represent the tool as an autonomous decision-maker, compliance verifier, or
guarantee of optimized outcomes. Use qualified review for consequential
decisions.

## Release gate

Do not publish, license for distribution or provision external hosting
without explicit owner approval. Before any approved release, verify exact
source, history, branches and tags, metadata, logs, artifacts, test data,
screenshots, license and provenance; check actual runtime and browser
behavior, resource bounds and public-facing disclosures. Record observed
results with unresolved limitations. No public visibility, external access,
ongoing service or certification is implied by a local test pass.

Decision and baseline imports reject duplicate textual object keys before normalization; malformed JSON does not echo raw data.
