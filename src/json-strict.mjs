/** Bounded JSON parser for untrusted local documents and reviewed policy files. */
const MAX_BYTES = 256 * 1024;
const MAX_DEPTH = 64;
const invalid = () => { throw new Error('Invalid JSON document.'); };

function inspectObjectKeys(text) {
  const stack = [];
  const numberToken = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  for (let i = 0; i < text.length; i += 1) {
    const token = text[i];
    if (token === '{' || token === '[') {
      if (stack.length >= MAX_DEPTH) throw new Error('JSON nesting exceeds limit.');
      stack.push(token === '{'
        ? { kind: 'object', keys: new Set(), expectKey: true }
        : { kind: 'array' });
    } else if (token === '}' || token === ']') {
      const parent = stack.pop();
      if (parent?.kind !== (token === '}' ? 'object' : 'array')) invalid();
    } else if (token === ',') {
      const parent = stack.at(-1);
      if (parent?.kind === 'object') parent.expectKey = true;
    } else if (token === '-' || (token >= '0' && token <= '9')) {
      numberToken.lastIndex = i;
      const match = numberToken.exec(text);
      if (!match) invalid();
      const lexeme = match[0];
      const value = Number(lexeme);
      const mantissa = lexeme.split(/[eE]/)[0];
      if (!Number.isFinite(value) || (value === 0 && /[1-9]/.test(mantissa))) {
        throw new Error('JSON number is outside representable range.');
      }
      i = numberToken.lastIndex - 1;
    } else if (token === '"') {
      const start = i;
      i += 1;
      // Skip an entire quoted token; escaped quotes, braces and commas never
      // affect nesting. JSON.parse validates escape grammar after scanning.
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i += 1;
        i += 1;
      }
      if (i >= text.length) invalid();
      const parent = stack.at(-1);
      if (parent?.kind === 'object' && parent.expectKey) {
        let key;
        try { key = JSON.parse(text.slice(start, i + 1)); } catch { invalid(); }
        // Compare decoded key strings so "\u0061" and "a" collide.
        if (parent.keys.has(key)) throw new Error('Duplicate JSON object key.');
        parent.keys.add(key);
        parent.expectKey = false;
      }
    }
  }
  if (stack.length !== 0) invalid();
}

/**
 * JSON.parse collapses repeated names silently. This wrapper scans the raw
 * tokens iteratively, rejects duplicate decoded names in each object and
 * bounds nesting before invoking native parsing for grammar/value semantics.
 * Error messages are generic: never emit text, keys or paths from input.
 */
export function parseStrictJson(text) {
  if (typeof text !== 'string' || text.length > MAX_BYTES ||
      new TextEncoder().encode(text).byteLength > MAX_BYTES) {
    throw new Error('JSON input exceeds size limit or is not text.');
  }
  inspectObjectKeys(text);
  try { return JSON.parse(text); } catch { return invalid(); }
}
