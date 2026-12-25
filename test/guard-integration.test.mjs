import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../src/model.mjs';
import { createBaseline, normalizeBaseline, parseBaseline, stringifyBaseline, checkDecision } from '../src/guard.mjs';

// Independent scenario oracles calculated from the original synthetic fixture
// inputs. Do not derive expected scores or statuses by calling the guard's own
// engine; integration tests must detect accidental score or policy drift.
const WORKFLOW_STAGED = (120 - 35) / 120 * 20 + 98 / 100 * 35 + (60 - 8) / 60 * 30 + (10 - 5) / 10 * 15;
const WORKFLOW_PARALLEL = (120 - 80) / 120 * 20 + 85 / 100 * 35 + (60 - 24) / 60 * 30 + (10 - 8) / 10 * 15;
const EMBEDDED_SCORE = (160 - 24) / 150 * 40 + (40 - 5) / 40 * 25 + (340 - 100) / 900 * 25 + (20 - 4) / 20 * 10;
const SERVICE_SCORE = (160 - 54) / 150 * 40 + (40 - 13) / 40 * 25 + (760 - 100) / 900 * 25 + (20 - 8) / 20 * 10;
const CHECK_CODES = ['definition', 'completeness', 'unique-leader', 'margin', 'robustness', 'evidence-notes'];
const POLICY = {selectedId: 'staged', minMargin: 20, requireRobust: true, requireEvidenceNotes: true};

const clone = value => structuredClone(value);
const approx = (actual, expected) => assert.ok(typeof actual === 'number' && Math.abs(actual - expected) < 1e-9,
  `Expected ${expected}; received ${actual}`);
const statuses = result => Object.fromEntries(result.checks.map(check => [check.code, check.status]));
const failed = result => result.checks.filter(check => check.status === 'review').map(check => check.code).sort();
function rating(doc, optionId, criterionId) {
  const cell = doc.ratings.find(item => item.optionId === optionId && item.criterionId === criterionId);
  assert.ok(cell, 'Synthetic test cell must exist');
  return cell;
}
function workflowBaseline(policy = {}) {
  return createBaseline(clone(PRESETS.workflow), {...POLICY, ...policy});
}
function databaseBaseline(policy = {}) {
  return createBaseline(clone(PRESETS.database), {
    selectedId:'embedded', minMargin:3, requireRobust:false, requireEvidenceNotes:true, ...policy,
  });
}
function assertChecks(report) {
  assert.deepEqual(report.checks.map(check => check.code).sort(), [...CHECK_CODES].sort());
  assert.equal(report.verdict, report.checks.some(check => check.status === 'review') ? 'review' : 'pass');
  report.checks.forEach(check => {
    assert.deepEqual(Object.keys(check).sort(), ['code', 'detail', 'status']);
    assert.ok(['pass', 'review'].includes(check.status));
    assert.equal(typeof check.detail, 'string');
    assert.ok(check.detail.length > 0);
  });
}
function assertChanged(report, wanted) {
  const normalize = changes => changes.map(({optionId, criterionId, fields})=>({optionId,criterionId,fields:[...fields].sort()}))
    .sort((a,b)=>a.optionId.localeCompare(b.optionId)||a.criterionId.localeCompare(b.criterionId));
  assert.deepEqual(normalize(report.changes), normalize(wanted));
  for (const change of report.changes) assert.deepEqual(Object.keys(change).sort(), ['criterionId','fields','optionId']);
}

test('workflow baseline passes all assertions; score, selected identity and robust leader match independent oracle', () => {
  const baseline=workflowBaseline();
  const report=checkDecision(baseline,clone(PRESETS.workflow));
  assertChecks(report);
  assert.equal(report.verdict,'pass');
  assert.deepEqual(failed(report),[]);
  approx(report.baseline.score,WORKFLOW_STAGED);
  approx(report.candidate.score,WORKFLOW_STAGED);
  assert.equal(report.baseline.selectedId,'staged');
  assert.equal(report.candidate.selectedId,'staged');
  assert.deepEqual(report.baseline.leaders,['staged']);
  assert.deepEqual(report.candidate.leaders,['staged']);
  assert.equal(report.baseline.robustLeader,'staged');
  assert.equal(report.candidate.robustLeader,'staged');
  approx(WORKFLOW_STAGED-WORKFLOW_PARALLEL,24.55);
  assertChanged(report,[]);
  assert.deepEqual(checkDecision(baseline,clone(PRESETS.workflow)),report);
});

