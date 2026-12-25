import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStrictJson } from '../src/json-strict.mjs';

test('strict parser preserves valid escaped strings, delimiters, arrays and distinct object scopes', () => {
  const source = {
    text: 'literal commas, braces {[]}, backslash \\, and quote "',
    objects: [{ same: 'first' }, { same: 'second' }],
    nested: { same: { same: true } },
    special: JSON.parse('{"__proto__":1,"constructor":2}'),
  };
  assert.deepEqual(parseStrictJson(JSON.stringify(source)), source);
  assert.deepEqual(parseStrictJson(' { "\\u0061" : 1, "b" : [false, null, -1.5e3] } '),
    {a:1,b:[false,null,-1500]});
});

test('duplicate keys are rejected at every depth, including escaped-equivalent and prototype-like keys', () => {
  for (const source of [
    '{"secret":1,"secret":2}',
    '{"a":1,"\\u0061":2}',
    '{"outer":{"x":0,"x":1}}',
    '[{"x":1},{"y":0,"y":1}]',
    '{"__proto__":1,"__proto__":2}',
    '{"𐐀":1,"\\ud801\\udc00":2}',
    '{"quote\\\"":1,"quote\\u0022":2}',
  ]) assert.throws(() => parseStrictJson(source), error =>
    error.message === 'Duplicate JSON object key.' && !error.message.includes('secret'));
});

test('syntax errors remain generic and native JSON grammar is enforced', () => {
  for (const malformed of [
    '', '{', '[1,]', '{"a" 1}', '{"a":}', '{"a":1,}', '{"raw":"broken}',
    '{"raw":"\\q"}', '{} {}', '{]', 'undefined', 'NaN', '01', '[+1]', 'true false',
  ]) assert.throws(() => parseStrictJson(malformed), /Invalid JSON document/);
});

test('nesting is bounded at 64 before native parsing, without recursion', () => {
  const valid = '['.repeat(64) + '0' + ']'.repeat(64);
  assert.doesNotThrow(() => parseStrictJson(valid));
  assert.throws(() => parseStrictJson('['.repeat(65) + '0' + ']'.repeat(65)), /nesting exceeds limit/);
  assert.throws(() => parseStrictJson('{"a":'.repeat(10000) + 'null' + '}'.repeat(10000)), /nesting exceeds limit/);
});

test('shared helper uses an exact 256 KiB UTF-8 bound and refuses non-text', () => {
  const boundary = 256 * 1024;
  const exact='null'+' '.repeat(boundary-4);
  assert.equal(parseStrictJson(exact),null);
  assert.throws(()=>parseStrictJson(exact+' '),/size limit/);
  assert.throws(()=>parseStrictJson('"'+ '界'.repeat(Math.floor(boundary/3))+'"'),/size limit/);
  assert.throws(()=>parseStrictJson(1),/not text/);
});

test('rejects numerical overflow and nonzero underflow before normalization', () => {
  for (const raw of ['1e-400','-1e-400','1e400','{"weight":1e-400}']) {
    assert.throws(() => parseStrictJson(raw));
  }
  assert.deepEqual(parseStrictJson('[0,-0,0e-400,0.0e+300,1.25e-4,"1e-400"]'), [0,-0,0,0,0.000125,'1e-400']);
});
