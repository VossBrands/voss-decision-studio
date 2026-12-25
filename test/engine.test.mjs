import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, sensitivity } from '../src/engine.mjs';
import { PRESETS } from '../src/model.mjs';

const criterion = (id, overrides = {}) => ({
  id, name: id, direction: 'benefit', weight: 1, min: 0, max: 100,
  threshold: null, unit: '', ...overrides,
});
const option = (id) => ({ id, name: id, note: '' });
const rating = (optionId, criterionId, value, low = null, high = null, evidence = '') => ({
  optionId, criterionId, value, low, high, evidence,
});
const doc = (criteria, options, ratings) => ({
  version: 1, title: 'Synthetic decision', context: '', criteria, options, ratings,
});
const approx = (got, expected, tolerance = 1e-10) => {
  assert.ok(Math.abs(got - expected) <= tolerance, `expected ${expected}, got ${got}`);
};
const freeze = value => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};

test('weighted benefit and cost normalization match independent arithmetic, including negative ranges', () => {
  const sample = doc([
    criterion('benefit', { weight: 25, min: -100, max: 100 }),
    criterion('cost', { direction: 'cost', weight: 75 }),
  ], [option('A'), option('B')], [
    rating('A','benefit',0,-50,50,'User-supplied note'),
    rating('A','cost',20,10,40,'  '),
    rating('B','benefit',100,100,100),
    rating('B','cost',60,60,60),
  ]);
  const result = evaluate(sample);
  assert.equal(result.weightTotal,100);
  assert.equal(result.rows[0].status,'ready');
  approx(result.rows[0].score,72.5);
  approx(result.rows[0].lower,51.25);
  approx(result.rows[0].upper,86.25);
  approx(result.rows[0].contributions[0].normalized,0.5);
  approx(result.rows[0].contributions[0].contribution,12.5);
  approx(result.rows[0].contributions[1].normalized,0.8);
  approx(result.rows[0].contributions[1].contribution,60);
  assert.equal(result.rows[0].evidenceCount,1);
  approx(result.rows[1].score,55);
  assert.deepEqual(result.leaders,['A']);
  // A can lose at the interval extreme (lower bound 51.25 < B's 55).
  assert.equal(result.robustLeader,null);
});

test('minimum, maximum and independently varying intervals respect direction exactly', () => {
  const result = evaluate(doc([
    criterion('b',{min:-10,max:10,weight:25}),
    criterion('c',{direction:'cost',min:-10,max:10,weight:75}),
  ],[option('A'),option('B')],[
    rating('A','b',-10,-10,10),rating('A','c',10,-10,10),
    rating('B','b',10,-10,10),rating('B','c',-10,-10,10),
  ]));
  assert.deepEqual(result.rows.map(r=>[r.score,r.lower,r.upper]),[[0,0,100],[100,0,100]]);
  assert.deepEqual(result.leaders,['B']);
  assert.equal(result.robustLeader,null);
});

test('weight scaling invariance preserves scores and leader', () => {
  const d = doc([criterion('a',{weight:2}),criterion('b',{weight:3})],[option('X')],[
    rating('X','a',70,60,80),rating('X','b',20,10,30),
  ]);
  const scaled = {...d,criteria:d.criteria.map(c=>({...c,weight:c.weight*10}))};
  const a=evaluate(d),b=evaluate(scaled);
  approx(a.rows[0].score,40);
  assert.deepEqual(a.rows,b.rows);
  assert.deepEqual(a.leaders,b.leaders);
  assert.equal(a.weightTotal,5);
  assert.equal(b.weightTotal,50);
});

test('zero weight has no fabricated score or leaders, but thresholds still operate', () => {
  const result=evaluate(doc([
    criterion('must',{weight:0,threshold:50}),
    criterion('irrelevant',{weight:0}),
  ],[option('A'),option('B'),option('C')],[
    rating('A','must',75),rating('A','irrelevant',null),
    rating('B','must',25),rating('B','irrelevant',null),
    rating('C','must',null),rating('C','irrelevant',null),
  ]));
  assert.equal(result.weightTotal,0);
  assert.deepEqual(result.rows.map(r=>r.status),['ready','excluded','incomplete']);
  assert.deepEqual(result.rows.map(r=>[r.score,r.lower,r.upper]),Array(3).fill([null,null,null]));
  assert.equal(result.rows[0].contributions[0].contribution,null);
  assert.equal(result.rows[0].contributions[0].normalized,0.75);
  assert.deepEqual(result.leaders,[]);
  assert.equal(result.robustLeader,null);
});

