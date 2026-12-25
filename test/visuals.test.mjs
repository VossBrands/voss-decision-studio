import test from 'node:test';
import assert from 'node:assert/strict';
import { displayNumber, displayScore, mountVisuals, rankRows, rangeCoverage, sensitivitySeries } from '../src/visuals.mjs';

// Minimal document double: verifies safe DOM construction, not browser geometry.
class FakeElement {
  constructor(doc, tagName, ns = null) {
    this.ownerDocument = doc;
    this.tagName = tagName;
    this.ns = ns;
    this.className = '';
    this.children = [];
    this.attrs = new Map();
    this.content = '';
    this.open = false;
    this.scrollTop = 0;
    this.scrollLeft = 0;
  }
  set textContent(text) { this.content = String(text); this.children = []; }
  get textContent() { return this.content + this.children.map(child => child.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; this.content = ''; }
  setAttribute(key, value) { this.attrs.set(key, String(value)); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  querySelectorAll(selector) {
    const matches = [];
    for (const child of this.children) {
      if (child.className.split(' ').includes(selector.slice(1)) || child.getAttribute('class')?.split(' ').includes(selector.slice(1))) matches.push(child);
      matches.push(...child.querySelectorAll(selector));
    }
    return matches;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  allTags(tagName) {
    const tags = this.tagName === tagName ? [this] : [];
    for (const child of this.children) tags.push(...child.allTags(tagName));
    return tags;
  }
  allElements() { return [this,...this.children.flatMap(child=>child.allElements())]; }
}
const dom = {
  createElement(tag) { return new FakeElement(this,tag); },
  createElementNS(ns,tag) { return new FakeElement(this,tag,ns); },
};
function freezeDeep(value) {
  if (value && typeof value==='object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freezeDeep(child);
  }
  return value;
}
const doc = freezeDeep({
  version:1, title:'Hypothetical choices', context:'Fictional',
  criteria:[
    {id:'cost',name:'Cost',direction:'cost',weight:60,min:0,max:100,threshold:85,unit:'units'},
    {id:'fit',name:'Fit <img src=x onerror=alert(1)>',direction:'benefit',weight:40,min:0,max:10,threshold:null,unit:''},
    {id:'unweighted',name:'Inactive',direction:'benefit',weight:0,min:0,max:10,threshold:null,unit:''},
    {id:'threshold',name:'Required limit',direction:'benefit',weight:0,min:0,max:10,threshold:5,unit:''},
  ],
  options:[
    {id:'a',name:'Alpha',note:''},{id:'b',name:'Beta',note:''},{id:'x',name:'Excluded',note:''},{id:'q',name:'Unknown',note:''},
  ],
  ratings:[
    {optionId:'a',criterionId:'cost',value:20,low:18,high:22,evidence:'Observed note <script>evil()</script>'},
    {optionId:'a',criterionId:'fit',value:9,low:8,high:10,evidence:'Hypothetical'},
    {optionId:'a',criterionId:'unweighted',value:null,low:null,high:null,evidence:''},
    {optionId:'a',criterionId:'threshold',value:7,low:7,high:7,evidence:'Explicit'},
    {optionId:'b',criterionId:'cost',value:40,low:null,high:null,evidence:'Point only'},
    {optionId:'b',criterionId:'fit',value:7,low:6,high:8,evidence:''},
    {optionId:'b',criterionId:'threshold',value:8,low:null,high:null,evidence:''},
  ],
});
const result = freezeDeep({
  weightTotal:100,
  leaders:['a'],
  robustLeader:null,
  notes:['These scores are synthetic.'],
  rows:[
    {id:'b',name:'Beta',status:'ready',score:64,lower:60,upper:68,contributions:[],failed:[],uncertain:[],missing:[],evidenceCount:1},
    {id:'a',name:'Alpha',status:'ready',score:84,lower:77,upper:92,contributions:[{criterionId:'cost',normalized:0.8,contribution:48}],failed:[],uncertain:[],missing:[],evidenceCount:3},
    {id:'x',name:'Excluded',status:'excluded',score:94,lower:61,upper:95,contributions:[],failed:['cost'],uncertain:['threshold'],missing:[],evidenceCount:0},
    {id:'q',name:'Unknown',status:'incomplete',score:null,lower:null,upper:null,contributions:[],failed:[],uncertain:[],missing:['fit'],evidenceCount:0},
  ],
});
const sensitivity = freezeDeep({
  criterionId:'cost',
  points:[
    {weight:0,leaders:['a','b'],scores:[{id:'a',score:90},{id:'b',score:90},{id:'x',score:null}]},
    {weight:5,leaders:['a'],scores:[{id:'a',score:89},{id:'b',score:86},{id:'x',score:null}]},
    {weight:10,leaders:['a'],scores:[{id:'a',score:88},{id:'b',score:0},{id:'x',score:null}]},
  ],
  switches:[5],notes:['Other weights were proportionally rescaled.'],
});

test('finite score formatting distinguishes unknown from actual zero',()=>{
  assert.equal(displayScore(null),'—');
  assert.equal(displayScore(undefined),'—');
  assert.equal(displayScore(NaN),'—');
  assert.equal(displayScore('0'),'—');
  assert.equal(displayScore(0),'0.00');
  assert.equal(displayNumber(0),'0');
  assert.equal(displayNumber(0.000000001),'1e-9');
});

test('ranks only comparable ready rows descending; excluded high score does not lead',()=>{
  assert.deepEqual(rankRows(result.rows).map(entry=>[entry.row.id,entry.rank]),[['a',1],['b',2],['x',null],['q',null]]);
  assert.deepEqual(rankRows([{id:'n',status:'ready',score:null},{id:'z',status:'ready',score:0}]).map(entry=>[entry.row.id,entry.rank]),[['z',1],['n',null]]);
});

test('epsilon ties preserve input order and use competition ranking; tie groups anchor to highest score',()=>{
  const rows=[
    {id:'c',status:'ready',score:60-1.5e-9},
    {id:'b',status:'ready',score:60-0.5e-9},
    {id:'a',status:'ready',score:60},
    {id:'d',status:'ready',score:50},
  ];
  assert.deepEqual(rankRows(rows).map(entry=>[entry.row.id,entry.rank]),[['b',1],['a',1],['c',3],['d',4]]);
});

test('range coverage includes zero-weight threshold, excludes inactive criterion and distinguishes point-only',()=>{
  assert.deepEqual(rangeCoverage(doc,'a'),{active:3,explicit:3,pointOnly:0,missing:0});
  assert.deepEqual(rangeCoverage(doc,'b'),{active:3,explicit:1,pointOnly:2,missing:0});
  assert.deepEqual(rangeCoverage(doc,'q'),{active:3,explicit:0,pointOnly:0,missing:3});
});

test('sensitivity uses discrete sample points and never imputes unavailable scores',()=>{
  const data=sensitivitySeries(doc,sensitivity);
  assert.equal(data.points.length,3);
  assert.equal(data.series.length,4);
  assert.deepEqual(data.series[1].samples,[{weight:0,score:90},{weight:5,score:86},{weight:10,score:0}]);
  assert.deepEqual(data.series[2].samples.map(sample=>sample.score),[null,null,null]);
  assert.deepEqual(data.series[3].samples.map(sample=>sample.score),[null,null,null]);
});

test('sensitivity is bounded, rejects invalid weight points and malformed scores instead of making them zero',()=>{
  const data=sensitivitySeries(doc,{points:Array(30).fill({weight:15,scores:[{id:'a',score:-10},{id:'b',score:0}]})});
  assert.equal(data.points.length,21);
  assert.deepEqual(data.series[0].samples.map(sample=>sample.score),Array(21).fill(null));
  assert.deepEqual(data.series[1].samples.map(sample=>sample.score),Array(21).fill(0));
  assert.equal(sensitivitySeries(doc,{points:[{weight:101},{weight:'5'},{weight:0}]}).points.length,1);
});

test('visuals renders ranked, excluded and incomplete evidence, ranges and flags safely as text',()=>{
  const host=dom.createElement('div');
  mountVisuals(host).render({doc,result,sensitivity});
  assert.equal(host.querySelectorAll('.visuals-section').length,3);
  const cards=host.querySelectorAll('.score-card');
  assert.equal(cards.length,4);
  assert.match(cards[0].textContent,/#1AlphaReady · Point leader84.00/);
  assert.match(cards[0].textContent,/all active inputs have explicitly entered ranges/);
  assert.match(cards[1].textContent,/2 active point-only input\(s\)/);
  assert.match(cards[2].textContent,/Threshold excluded94.00\/ 100 · not eligible/);
  assert.match(cards[2].textContent,/Threshold failed at point estimate: Cost/);
  assert.match(cards[2].textContent,/Entered range can cross threshold: Required limit/);
  assert.match(cards[3].textContent,/score unavailable/);
  assert.equal(cards[3].querySelector('.score-meter'),null);
  assert.match(cards[3].textContent,/Missing required input/);
  assert.match(cards[0].textContent,/3 \/ 4 criteria have evidence notes \(not verified\)/);
  assert.ok(host.textContent.includes('<script>evil()</script>'));
  assert.equal(host.allTags('script').length,0);
  assert.equal(host.allTags('img').length,0);
  assert.equal(host.allElements().filter(element=>element.getAttribute('style')).length,0);
});

test('summary only claims robust leader when engine explicitly identifies it',()=>{
  const host=dom.createElement('div');
  const visuals=mountVisuals(host);
  visuals.render({doc,result,sensitivity:null});
  const summary=host.querySelector('.visuals-summary');
  assert.match(summary.textContent,/Range robustnessNot demonstrated/);
  visuals.render({doc,result:{...result,robustLeader:'a'}});
  assert.match(host.querySelector('.visuals-summary').textContent,/Range robustnessAlpha/);
  visuals.render({doc,result:{...result,robustLeader:'x'}});
  assert.match(host.querySelector('.visuals-summary').textContent,/Range robustnessNot demonstrated/);
});

test('meters show point and separate interval; sensitivity chart is discrete and accessible',()=>{
  const host=dom.createElement('div');
  mountVisuals(host).render({doc,result,sensitivity});
  const alpha=host.querySelectorAll('.score-meter')[0];
  assert.match(alpha.getAttribute('aria-label'),/84.00 out of 100; scenario range 77.00 to 92.00/);
  assert.equal(alpha.allTags('rect').filter(rect=>rect.getAttribute('width')==='84').length,1);
  assert.ok(alpha.allTags('line').some(line=>line.getAttribute('x1')==='77'&&line.getAttribute('x2')==='92'));
  const chart=host.querySelector('.sensitivity-chart');
  assert.equal(chart.allTags('circle').length,6);
  assert.equal(chart.allTags('path').length,0);
  assert.match(chart.getAttribute('aria-label'),/Missing and ineligible scores are omitted, not zero/);
  assert.match(host.textContent,/grid positions, not exact crossover weights/);
  const table=host.querySelectorAll('.sensitivity-table').at(-1);
  assert.match(table.textContent,/3 sampled weight scenarios/);
  assert.match(table.textContent,/10%Alpha88.000.00——/);
  assert.ok(table.allTags('th').every(cell=>['row','col'].includes(cell.getAttribute('scope'))));
});

test('selection without comparable scores shows unavailable scenario table without fabricated chart',()=>{
  const host=dom.createElement('div');
  mountVisuals(host).render({doc,result,sensitivity:{criterionId:'cost',points:[{weight:0,leaders:[],scores:[{id:'a',score:null}]}],notes:[]}});
  assert.match(host.textContent,/No comparable point scores/);
  assert.equal(host.querySelector('.sensitivity-chart'),null);
  assert.match(host.textContent,/No comparable leader/);
});

test('empty document has helpful placeholders; open details and scroll survive rerender and destroy is final',()=>{
  const host=dom.createElement('div');
  const visuals=mountVisuals(host);
  visuals.render({doc:{criteria:[],options:[],ratings:[]},result:{rows:[],weightTotal:0,leaders:[]}});
  assert.match(host.textContent,/Add alternatives and criteria/);
  assert.match(host.textContent,/Select a criterion/);
  visuals.render({doc,result,sensitivity});
  host.querySelector('.score-contributions').open=true;
  const region=host.querySelector('.visuals-scroll');
  region.scrollLeft=42;
  visuals.render({doc,result,sensitivity});
  assert.equal(host.querySelector('.score-contributions').open,true);
  assert.equal(host.querySelector('.visuals-scroll').scrollLeft,42);
  visuals.destroy();
  visuals.destroy();
  visuals.render({doc,result,sensitivity});
  assert.equal(host.children.length,0);
});

test('visuals matches live engine outputs for all three synthetic presets', async()=>{
  const { PRESETS }=await import('../src/model.mjs');
  const { evaluate,sensitivity:computeSensitivity }=await import('../src/engine.mjs');
  for (const document of Object.values(PRESETS)) {
    const evaluation=evaluate(document);
    const sampled=computeSensitivity(document,document.criteria[0].id);
    const host=dom.createElement('div');
    const visuals=mountVisuals(host);
    visuals.render({doc:document,result:evaluation,sensitivity:sampled});
    const expected=rankRows(evaluation.rows);
    const cards=host.querySelectorAll('.score-card');
    assert.equal(cards.length,document.options.length);
    expected.forEach(({row,rank},index)=>{
      assert.match(cards[index].textContent, new RegExp(rank===null?'^—':`^#${rank}`));
      assert.ok(cards[index].textContent.includes(row.name));
      assert.ok(cards[index].textContent.includes(displayScore(row.score)));
    });
    const summary=host.querySelector('.visuals-summary');
    if (evaluation.robustLeader===null) assert.match(summary.textContent,/Range robustnessNot demonstrated/);
    else assert.ok(summary.textContent.includes('Range robustness'+document.options.find(option=>option.id===evaluation.robustLeader).name));
    const chart=host.querySelector('.sensitivity-chart');
    const nonnull=sampled.points.flatMap(point=>point.scores).filter(value=>value.score!==null).length;
    assert.equal(chart?.allTags('circle').length??0,nonnull);
  }
});
