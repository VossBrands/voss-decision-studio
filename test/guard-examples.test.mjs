import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseBaseline,checkDecision} from '../src/guard.mjs';
import {parseDocument} from '../src/model.mjs';
const example=async name=>readFile(new URL('../examples/'+name,import.meta.url),'utf8');
test('checked-in fictional examples demonstrate passing and regression checks',async()=>{
 const baseline=parseBaseline(await example('workflow-baseline.json'));
 const pass=checkDecision(baseline,parseDocument(await example('workflow-pass.json')));
 const review=checkDecision(baseline,parseDocument(await example('workflow-review.json')));
 assert.equal(pass.verdict,'pass');assert.equal(review.verdict,'review');
 assert.deepEqual(pass.changes,[{optionId:'staged',criterionId:'audit',fields:['evidence']}]);
 assert.equal(review.checks.find(x=>x.code==='definition').status,'pass');
 assert.equal(review.checks.find(x=>x.code==='unique-leader').status,'review');
});
