import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBaseline, normalizeBaseline, parseBaseline, stringifyBaseline, checkDecision,
} from '../src/guard.mjs';

const criterion = (id, overrides = {}) => ({
  id, name:id, direction:'benefit', weight:50, min:0, max:100,
  threshold:null, unit:'', ...overrides,
});
const option = id => ({ id, name:id, note:'Fictional option note' });
const rating = (optionId,criterionId,value,low=value,high=value,evidence='Fictional note') => ({
  optionId,criterionId,value,low,high,evidence,
});
const doc = (criteria,options,ratings) => ({
  version:1,title:'Original decision',context:'Fictional assumptions',criteria,options,ratings,
});
const sample = () => doc([
  criterion('quality',{threshold:20}),
  criterion('latency',{direction:'cost'}),
],[option('A'),option('B'),option('C')],[
  rating('A','quality',90,88,92),rating('A','latency',20,18,22),
  rating('B','quality',60,58,62),rating('B','latency',50,48,52),
  rating('C','quality',40,38,42),rating('C','latency',70,68,72),
]);
const policy = (overrides={}) => ({
  selectedId:'A',minMargin:20,requireRobust:true,requireEvidenceNotes:true,...overrides,
});
const names = ['definition','completeness','unique-leader','margin','robustness','evidence-notes'];
const change = (d,oid,cid,fields) => Object.assign(d.ratings.find(r=>r.optionId===oid&&r.criterionId===cid),fields);
const failed = result => result.checks.filter(c=>c.status==='review').map(c=>c.code);
const frozen = v => {
  if(v && typeof v==='object'){Object.values(v).forEach(frozen);Object.freeze(v);}
  return v;
};

test('baseline self-check passes all six stable policy checks and exposes exact report schema', () => {
  const original=sample();
  const baseline=createBaseline(original,policy());
  assert.deepEqual(Object.keys(baseline),['version','kind','decision','policy']);
  assert.equal(baseline.kind,'decision-baseline');
  const result=checkDecision(baseline,original);
  assert.deepEqual(Object.keys(result),['version','verdict','checks','baseline','candidate','changes']);
  assert.equal(result.version,1);
  assert.equal(result.verdict,'pass');
  assert.deepEqual(result.checks.map(c=>c.code),names);
  assert.deepEqual(result.checks.map(c=>c.status),Array(6).fill('pass'));
  assert.ok(result.checks.every(c=>JSON.stringify(Object.keys(c))===JSON.stringify(['code','status','detail'])));
  assert.deepEqual(result.baseline,{selectedId:'A',score:85,leaders:['A'],robustLeader:'A'});
  assert.deepEqual(result.candidate,result.baseline);
  assert.deepEqual(result.changes,[]);
});

test('normalized baselines are detached data and deterministic without mutation', () => {
  const original=frozen(sample());
  const p=frozen(policy());
  const b=createBaseline(original,p);
  assert.notEqual(b.decision,original);
  assert.notEqual(b.decision.ratings,original.ratings);
  assert.notEqual(b.decision.ratings[0],original.ratings[0]);
  assert.notEqual(b.policy,p);
  const before=JSON.stringify(frozen(b));
  assert.deepEqual(checkDecision(b,original),checkDecision(b,original));
  assert.equal(JSON.stringify(b),before);
  assert.deepEqual(normalizeBaseline(b),b);
});

test('baseline policy is strict, rejects malformed types, numeric bounds or absent selected IDs', () => {
  for(const patch of [
    {selectedId:'absent'},{selectedId:1},
    {minMargin:-1},{minMargin:101},{minMargin:NaN},{minMargin:Infinity},{minMargin:'20'},
    {requireRobust:'true'},{requireEvidenceNotes:1},{unrecognized:true},
  ]) assert.throws(()=>createBaseline(sample(),policy(patch)),/Invalid decision baseline/);
  const incomplete=policy();
  delete incomplete.requireRobust;
  assert.throws(()=>createBaseline(sample(),incomplete),/Invalid decision baseline/);
  // A 100-point policy is meaningful only for a 100-point separation.
  const singleCriterion=doc([criterion('c')],[option('A'),option('B')],[
    rating('A','c',100),rating('B','c',0),
  ]);
  assert.equal(checkDecision(createBaseline(singleCriterion,policy({minMargin:100})),singleCriterion).verdict,'pass');
  const zero=createBaseline(sample(),policy({minMargin:-0}));
  assert.equal(Object.is(zero.policy.minMargin,-0),false);
});

