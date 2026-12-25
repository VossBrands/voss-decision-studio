import {normalizeDocument,parseDocument,stringifyDocument,PRESETS} from './model.mjs';
import {evaluate,sensitivity} from './engine.mjs';
import {markdownReport,jsonReport} from './report.mjs';
import {mountEditor} from './editor.mjs';
import {mountVisuals} from './visuals.mjs';
import {mountGuard} from './guard-ui.mjs';
const el=(tag,attrs={},...children)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')n.className=v;else if(k==='text')n.textContent=v;else n.setAttribute(k,v);}for(const child of children)n.append(typeof child==='string'?document.createTextNode(child):child);return n;};
const button=(text,fn,cls='')=>{const n=el('button',{type:'button',class:'button '+cls,text});n.addEventListener('click',fn);return n;};
const option=(value,text)=>el('option',{value,text});
let doc=normalizeDocument(PRESETS.database), result, criterionId=doc.criteria[0]?.id??null, revision=0, downloadUrl=null;
const status=el('p',{class:'statusline',role:'status','aria-live':'polite',text:'Fictional example loaded. Replace its assumptions with your own evidence.'});
const preset=el('select',{'aria-label':'Choose example'},option('database','Database architecture'),option('hosting','Hosting approach'),option('workflow','Engineering workflow'));
const loadButton=button('Load example',()=>replace(PRESETS[preset.value],'Loaded fictional example.'));
const importInput=el('input',{type:'file',accept:'.json,application/json','aria-label':'Import decision JSON',hidden:''});
importInput.addEventListener('change',async()=>{const file=importInput.files?.[0];importInput.value='';if(!file||!guardDraft())return;const token=++revision;try{if(file.size>128*1024)throw Error('Decision file exceeds 128 KiB.');const next=parseDocument(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));if(token!==revision||!guardDraft())return;replace(next,'Decision imported.');}catch(e){if(token===revision)announce('Import rejected: '+errorText(e));}});
const toolbar=el('div',{class:'toolbar'},el('span',{class:'chip',text:'LOCAL WORKSPACE'}),el('label',{class:'field'},el('span',{text:'Example'}),preset),loadButton,button('Import',()=>{if(guardDraft())importInput.click();}),button('Export project',()=>{if(!guardDraft())return;try{const text=stringifyDocument(doc);if(new TextEncoder().encode(text).length>128*1024)throw Error('Project exceeds the 128 KiB import limit. Shorten evidence notes before exporting.');download(text,'decision.json','application/json');}catch(e){announce(errorText(e));}}),button('Export ADR',()=>{if(!guardDraft())return;try{download(markdownReport(doc,result),'decision-record.md','text/markdown');}catch(e){announce(errorText(e));}},'primary'),importInput);
const title=el('h2',{class:'decision-title',text:doc.title});
const description=el('p',{class:'muted',text:doc.context});
const winner=el('strong',{class:'hero-value',text:'Not evaluated'}), certainty=el('p',{class:'muted'});
const metrics=el('div',{class:'metrics'},el('div',{class:'metric'},el('span',{class:'metric-label',text:'POINT LEADER'}),winner,certainty));
const criterionSelect=el('select',{'aria-label':'Sensitivity criterion'});
criterionSelect.addEventListener('change',()=>{criterionId=criterionSelect.value;renderAnalysis();});
const editorHost=el('div',{class:'editor-host'}),visualHost=el('div',{class:'visuals-host'});
const heading=(name,sub)=>el('div',{class:'panel-heading'},el('h2',{text:name}),el('p',{class:'muted',text:sub}));
const editorPanel=el('section',{class:'panel editor-panel',id:'decision-inputs'},heading('Decision inputs','Document alternatives, criteria, rating intervals, and evidence. Apply each change to recalculate.'),el('div',{class:'control-row'},button('Discard unapplied edits',()=>{editor.render(doc);revision++;announce('Unapplied form edits discarded; committed decision retained.');}),button('Start a blank decision',()=>replace({version:1,title:'Untitled decision',context:'State the problem and constraints.',criteria:[],options:[],ratings:[]},'Started a blank decision.'))),editorHost);
const insightsPanel=el('section',{class:'panel insights-panel',id:'decision-insights'},heading('Evidence and trade-offs','Scores are scenarios based on entered assumptions, not an automated approval.'),el('div',{class:'control-row'},el('label',{class:'field'},el('span',{text:'Vary criterion weight'}),criterionSelect),button('Export analysis',()=>{if(!guardDraft())return;try{download(jsonReport(doc,result),'decision-analysis.json','application/json');}catch(e){announce(errorText(e));}})),visualHost);
const brand=el('div',{class:'brand'},el('span',{class:'brand-mark','aria-hidden':'true'}),el('div',{},el('p',{class:'eyebrow',text:'VOSS LABS / ENGINEERING INTELLIGENCE'}),el('h1',{text:'Decision Studio'}),el('p',{class:'subtitle',text:'A decision you can defend.'})));
const hero=el('section',{class:'panel decision-hero'},el('div',{class:'hero-copy'},el('p',{class:'eyebrow',text:'DECISION WORKSPACE'}),title,description,el('div',{class:'jump-links'},el('a',{href:'#decision-inputs',text:'Edit inputs'}),el('a',{href:'#decision-insights',text:'Explore results'}),el('a',{href:'#decision-guard',text:'Regression guard'}))),metrics);
const guardHost=el('div',{class:'guard-host'});
const guardPanel=el('section',{class:'panel guard-panel',id:'decision-guard'},heading('Decision Regression Guard','Freeze a reviewed baseline and see when a new assumption or result requires review. Export the same baseline to verify a candidate in CI.'),guardHost);
const footer=el('footer',{class:'footer'},el('span',{text:'Voss Decision Studio · v0.2 experimental'}),el('span',{text:'Local, deterministic calculations · No uploads · Export to retain your work'}));
document.querySelector('#app').append(el('div',{class:'app-shell'},el('header',{class:'topbar'},brand,toolbar),hero,guardPanel,el('main',{class:'workspace'},editorPanel,insightsPanel),status,footer));
const visuals=mountVisuals(visualHost);
const editor=mountEditor(editorHost,{onChange(next){try{doc=normalizeDocument(next);revision++;renderAnalysis();announce('Decision updated. Analysis recalculated.');}catch(e){announce(errorText(e));}}});
const regressionGuard=mountGuard(guardHost,{onDownload:download,canUse:guardDraft,onStatus:announce});
function errorText(e){return typeof e?.message==='string'?e.message.slice(0,200):'Operation rejected.';}
function announce(s){status.textContent=s;}
function guardDraft(){if(editor.hasPendingEdits?.()){announce('Unapplied edits exist. Apply the forms or use Discard unapplied edits first.');return false;}return true;}
function replace(next,message){if(!guardDraft())return;try{const copy=normalizeDocument(next);doc=copy;revision++;criterionId=doc.criteria[0]?.id??null;editor.render(doc);renderAnalysis();announce(message);}catch(e){announce(errorText(e));}}
function download(data,name,type){const body=typeof data==='string'?data:JSON.stringify(data,null,2);if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl=URL.createObjectURL(new Blob([body],{type}));const a=el('a',{href:downloadUrl,download:name});document.body.append(a);a.click();a.remove();announce('Export prepared locally.');}
function renderAnalysis(){try{
 result=evaluate(doc);title.textContent=doc.title;description.textContent=doc.context;
 const leaders=result.leaders.map(id=>doc.options.find(o=>o.id===id)?.name||id);
 winner.textContent=leaders.length?leaders.join(' / '):'No eligible result';
 certainty.textContent=result.robustLeader?'Robust under supplied ranges (not a real-world guarantee).':leaders.length?'Provisional under entered assumptions; inspect uncertainty and missing evidence.':'Add evidence, weights and valid ratings to compare.';
 if(!doc.criteria.some(c=>c.id===criterionId))criterionId=doc.criteria[0]?.id??null;
 const existing=[...criterionSelect.options].map(x=>[x.value,x.textContent]);const desired=doc.criteria.map(c=>[c.id,c.name]);
 if(JSON.stringify(existing)!==JSON.stringify(desired)){criterionSelect.replaceChildren(...desired.map(([id,name])=>option(id,name)));}
 if(criterionId)criterionSelect.value=criterionId;criterionSelect.disabled=!criterionId;
 const chart=criterionId?sensitivity(doc,criterionId):null;
 visuals.render({doc,result,sensitivity:chart});
 regressionGuard.render(doc);
 }catch(e){announce('Analysis unavailable: '+errorText(e));}}
window.addEventListener('pagehide',()=>{if(downloadUrl){URL.revokeObjectURL(downloadUrl);downloadUrl=null;}});
editor.render(doc);renderAnalysis();
