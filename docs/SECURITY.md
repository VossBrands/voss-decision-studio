# Security and privacy

This private prototype is designed for local processing of fictional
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

## Private prototype release gate

Do not publish, license for distribution or provision external hosting
without explicit owner approval. Before any approved release, verify exact
source, history, branches and tags, metadata, logs, artifacts, test data,
screenshots, license and provenance; check actual runtime and browser
behavior, resource bounds and public-facing disclosures. Record observed
results with unresolved limitations. No public visibility, external access,
ongoing service or certification is implied by a local test pass.