test('strict baseline and policy records reject accessors, prototypes, symbols, extra and hidden keys', () => {
  const baseline=createBaseline(sample(),policy());
  let reads=0;
  const accessor={...baseline};
  Object.defineProperty(accessor,'decision',{enumerable:true,get(){reads++;return sample();}});
  assert.throws(()=>normalizeBaseline(accessor),/Invalid decision baseline/);
  assert.equal(reads,0);
  const p=policy();
  Object.defineProperty(p,'selectedId',{enumerable:true,get(){reads++;return 'A';}});
  assert.throws(()=>createBaseline(sample(),p),/Invalid decision baseline/);
  assert.equal(reads,0);
  for(const invalid of [
    {...baseline,extra:true},{...baseline,version:'1'},{...baseline,kind:'different'},
    {...baseline,[Symbol('field')]:1},Object.assign(Object.create({}),baseline),
    Object.defineProperty({...baseline},'policy',{enumerable:false}),
    {...baseline,policy:Object.assign(Object.create({}),policy())},
  ]) assert.throws(()=>normalizeBaseline(invalid),/Invalid decision baseline/);
  const nullPrototype=Object.assign(Object.create(null),baseline);
  nullPrototype.policy=Object.assign(Object.create(null),baseline.policy);
  assert.deepEqual(normalizeBaseline(nullPrototype),baseline);
});

test('baseline itself may not fail margin, uniqueness, completeness, robustness or evidence policy', () => {
  const cases=[
    [sample(),policy({selectedId:'B'})],
    [sample(),policy({minMargin:31})],
    [sample(),policy({selectedId:'A',minMargin:100})],
  ];
  const missing=sample();change(missing,'C','latency',{value:null,low:null,high:null});
  cases.push([missing,policy()]);
  const uncertain=sample();change(uncertain,'C','quality',{value:20,low:10,high:30});
  cases.push([uncertain,policy()]);
  const pointOnly=sample();change(pointOnly,'A','quality',{low:null,high:null});
  cases.push([pointOnly,policy()]);
  const noNote=sample();change(noNote,'A','quality',{evidence:'  '});
  cases.push([noNote,policy()]);
  for(const [d,p] of cases) assert.throws(()=>createBaseline(d,p),/Baseline does not satisfy its policy/);
});

test('normalize and parse reject structurally valid but tampered nonpassing baselines', () => {
  const baseline=createBaseline(sample(),policy());
  const altered={...baseline,policy:{...baseline.policy,minMargin:100}};
  assert.throws(()=>normalizeBaseline(altered),/Baseline does not satisfy its policy/);
  assert.throws(()=>parseBaseline(JSON.stringify(altered)),/Baseline does not satisfy its policy/);
  assert.throws(()=>checkDecision(altered,sample()),/Baseline does not satisfy its policy/);
});

test('strict definition compares title, context, names and every criterion field', () => {
  const baseline=createBaseline(sample(),policy());
  const mutations=[
    d=>{d.title+=' edited';},d=>{d.context+=' edited';},
    d=>{d.criteria[0].name+=' edited';},
    d=>{d.criteria[0].direction='cost';},
    d=>{d.criteria[0].weight=51;},
    d=>{d.criteria[0].min=-1;},
    d=>{d.criteria[0].max=101;},
    d=>{d.criteria[0].threshold=21;},
    d=>{d.criteria[0].unit='custom';},
    d=>{d.options[1].name+=' edited';},
    d=>{d.options[1].note+=' edited';},
  ];
  for(const mutate of mutations){
    const candidate=sample();
    mutate(candidate);
    const result=checkDecision(baseline,candidate);
    assert.equal(result.verdict,'review');
    assert.equal(result.checks[0].status,'review');
    assert.deepEqual(result.changes,[]); // Definition fields are not rating cells.
  }
});