test('missing positive-weight and threshold-only ratings remain unknown; zero-weight optional ratings do not block', () => {
  const result=evaluate(doc([
    criterion('weighted'),criterion('must',{weight:0,threshold:50}),criterion('optional',{weight:0}),
  ],[option('A'),option('B'),option('C')],[
    rating('A','weighted',80),rating('A','must',null,null,null,'Awaiting data'),rating('A','optional',null),
    rating('B','weighted',null),rating('B','must',0),rating('B','optional',null),
    rating('C','weighted',60),rating('C','must',50),rating('C','optional',null),
  ]));
  const [a,b,c]=result.rows;
  assert.equal(a.status,'incomplete');
  assert.deepEqual(a.missing,['must']);
  assert.equal(a.score,null);
  assert.equal(a.evidenceCount,1);
  assert.equal(a.contributions[1].normalized,null);
  assert.equal(a.contributions[1].contribution,null);
  assert.equal(b.status,'excluded'); // Known failure takes precedence.
  assert.deepEqual(b.failed,['must']);
  assert.deepEqual(b.missing,['weighted']);
  assert.equal(b.score,null);
  assert.equal(c.status,'ready');
  assert.deepEqual(c.missing,[]);
  assert.equal(c.score,60);
  assert.equal(c.contributions[1].contribution,0);
  assert.equal(c.contributions[2].normalized,null);
  assert.equal(c.contributions[2].contribution,null);
  assert.deepEqual(result.leaders,['C']);
});

test('benefit and cost equality pass; threshold crossings are detected on either side', () => {
  const result=evaluate(doc([
    criterion('b',{threshold:50}),criterion('c',{direction:'cost',threshold:50}),
  ],[option('A'),option('B'),option('C')],[
    rating('A','b',50,49,50),rating('A','c',50,50,51),
    rating('B','b',49,49,50),rating('B','c',51,50,51),
    rating('C','b',50,50,80),rating('C','c',50,20,50),
  ]));
  assert.equal(result.rows[0].status,'ready');
  assert.deepEqual(result.rows[0].uncertain,['b','c']);
  assert.equal(result.rows[1].status,'excluded');
  assert.deepEqual(result.rows[1].failed,['b','c']);
  assert.deepEqual(result.rows[1].uncertain,['b','c']);
  assert.ok(result.rows[1].score!==null);
  assert.equal(result.rows[2].status,'ready');
  assert.deepEqual(result.rows[2].uncertain,[]);
  assert.deepEqual(result.leaders,['A','C']);
  assert.equal(result.robustLeader,null);
});

test('leader selection excludes high-score failed candidates and returns no leader if none are ready', () => {
  const criteria=[criterion('score',{weight:100}),criterion('must',{weight:0,threshold:50})];
  const result=evaluate(doc(criteria,[option('A'),option('B')],[
    rating('A','score',100),rating('A','must',10),
    rating('B','score',40),rating('B','must',50),
  ]));
  assert.equal(result.rows[0].score,100);
  assert.deepEqual(result.leaders,['B']);
  assert.deepEqual(evaluate(doc(criteria,[option('A')],[
    rating('A','score',100),rating('A','must',10),
  ])).leaders,[]);
});

test('strict interval dominance with complete explicit ranges establishes a robust leader', () => {
  const result=evaluate(doc([criterion('c')],[option('A'),option('B')],[
    rating('A','c',80,70,90),rating('B','c',50,40,60),
  ]));
  assert.deepEqual(result.leaders,['A']);
  assert.equal(result.robustLeader,'A');
  assert.equal(result.rows[0].lower,70);
  assert.equal(result.rows[1].upper,60);
});

test('touching or overlapping intervals do not establish a robust leader', () => {
  for(const upper of [70,80]){
    const result=evaluate(doc([criterion('c')],[option('A'),option('B')],[
      rating('A','c',80,70,90),rating('B','c',50,40,upper),
    ]));
    assert.deepEqual(result.leaders,['A']);
    assert.equal(result.robustLeader,null);
  }
});