test('changed measured workflow values inside guard policy pass and report only altered cell field names',()=>{
  const baseline=workflowBaseline();
  const candidate=clone(PRESETS.workflow);
  Object.assign(rating(candidate,'staged','review'),{value:50,low:45,high:55});
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.equal(report.verdict,'pass');
  approx(report.candidate.score,WORKFLOW_STAGED-(50-35)/120*20);
  assert.equal(report.candidate.robustLeader,'staged');
  assertChanged(report,[{optionId:'staged',criterionId:'review',fields:['value','low','high']}]);
});

test('measured rollback deterioration retains point leader and robustness but violates minimum margin alone',()=>{
  const baseline=workflowBaseline();
  const candidate=clone(PRESETS.workflow);
  Object.assign(rating(candidate,'staged','rollback'),{value:18,low:10,high:24});
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.deepEqual(failed(report),['margin']);
  approx(report.candidate.score,WORKFLOW_STAGED-(18-8)/60*30);
  approx(report.candidate.score-WORKFLOW_PARALLEL,19.55);
  assert.deepEqual(report.candidate.leaders,['staged']);
  assert.equal(report.candidate.robustLeader,'staged');
  assertChanged(report,[{optionId:'staged',criterionId:'rollback',fields:['value','low','high']}]);
});

test('benefit threshold exactly equal is eligible when full entered interval remains on passing side',()=>{
  const baseline=workflowBaseline({minMargin:0,requireRobust:false});
  const candidate=clone(PRESETS.workflow);
  Object.assign(rating(candidate,'staged','audit'),{value:75,low:75,high:80});
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.equal(report.verdict,'pass');
  approx(report.candidate.score,WORKFLOW_STAGED-(98-75)/100*35);
  assert.deepEqual(report.candidate.leaders,['staged']);
});

test('cost threshold exactly equal is eligible but crossing entered range requires review without missing values',()=>{
  const baseline=workflowBaseline({minMargin:0,requireRobust:false});
  const candidate=clone(PRESETS.workflow);
  Object.assign(rating(candidate,'staged','rollback'),{value:30,low:28,high:31});
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.deepEqual(failed(report),['completeness']);
  assert.deepEqual(report.candidate.leaders,['staged']);
  approx(report.candidate.score,WORKFLOW_STAGED-(30-8)/60*30);
  assert.equal(report.candidate.robustLeader,null);
  assert.equal(statuses(report)['unique-leader'],'pass');
});

test('new uncertainty in a nonselected threshold-excluded alternative cannot hide behind exclusion',()=>{
  const baseline=workflowBaseline({minMargin:0,requireRobust:false});
  const candidate=clone(PRESETS.workflow);
  Object.assign(rating(candidate,'manual','audit'),{value:65,low:55,high:76});
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.deepEqual(failed(report),['completeness']);
  approx(report.candidate.score,WORKFLOW_STAGED);
  assert.deepEqual(report.candidate.leaders,['staged']);
  assert.equal(report.candidate.robustLeader,null);
});

test('a missing positive-weight competitor value is not silently imputed or eligible',()=>{
  const baseline=workflowBaseline({minMargin:0,requireRobust:false});
  const candidate=clone(PRESETS.workflow);
  Object.assign(rating(candidate,'parallel','review'),{value:null,low:null,high:null});
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.ok(failed(report).includes('completeness'));
  assert.ok(failed(report).includes('margin'));
  assert.equal(report.candidate.robustLeader,null);
  assert.deepEqual(report.candidate.leaders,['staged']);
});