test('reordering all arrays is allowed; option note drift requires review without creating fake rating cells', () => {
  const baseline=createBaseline(sample(),policy());
  const candidate=sample();
  candidate.criteria.reverse();candidate.options.reverse();candidate.ratings.reverse();
  const result=checkDecision(baseline,candidate);
  assert.equal(result.verdict,'pass');
  assert.deepEqual(result.changes,[]);
  assert.deepEqual(result.candidate, result.baseline);
  candidate.options[0].note='Changed note';
  const drift=checkDecision(baseline,candidate);
  assert.deepEqual(failed(drift),['definition']);
  assert.deepEqual(drift.changes,[]);
});

test('rating edits are allowed if all assertions still pass and report only changed field names in deterministic order', () => {
  const baseline=createBaseline(sample(),policy());
  const candidate=sample();
  change(candidate,'C','quality',{evidence:'Private synthetic replacement text'});
  change(candidate,'A','latency',{value:21,high:23,evidence:'Different private text'});
  change(candidate,'A','quality',{low:89});
  candidate.ratings.reverse();
  const result=checkDecision(baseline,candidate);
  assert.equal(result.verdict,'pass');
  assert.deepEqual(result.changes,[
    {optionId:'A',criterionId:'latency',fields:['value','high','evidence']},
    {optionId:'A',criterionId:'quality',fields:['low']},
    {optionId:'C',criterionId:'quality',fields:['evidence']},
  ]);
  const encoded=JSON.stringify(result);
  for(const raw of ['Private synthetic replacement text','Different private text','Original decision','Fictional assumptions','Fictional option note','Fictional note']){
    assert.equal(encoded.includes(raw),false);
  }
});

test('criterion/option membership drift reports only added/removed cells, not raw notes or values', () => {
  const baseline=createBaseline(sample(),policy());
  const candidate=sample();
  candidate.options=candidate.options.filter(o=>o.id!=='C');
  candidate.criteria=candidate.criteria.filter(c=>c.id!=='latency');
  candidate.ratings=candidate.ratings.filter(r=>r.optionId!=='C'&&r.criterionId!=='latency');
  candidate.criteria.push(criterion('cost'));
  candidate.options.push(option('D'));
  candidate.ratings.push(
    rating('A','cost',90),rating('B','cost',20),rating('D','quality',30),rating('D','cost',10),
  );
  const result=checkDecision(baseline,candidate);
  assert.equal(result.verdict,'review');
  assert.equal(result.checks[0].status,'review');
  assert.deepEqual(result.changes,[
    {optionId:'A',criterionId:'cost',fields:['added']},
    {optionId:'A',criterionId:'latency',fields:['removed']},
    {optionId:'B',criterionId:'cost',fields:['added']},
    {optionId:'B',criterionId:'latency',fields:['removed']},
    {optionId:'C',criterionId:'latency',fields:['removed']},
    {optionId:'C',criterionId:'quality',fields:['removed']},
    {optionId:'D',criterionId:'cost',fields:['added']},
    {optionId:'D',criterionId:'quality',fields:['added']},
  ]);
});

test('removed selected option is review, with independently recomputed candidate summary', () => {
  const baseline=createBaseline(sample(),policy());
  const candidate=sample();
  candidate.options=candidate.options.filter(o=>o.id!=='A');
  candidate.ratings=candidate.ratings.filter(r=>r.optionId!=='A');
  const result=checkDecision(baseline,candidate);
  assert.equal(result.verdict,'review');
  assert.deepEqual(result.baseline,{selectedId:'A',score:85,leaders:['A'],robustLeader:'A'});
  assert.deepEqual(result.candidate,{selectedId:'A',score:null,leaders:['B'],robustLeader:'B'});
  assert.deepEqual(failed(result),names);
});