test('point-only inputs display bounds, but never prove certainty; explicit equal endpoints may', () => {
  const base=[criterion('c')];
  const opts=[option('A'),option('B')];
  for(const ratings of [
    [rating('A','c',80),rating('B','c',50,50,50)],
    [rating('A','c',80,80,80),rating('B','c',50)],
  ]){
    const result=evaluate(doc(base,opts,ratings));
    assert.deepEqual(result.rows.map(r=>[r.lower,r.upper]),[[80,80],[50,50]]);
    assert.equal(result.robustLeader,null);
  }
  assert.equal(evaluate(doc(base,opts,[
    rating('A','c',80,80,80),rating('B','c',50,50,50),
  ])).robustLeader,'A');
});

test('threshold-only criterion requires an explicit interval to prove robustness', () => {
  const criteria=[criterion('c'),criterion('must',{weight:0,threshold:20})];
  const opts=[option('A'),option('B')];
  const r=evaluate(doc(criteria,opts,[
    rating('A','c',80,75,85),rating('A','must',100),
    rating('B','c',10,5,15),rating('B','must',100,100,100),
  ]));
  assert.deepEqual(r.leaders,['A']);
  assert.equal(r.robustLeader,null);
});

test('point-only threshold failure is not certain exclusion; explicit wholly failing interval is', () => {
  const criteria=[criterion('score'),criterion('must',{weight:0,threshold:50})];
  const opts=[option('A'),option('B')];
  const base=[rating('A','score',50,50,50),rating('A','must',100,100,100),rating('B','score',100)];
  const point=evaluate(doc(criteria,opts,[...base,rating('B','must',0)]));
  assert.equal(point.rows[1].status,'excluded');
  assert.deepEqual(point.leaders,['A']);
  assert.equal(point.robustLeader,null);
  const certain=evaluate(doc(criteria,opts,[...base,rating('B','must',0,0,40)]));
  assert.equal(certain.robustLeader,'A');
  const crossing=evaluate(doc(criteria,opts,[...base,rating('B','must',0,0,50)]));
  assert.deepEqual(crossing.rows[1].uncertain,['must']);
  assert.equal(crossing.robustLeader,null);
});

test('missing and uncertainty elsewhere conservatively block robustness', () => {
  const criteria=[criterion('c',{threshold:10})];
  const opts=[option('A'),option('B')];
  const a=rating('A','c',95,90,100);
  assert.equal(evaluate(doc(criteria,opts,[a,rating('B','c',null)])).robustLeader,null);
  assert.equal(evaluate(doc(criteria,opts,[a,rating('B','c',15,5,20)])).robustLeader,null);
});

test('irrelevant missing zero-weight ratings do not prevent robust dominance', () => {
  const result=evaluate(doc([criterion('a'),criterion('b',{weight:0})],[option('A'),option('B')],[
    rating('A','a',75,70,80),rating('A','b',null),rating('B','a',25,20,30),rating('B','b',null),
  ]));
  assert.equal(result.robustLeader,'A');
  assert.deepEqual(result.rows.map(r=>r.missing),[[],[]]);
});

test('epsilon ties preserve document order and use the exact maximum rather than transitive chains', () => {
  const result=evaluate(doc([criterion('n')],[option('C'),option('B'),option('A'),option('D')],[
    rating('C','n',70-1.5e-9),rating('B','n',70-0.8e-9),rating('A','n',70),rating('D','n',70),
  ]));
  assert.deepEqual(result.rows.map(r=>r.id),['C','B','A','D']);
  assert.deepEqual(result.leaders,['B','A','D']);
  assert.equal(result.robustLeader,null);
});

test('empty authoring states and extreme legal magnitudes remain well-defined', () => {
  assert.deepEqual(evaluate(doc([],[],[])).rows,[]);
  const noCriteria=evaluate(doc([],[option('A')],[]));
  assert.equal(noCriteria.rows[0].status,'ready');
  assert.equal(noCriteria.rows[0].score,null);
  assert.deepEqual(noCriteria.leaders,[]);
  const extreme=evaluate(doc([criterion('n',{min:-1e9,max:1e9,weight:Number.MIN_VALUE})],[option('A')],[
    rating('A','n',0,-1e9,1e9),
  ]));
  assert.deepEqual([extreme.rows[0].score,extreme.rows[0].lower,extreme.rows[0].upper],[50,0,100]);
});

test('separate ID namespaces and prototype-like IDs are safe', () => {
  const result=evaluate(doc([criterion('constructor')],[option('constructor'),option('toString')],[
    rating('constructor','constructor',90,90,90),rating('toString','constructor',10,10,10),
  ]));
  assert.deepEqual(result.leaders,['constructor']);
  assert.equal(result.robustLeader,'constructor');
});

