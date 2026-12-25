import { normalizeDocument } from "./model.mjs";
import { evaluate } from "./engine.mjs";

/**
 * Mark document-controlled text as literal inline code, not Markdown syntax.
 * Choose a fence impossible to terminate using the supplied text. Eliminate
 * line breaks and HTML metacharacters in the source as additional defenses.
 * Escape control, bidi-override and invisible formatting characters visibly.
 */
function literal(value) {
  const source = String(value).replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u202f<>&]/gu, (char) => {
    const hex = char.codePointAt(0).toString(16).padStart(4, "0");
    return "\\u" + hex;
  });
  const longest = Math.max(0, ...(source.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return fence + " " + source + " " + fence;
}

function number(value) {
  return value === null ? "unknown" : String(value);
}

function score(value) {
  return value === null ? "not available" : value.toFixed(2);
}

function idList(ids) {
  return ids.length === 0 ? "none" : ids.map(literal).join(", ");
}

/**
 * A caller may already hold a UI evaluation, but its origin is not part of
 * this trust boundary. Recompute from a validated copy; do not echo caller
 * supplied analysis, metadata, or extensions.
 */
function reportInput(doc) {
  const document = normalizeDocument(doc);
  return { document, analysis: evaluate(document) };
}

export function markdownReport(doc, _result) {
  const { document, analysis } = reportInput(doc);
  const lines = [
    "# Decision assessment",
    "",
    "## Decision context",
    "",
    "- Title: " + literal(document.title),
    "- Context: " + literal(document.context),
    "",
    "This is a local decision-support report based solely on entered values.",
    "The evidence has not been independently verified. No decision is automatically approved.",
    "",
    "## Scoring criteria",
    ""
  ];

  if (document.criteria.length === 0) lines.push("No criteria entered.", "");
  for (const criterion of document.criteria) {
    const threshold = criterion.threshold === null
      ? "none"
      : (criterion.direction === "benefit" ? "at least " : "at most ") + number(criterion.threshold);
    lines.push(
      "- " + literal(criterion.name) + " (" + literal(criterion.id) + ")",
      "  - Direction: " + criterion.direction,
      "  - Weight: " + number(criterion.weight),
      "  - Normalization bounds: " + number(criterion.min) + " to " + number(criterion.max),
      "  - Unit: " + literal(criterion.unit),
      "  - Hard threshold: " + threshold
    );
  }

  lines.push(
    "",
    "## Results",
    "",
    "- Total weight: " + number(analysis.weightTotal),
    "- Point-score leaders (IDs): " + idList(analysis.leaders),
    "- Conditional robust leader (ID): " + (analysis.robustLeader === null ? "not established" : literal(analysis.robustLeader)),
    "",
    "Leader labels describe the model, not a business approval. A robust leader",
    "is conditional on explicitly entered ranges, weights and modeled threshold behavior.",
    "Point-only ratings do not establish certainty. Displayed numerical scores are rounded to two decimal places.",
    ""
  );

  if (analysis.rows.length === 0) lines.push("No options entered.", "");

  // Use a fixed index rather than prototype-bearing keys supplied by the
  // document. Validation ensures every option/criterion pair has a rating.
  const ratings = new Map(document.ratings.map((rating) => [
    rating.optionId + ":" + rating.criterionId, rating
  ]));
  const options = new Map(document.options.map((option) => [option.id, option]));
  const criteria = new Map(document.criteria.map((criterion) => [criterion.id, criterion]));

  for (const row of analysis.rows) {
    const option = options.get(row.id);
    lines.push(
      "### Option " + literal(row.name) + " (" + literal(row.id) + ")",
      "",
      "- Note: " + literal(option.note),
      "- Status: " + row.status,
      "- Point score: " + score(row.score),
      "- Scenario interval: " + score(row.lower) + " to " + score(row.upper),
      "- Failed thresholds: " + idList(row.failed),
      "- Uncertain thresholds: " + idList(row.uncertain),
      "- Missing required ratings: " + idList(row.missing),
      "- Evidence entries: " + number(row.evidenceCount),
      "",
      "#### Ratings and evidence",
      ""
    );

    if (row.contributions.length === 0) lines.push("No ratings to display.", "");
    for (const contribution of row.contributions) {
      const criterion = criteria.get(contribution.criterionId);
      const rating = ratings.get(row.id + ":" + contribution.criterionId);
      const range = rating.low === null
        ? "not supplied (point-only if a value exists)"
        : number(rating.low) + " to " + number(rating.high);

      lines.push(
        "- " + literal(criterion.name) + " (" + literal(criterion.id) + ")",
        "  - Entered value: " + number(rating.value),
        "  - Explicit range: " + range,
        "  - Normalized value: " + score(contribution.normalized),
        "  - Weighted contribution: " + score(contribution.contribution),
        "  - Evidence: " + (rating.evidence.trim().length === 0 ? "not supplied" : literal(rating.evidence))
      );
    }
    lines.push("");
  }

  lines.push("## Interpretation notes", "");
  if (analysis.notes.length === 0) lines.push("- No additional model notes.");
  for (const note of analysis.notes) lines.push("- " + literal(note));

  lines.push(
    "",
    "## Review before making a decision",
    "",
    "- Confirm the alternatives, criteria, weights, normalization bounds and threshold definitions.",
    "- Check that evidence is current, relevant and comparably measured across alternatives.",
    "- Add explicit uncertainty intervals or mark unknown inputs as unknown; never replace them with guessed zero values.",
    "- Investigate exclusions and uncertain threshold crossings rather than accepting an attractive score.",
    "- Keep the accountable decision-maker's approval and external due diligence separate from this calculation.",
    "",
    "This report preserves a model assessment, not a verified vendor comparison or guarantee."
  );

  return lines.join("\n") + "\n";
}

export function jsonReport(doc, _result) {
  const { document, analysis } = reportInput(doc);
  return JSON.stringify({ version: 1, document, analysis }, null, 2) + "\n";
}