test('margin regression can trigger review despite preserving unique and robust leader', () => {
  const baseline=createBaseline(sample(),policy({minMargin:25}));
  const candidate=sample();
  change(candidate,'A','quality',{value:78,low:76,high:80});
  const result=checkDecision(baseline,candidate);
  assert.deepEqual(failed(result),['margin']);
  assert.equal(result.verdict,'review');
  assert.deepEqual(result.candidate.leaders,['A']);
  assert.equal(result.candidate.robustLeader,'A');
  assert.match(result.checks.find(c=>c.code==='margin').detail,/24/);
});

test('margin tolerance is no wider than 1e-9 score points', () => {
  const d=doc([criterion('c')],[option('A'),option('B')],[
    rating('A','c',70),rating('B','c',50),
  ]);
  const baseline=createBaseline(d,policy({requireRobust:false,minMargin:20}));
  for(const [decrease, expected] of [[5e-10,'pass'],[2e-9,'review']]){
    const candidate=structuredClone(d);
    const v=70-decrease;
    change(candidate,'A','c',{value:v,low:v,high:v});
    const result=checkDecision(baseline,candidate);
    assert.equal(result.checks.find(c=>c.code==='margin').status,expected);
  }
});

test('ties and selected losses fail uniqueness; no comparable opponent makes margin unavailable', () => {
  const baseline=createBaseline(sample(),policy({requireRobust:false,minMargin:0}));
  const tie=sample();
  change(tie,'A','quality',{value:60,low:60,high:60});
  change(tie,'A','latency',{value:50,low:50,high:50});
  const tied=checkDecision(baseline,tie);
  assert.equal(tied.checks.find(c=>c.code==='unique-leader').status,'review');
  assert.deepEqual(tied.candidate.leaders,['A','B']);
  const one=sample();
  change(one,'B','quality',{value:0,low:0,high:0});
  change(one,'C','quality',{value:0,low:0,high:0});
  const result=checkDecision(baseline,one);
  assert.ok(failed(result).includes('completeness'));
  assert.ok(failed(result).includes('margin'));
  assert.match(result.checks.find(c=>c.code==='margin').detail,/unavailable/i);
});

test('threshold crossings, missing active ratings and failed selected eligibility require review', () => {
  const baseline=createBaseline(sample(),policy());
  const uncertain=sample();
  change(uncertain,'C','quality',{value:20,low:10,high:30});
  assert.ok(failed(checkDecision(baseline,uncertain)).includes('completeness'));
  const missing=sample();
  change(missing,'C','quality',{value:null,low:null,high:null});
  assert.ok(failed(checkDecision(baseline,missing)).includes('completeness'));
  const excludedAndMissing=sample();
  change(excludedAndMissing,'C','quality',{value:0,low:0,high:0});
  change(excludedAndMissing,'C','latency',{value:null,low:null,high:null});
  assert.ok(failed(checkDecision(baseline,excludedAndMissing)).includes('completeness'));
  const excluded=sample();
  change(excluded,'A','quality',{value:0,low:0,high:0});
  const report=checkDecision(baseline,excluded);
  assert.equal(report.candidate.score,null); // A failed threshold is not comparable.
  assert.ok(failed(report).includes('unique-leader'));
  assert.ok(failed(report).includes('margin'));
  assert.ok(failed(report).includes('completeness'));
});

test('robustness requires explicit ranges when enabled; it is explicitly not checked when disabled', () => {
  const candidate=sample();
  change(candidate,'A','quality',{low:null,high:null});
  const strict=createBaseline(sample(),policy());
  assert.deepEqual(failed(checkDecision(strict,candidate)),['robustness']);
  const relaxed=createBaseline(sample(),policy({requireRobust:false}));
  const report=checkDecision(relaxed,candidate);
  assert.equal(report.verdict,'pass');
  assert.equal(report.candidate.robustLeader,null);
  assert.match(report.checks.find(c=>c.code==='robustness').detail,/not required/);
});