test('sensitivity grid has exact 21 positions; leader sets switch at observed points only', () => {
  const d=doc([criterion('a'),criterion('b')],[option('A'),option('B')],[
    rating('A','a',100),rating('A','b',0),rating('B','a',0),rating('B','b',100),
  ]);
  const result=sensitivity(d,'a');
  assert.equal(result.criterionId,'a');
  assert.equal(result.points.length,21);
  assert.deepEqual(result.switches,[50,55]); // B → tie → A; no exact breakpoint interpolation.
  for(let i=0;i<21;i++){
    const w=i*5;
    const point=result.points[i];
    assert.equal(point.weight,w);
    approx(point.scores[0].score,w);
    approx(point.scores[1].score,100-w);
    assert.deepEqual(point.leaders,w<50?['B']:w===50?['A','B']:['A']);
  }
});

test('other weights are proportionally rescaled rather than split equally', () => {
  const result=sensitivity(doc([
    criterion('a',{weight:13}),criterion('b',{weight:10}),criterion('c',{weight:30}),
  ],[option('A')],[
    rating('A','a',50),rating('A','b',80),rating('A','c',20),
  ]),'a');
  const point=result.points.find(p=>p.weight===40);
  approx(point.scores[0].score,41); // 0.5*40 + 0.8*15 + 0.2*45
});

test('sensitivity honors thresholds and does not report ineligible or incomplete scores', () => {
  const d=doc([criterion('a'),criterion('b',{threshold:50})],[option('A'),option('B'),option('C')],[
    rating('A','a',100),rating('A','b',0),
    rating('B','a',null),rating('B','b',100),
    rating('C','a',50),rating('C','b',50),
  ]);
  const result=sensitivity(d,'a');
  assert.deepEqual(result.points[0].leaders,['B']);
  assert.equal(result.points[0].scores[0].score,null);
  assert.equal(result.points[0].scores[1].score,100);
  assert.deepEqual(result.points[1].leaders,['C']);
  assert.equal(result.points[1].scores[1].score,null);
  assert.deepEqual(result.switches,[5]);
  assert.equal(result.points[20].scores[0].score,null); // Zero weight does not disable threshold.
});

test('sensitivity with no positive other weight refuses to invent comparisons or a switch', () => {
  const result=sensitivity(doc([criterion('a',{weight:0}),criterion('b',{weight:0})],[option('X')],[
    rating('X','a',70),rating('X','b',20),
  ]),'a');
  for(const point of result.points.slice(0,-1)){
    assert.deepEqual(point.leaders,[]);
    assert.deepEqual(point.scores,[{id:'X',score:null}]);
  }
  assert.deepEqual(result.points.at(-1),{weight:100,leaders:['X'],scores:[{id:'X',score:70}]});
  assert.deepEqual(result.switches,[]);
  assert.ok(result.notes.some(note=>note.includes('undefined below 100%')));
});

test('all presets evaluate, sensitivity remains bounded and every invocation is deterministic and nonmutating', () => {
  for(const key of ['database','hosting','workflow']){
    const sample=PRESETS[key];
    assert.ok(sample);
    const text=JSON.stringify(sample);
    const a=evaluate(sample);
    assert.equal(a.rows.length,sample.options.length);
    assert.deepEqual(a,evaluate(sample));
    if(sample.criteria.length){
      const id=sample.criteria[0].id;
      const grid=sensitivity(sample,id);
      assert.equal(grid.points.length,21);
      assert.deepEqual(grid,sensitivity(sample,id));
    }
    assert.equal(JSON.stringify(sample),text);
  }
  const input=freeze(doc([criterion('c')],[option('A')],[rating('A','c',10,10,10)]));
  assert.doesNotThrow(()=>evaluate(input));
  assert.doesNotThrow(()=>sensitivity(input,'c'));
});

test('invalid documents and absent sensitivity criteria are rejected', () => {
  const invalid=doc([criterion('a')],[option('A')],[]);
  assert.throws(()=>evaluate(invalid));
  assert.throws(()=>sensitivity(invalid,'a'));
  const valid=doc([criterion('a')],[option('A')],[rating('A','a',50)]);
  assert.throws(()=>sensitivity(valid,'missing'),/Unknown sensitivity criterion/);
});