test('loss of active selected evidence note fails notes check, but nonselected evidence loss does not',()=>{
  const baseline=workflowBaseline();
  const candidate=clone(PRESETS.workflow);
  rating(candidate,'staged','audit').evidence=' \t\n ';
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.deepEqual(failed(report),['evidence-notes']);
  assertChanged(report,[{optionId:'staged',criterionId:'audit',fields:['evidence']}]);
  assert.equal(report.candidate.robustLeader,'staged');
  const other=clone(PRESETS.workflow);
  rating(other,'parallel','audit').evidence='';
  const reportOther=checkDecision(baseline,other);
  assertChecks(reportOther);
  assert.equal(reportOther.verdict,'pass');
  assertChanged(reportOther,[{optionId:'parallel',criterionId:'audit',fields:['evidence']}]);
});

test('removing explicit selected range invalidates required robustness despite unchanged point score',()=>{
  const baseline=workflowBaseline();
  const candidate=clone(PRESETS.workflow);
  Object.assign(rating(candidate,'staged','review'),{low:null,high:null});
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.deepEqual(failed(report),['robustness']);
  approx(report.candidate.score,WORKFLOW_STAGED);
  assert.deepEqual(report.candidate.leaders,['staged']);
  assert.equal(report.candidate.robustLeader,null);
  assertChanged(report,[{optionId:'staged',criterionId:'review',fields:['low','high']}]);
});

test('database fixture proves strict point tie and actual leader displacement with unchanged definitions',()=>{
  const baseline=databaseBaseline();
  const original=checkDecision(baseline,clone(PRESETS.database));
  assert.equal(original.verdict,'pass');
  approx(original.baseline.score,EMBEDDED_SCORE);
  approx(EMBEDDED_SCORE-SERVICE_SCORE,10/3);
  assert.equal(original.baseline.robustLeader,null);
  const candidate=clone(PRESETS.database);
  Object.assign(rating(candidate,'service','latency'),{value:41.5,low:40,high:43});
  const tied=checkDecision(baseline,candidate);
  assertChecks(tied);
  approx(EMBEDDED_SCORE,SERVICE_SCORE+(54-41.5)/150*40);
  assert.deepEqual([...tied.candidate.leaders].sort(),['embedded','service']);
  assert.deepEqual(failed(tied),['margin','unique-leader']);
  assert.equal(statuses(tied).definition,'pass');
  Object.assign(rating(candidate,'service','latency'),{value:40,low:36,high:43});
  const displaced=checkDecision(baseline,candidate);
  assertChecks(displaced);
  assert.deepEqual(displaced.candidate.leaders,['service']);
  approx(displaced.candidate.score,EMBEDDED_SCORE);
  assert.deepEqual(failed(displaced),['margin','unique-leader']);
});

test('definition drift is review independent of candidate calculations; reorder-only is not drift',()=>{
  const baseline=workflowBaseline();
  const changed=clone(PRESETS.workflow);
  changed.criteria.find(item=>item.id==='review').weight=22;
  const report=checkDecision(baseline,changed);
  assertChecks(report);
  assert.equal(statuses(report).definition,'review');
  // Rescaling only the weight of review increases total weight from 100 to 102.
  approx(report.candidate.score,(WORKFLOW_STAGED+2*(120-35)/120)*100/102);
  assertChanged(report,[]);
  const reordered=clone(PRESETS.workflow);
  reordered.criteria.reverse();
  reordered.options.reverse();
  reordered.ratings.reverse();
  const reorderedReport=checkDecision(baseline,reordered);
  assertChecks(reorderedReport);
  assert.equal(reorderedReport.verdict,'pass');
  assertChanged(reorderedReport,[]);
  approx(reorderedReport.candidate.score,WORKFLOW_STAGED);
});