test('evidence policy applies to active selected ratings, not all options or zero-weight inactive cells', () => {
  const baseline=createBaseline(sample(),policy());
  const candidate=sample();
  change(candidate,'B','quality',{evidence:''});
  assert.equal(checkDecision(baseline,candidate).verdict,'pass');
  change(candidate,'A','quality',{evidence:' \n '});
  assert.deepEqual(failed(checkDecision(baseline,candidate)),['evidence-notes']);
  const relaxed=createBaseline(sample(),policy({requireEvidenceNotes:false}));
  assert.equal(checkDecision(relaxed,candidate).verdict,'pass');
  const active=doc([criterion('x'),criterion('must',{weight:0,threshold:20}),criterion('optional',{weight:0})],
    [option('A'),option('B')],[
      rating('A','x',90),rating('A','must',90),rating('A','optional',null,null,null,''),
      rating('B','x',40),rating('B','must',90),rating('B','optional',null,null,null,''),
    ]);
  const activeBaseline=createBaseline(active,policy());
  change(active,'A','must',{evidence:''});
  assert.deepEqual(failed(checkDecision(activeBaseline,active)),['evidence-notes']);
});

test('strict UTF-8 byte size permits exact 256 KiB input and rejects oversized text or malformed JSON', () => {
  const baseline=createBaseline(sample(),policy());
  const text=JSON.stringify(baseline);
  const limit=256*1024;
  const padded=text+' '.repeat(limit-new TextEncoder().encode(text).length);
  assert.equal(new TextEncoder().encode(padded).length,limit);
  assert.deepEqual(parseBaseline(padded),baseline);
  assert.throws(()=>parseBaseline(padded+' '),/256 KiB/);
  assert.throws(()=>parseBaseline('界'.repeat(Math.floor(limit/3)+1)),/256 KiB/);
  assert.throws(()=>parseBaseline(null),/not text/);
  assert.throws(()=>parseBaseline('malformed private raw text'),/Invalid decision baseline JSON/);
});

test('baseline export is deterministic, reimportable and rejects oversized normalized documents', () => {
  const baseline=createBaseline(sample(),policy());
  const encoded=stringifyBaseline(baseline);
  assert.equal(encoded,stringifyBaseline(baseline));
  assert.deepEqual(parseBaseline(encoded),baseline);
  const criteria=Array.from({length:12},(_,i)=>criterion('c'+i));
  const options=Array.from({length:12},(_,i)=>option(i===0?'A':'o'+i));
  const ratings=options.flatMap((o,i)=>criteria.map(c=>rating(o.id,c.id,i===0?100:0,i===0?100:0,i===0?100:0,'界'.repeat(1000))));
  const oversized=createBaseline(doc(criteria,options,ratings),policy());
  assert.throws(()=>stringifyBaseline(oversized),/256 KiB/);
});

test('guard works with prototype-like IDs and never trusts imported precomputed fields', () => {
  const d=doc([criterion('constructor')],[option('constructor'),option('toString')],[
    rating('constructor','constructor',90),rating('toString','constructor',10),
  ]);
  const baseline=createBaseline(d,policy({selectedId:'constructor'}));
  const changed=structuredClone(d);
  change(changed,'constructor','constructor',{value:89,low:89,high:89});
  assert.equal(checkDecision(baseline,changed).verdict,'pass');
  assert.throws(()=>checkDecision({...baseline,analysis:{verdict:'pass'}},changed));
  assert.throws(()=>checkDecision(baseline,{...changed,result:{leaders:['constructor']}}));
});

test('baseline JSON rejects duplicate policy keys and nested decision fields rather than last-key wins', () => {
  const clean=stringifyBaseline(createBaseline(sample(),policy()));
  const duplicatePolicy=clean.replace('"minMargin": 20','"minMargin": 100, "minMargin": 20');
  const escapedPolicy=clean.replace('"minMargin": 20','"minMargin": 100, "min\\u004dargin": 20');
  const duplicateDecision=clean.replace('"title": "Original decision"','"title": "conflicting title", "title": "Original decision"');
  for(const source of [duplicatePolicy,escapedPolicy,duplicateDecision]){
    assert.throws(()=>parseBaseline(source),/Invalid decision baseline JSON/);
  }
});