test('each stable-definition field is guarded, not only weights or new memberships',()=>{
  const baseline=databaseBaseline({minMargin:0,requireRobust:false});
  const mutations=[
    doc=>{doc.title+=' synthetic revised';},
    doc=>{doc.context+=' synthetic revised';},
    doc=>{doc.options[0].name+=' variant';},
    doc=>{doc.criteria[0].name+=' variant';},
    doc=>{doc.criteria[0].direction='benefit';},
    doc=>{doc.criteria[0].weight+=1;},
    doc=>{doc.criteria[0].min=5;},
    doc=>{doc.criteria[0].max=170;},
    doc=>{doc.criteria[0].threshold=130;},
    doc=>{doc.criteria[0].unit='different unit';},
  ];
  for(const mutate of mutations){
    const candidate=clone(PRESETS.database);
    mutate(candidate);
    const report=checkDecision(baseline,candidate);
    assertChecks(report);
    assert.equal(statuses(report).definition,'review');
    assertChanged(report,[]);
  }
});

test('removed selected option requires review, recomputation cannot invent score or replace selected ID',()=>{
  const baseline=workflowBaseline();
  const candidate=clone(PRESETS.workflow);
  candidate.options=candidate.options.filter(option=>option.id!=='staged');
  candidate.ratings=candidate.ratings.filter(cell=>cell.optionId!=='staged');
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.equal(report.verdict,'review');
  assert.equal(report.candidate.selectedId,'staged');
  assert.equal(report.candidate.score,null);
  assert.deepEqual(report.candidate.leaders,['parallel']);
  assert.equal(statuses(report).definition,'review');
  assert.equal(statuses(report)['unique-leader'],'review');
  assert.equal(statuses(report).margin,'review');
  assertChanged(report,PRESETS.workflow.criteria.map(criterion=>({optionId:'staged',criterionId:criterion.id,fields:['removed']})));
});

test('new option cells use added markers; removed columns use removed markers without raw data',()=>{
  const baseline=databaseBaseline({minMargin:0});
  const candidate=clone(PRESETS.database);
  candidate.criteria=candidate.criteria.filter(criterion=>criterion.id!=='migration');
  candidate.ratings=candidate.ratings.filter(cell=>cell.criterionId!=='migration');
  candidate.options.push({id:'novel',name:'Synthetic added candidate',note:'Example only'});
  for(const criterion of candidate.criteria) candidate.ratings.push({
    optionId:'novel',criterionId:criterion.id,value:criterion.min,low:criterion.min,high:criterion.min,evidence:'Synthetic new cell',
  });
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.equal(statuses(report).definition,'review');
  assertChanged(report,[
    ...PRESETS.database.options.map(option=>({optionId:option.id,criterionId:'migration',fields:['removed']})),
    ...candidate.criteria.map(criterion=>({optionId:'novel',criterionId:criterion.id,fields:['added']})),
  ]);
  assert.deepEqual(checkDecision(baseline,candidate),report);
});

test('baseline rejects impossible, forged or newly unqualified policy rather than silently replacing policy',()=>{
  assert.throws(()=>workflowBaseline({minMargin:24.55000001}));
  assert.doesNotThrow(()=>workflowBaseline({minMargin:24.5500000005}));
  assert.throws(()=>databaseBaseline({requireRobust:true}));
  assert.throws(()=>workflowBaseline({selectedId:'manual'}));
  const baseline=workflowBaseline();
  const forged=clone(baseline);
  forged.policy.minMargin=99;
  assert.throws(()=>normalizeBaseline(forged));
  assert.throws(()=>parseBaseline(JSON.stringify(forged)));
  assert.throws(()=>stringifyBaseline(forged));
  assert.throws(()=>checkDecision(forged,clone(PRESETS.workflow)));
  const candidate=clone(PRESETS.workflow);
  candidate.analysis={verdict:'pass',score:100};
  assert.throws(()=>checkDecision(baseline,candidate));
});

test('baseline snapshots are detached; report exposes no freeform private text, raw ratings or proof of verification',()=>{
  const original=clone(PRESETS.workflow);
  original.title='PRIVATE_TITLE_MARKER';
  original.context='PRIVATE_CONTEXT_MARKER';
  original.options.find(option=>option.id==='staged').name='PRIVATE_OPTION_NAME_MARKER';
  original.options.find(option=>option.id==='staged').note='PRIVATE_OPTION_NOTE_MARKER';
  original.criteria.find(criterion=>criterion.id==='audit').name='PRIVATE_CRITERION_NAME_MARKER';
  const chosen=rating(original,'staged','audit');
  chosen.evidence='PRIVATE_BASELINE_EVIDENCE_MARKER';
  const policy={...POLICY};
  const baseline=createBaseline(original,policy);
  policy.minMargin=90;
  chosen.evidence='PRIVATE_CHANGED_EVIDENCE_MARKER';
  assert.equal(baseline.policy.minMargin,20);
  assert.equal(rating(baseline.decision,'staged','audit').evidence,'PRIVATE_BASELINE_EVIDENCE_MARKER');
  const imported=parseBaseline(stringifyBaseline(baseline));
  assert.deepEqual(imported,baseline);
  original.context='PRIVATE_REVISED_CONTEXT_MARKER';
  original.options.find(option=>option.id==='staged').name='PRIVATE_REVISED_NAME_MARKER';
  original.criteria.find(criterion=>criterion.id==='audit').name='PRIVATE_REVISED_CRITERION_MARKER';
  const report=checkDecision(imported,original);
  assertChecks(report);
  assert.deepEqual(Object.keys(report).sort(),['baseline','candidate','changes','checks','verdict','version']);
  for(const part of [report.baseline,report.candidate]){
    assert.deepEqual(Object.keys(part).sort(),['leaders','robustLeader','score','selectedId']);
  }
  assertChanged(report,[{optionId:'staged',criterionId:'audit',fields:['evidence']}]);
  const json=JSON.stringify(report);
  assert.ok(!json.includes('PRIVATE_'),'Report should contain no freeform names, notes, evidence, or context');
  assert.ok(!json.includes('"decision":')&&!json.includes('"ratings":')&&!json.includes('"policy":'));
  assert.ok(!/certified|signature verified|evidence verified|approved automatically/i.test(json));
});

test('inactive zero-weight inputs do not demand evidence; zero-weight threshold inputs remain active',()=>{
  const document=clone(PRESETS.database);
  document.criteria.push(
    {id:'inactive',name:'Unused synthetic consideration',direction:'benefit',weight:0,min:0,max:10,threshold:null,unit:''},
    {id:'gate',name:'Eligibility-only criterion',direction:'benefit',weight:0,min:0,max:10,threshold:5,unit:''},
  );
  for(const option of document.options){
    document.ratings.push(
      {optionId:option.id,criterionId:'inactive',value:null,low:null,high:null,evidence:''},
      {optionId:option.id,criterionId:'gate',value:5,low:5,high:5,evidence:'Complete synthetic gate note'},
    );
  }
  const baseline=createBaseline(document,{selectedId:'embedded',minMargin:3,requireRobust:false,requireEvidenceNotes:true});
  const start=checkDecision(baseline,document);
  assert.equal(start.verdict,'pass');
  approx(start.candidate.score,EMBEDDED_SCORE);
  const candidate=clone(document);
  rating(candidate,'embedded','gate').evidence='';
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.deepEqual(failed(report),['evidence-notes']);
  approx(report.candidate.score,EMBEDDED_SCORE);
});

test('zero-weight definition drift cannot produce a fabricated comparison; option-note-only drift requires review',()=>{
  const baseline=databaseBaseline({minMargin:0});
  const noteOnly=clone(PRESETS.database);
  noteOnly.options[0].note='A changed synthetic private annotation, not an identity change.';
  const noteReport=checkDecision(baseline,noteOnly);
  assertChecks(noteReport);
  assert.equal(noteReport.verdict,'review');
  assert.deepEqual(failed(noteReport),['definition']);
  assertChanged(noteReport,[]);
  const candidate=clone(PRESETS.database);
  for(const criterion of candidate.criteria) criterion.weight=0;
  const report=checkDecision(baseline,candidate);
  assertChecks(report);
  assert.equal(report.candidate.score,null);
  assert.deepEqual(report.candidate.leaders,[]);
  assert.deepEqual(failed(report),['completeness','definition','margin','unique-leader']);
});
