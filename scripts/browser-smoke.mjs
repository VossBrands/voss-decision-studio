import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createPreview} from '../src/preview.mjs';
import {buildStandalone} from './pack-standalone.mjs';
const executable=process.env.BROWSER_EXE;
if(!executable)throw Error('Set BROWSER_EXE to an existing trusted Chromium/Edge binary.');
const out=resolve(process.env.QA_OUT??'test-output');
await mkdir(out,{recursive:true});
const profile=await mkdtemp(join(tmpdir(),'voss-decision-qa-'));
const server=createPreview();await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r)});
const base='http://127.0.0.1:'+server.address().port;
const offline=join(out,'decision-studio-offline.html');await writeFile(offline,await buildStandalone(),{flag:'wx'});
const offlineUrl=pathToFileURL(offline).href;
const child=spawn(executable,['--headless=new','--disable-gpu','--disable-background-networking','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
const nap=ms=>new Promise(r=>setTimeout(r,ms));let ws;
const pending=new Map(),errors=[],network=[],blocked=[];let seq=0;
try{
 let port;for(let i=0;i<100;i++){try{port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];break;}catch{await nap(100);}}
 assert.match(port??'',/^\d+$/);
 const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();const tab=tabs.find(t=>t.type==='page');assert.ok(tab);
 ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
 const command=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(pending.delete(id))j(Error('CDP timeout '+method));},12000).unref();});
 const permitted=u=>u.startsWith(base+'/')||u===offlineUrl||u.startsWith('data:')||u.startsWith('blob:');
 ws.addEventListener('message',event=>{const m=JSON.parse(event.data);if(m.id){const q=pending.get(m.id);if(q){pending.delete(m.id);m.error?q.j(Error(m.error.message)):q.r(m.result);}return;}
  if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);
  if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')errors.push(m.params.entry.text);
  if(m.method==='Network.requestWillBeSent')network.push(m.params.request.url);
  if(m.method==='Fetch.requestPaused'){const {requestId,request}=m.params;const ok=permitted(request.url);if(!ok)blocked.push(request.url);void command(ok?'Fetch.continueRequest':'Fetch.failRequest',ok?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(()=>{});}
 });
 const evalPage=async expression=>{const r=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('Browser expression failed: '+r.exceptionDetails.text);return r.result.value;};
 const click=label=>evalPage("(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==="+JSON.stringify(label)+");if(!b)throw Error('Missing control');b.click();return true})()");
 const choose=(label,value)=>evalPage("(()=>{const x=[...document.querySelectorAll('select')].find(n=>n.getAttribute('aria-label')==="+JSON.stringify(label)+");x.value="+JSON.stringify(value)+";x.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
 const key=(name,value)=>evalPage("(()=>{const x=[...document.querySelectorAll('[data-focus-key]')].find(n=>n.getAttribute('data-focus-key')==="+JSON.stringify(name)+");if(!x)throw Error('Missing field');x.value="+JSON.stringify(value)+";x.closest('form').requestSubmit();return true})()");
 const lead=()=>evalPage("document.querySelector('.hero-value')?.textContent");
 const waitReady=async()=>{for(let i=0;i<80;i++){if(await evalPage("Boolean(document.querySelector('.decision-editor')&&document.querySelector('.sensitivity-chart')&&document.querySelector('.hero-value'))"))return;await nap(100);}throw Error('Workbench did not render');};
 await command('Page.enable');await command('Runtime.enable');await command('Network.enable');await command('Log.enable');await command('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
 await command('Emulation.setDeviceMetricsOverride',{width:1536,height:1100,deviceScaleFactor:1,mobile:false});
 await command('Page.navigate',{url:base+'/'});await waitReady();
 assert.equal(await lead(),'Embedded store');
 assert.ok(await evalPage("document.body.textContent.includes('72.8') || document.body.textContent.includes('72.81')"));
 await choose('Sensitivity criterion','throughput');
 assert.ok(await evalPage("document.querySelector('.sensitivity-chart')!==null"));
 const shot=await command('Page.captureScreenshot',{format:'png'});await writeFile(join(out,'decision-desktop.png'),Buffer.from(shot.data,'base64'));await evalPage("document.querySelector('.sensitivity-chart').scrollIntoView({block:'center'})");await nap(100);const chart=await command('Page.captureScreenshot',{format:'png'});await writeFile(join(out,'decision-sensitivity.png'),Buffer.from(chart.data,'base64'));
 await key('criterion:throughput:weight','100');assert.equal(await lead(),'Distributed document store');
 await key('criterion:throughput:min','100000');assert.equal(await lead(),'Distributed document store');assert.ok(await evalPage("document.querySelector('.editor-help').textContent.includes('not applied')"));await click('Discard unapplied edits');
 await choose('Choose example','hosting');await click('Load example');assert.ok(await evalPage("document.body.textContent.includes('Incomplete') || document.body.textContent.includes('incomplete')"));assert.ok(await evalPage("document.body.textContent.includes('threshold')"));
 await choose('Choose example','workflow');await click('Load example');assert.equal(await lead(),'Staged review and automated checks');assert.ok(await evalPage("document.body.textContent.includes('Robust under supplied ranges')"));
 const verdict=()=>evalPage("document.querySelector('.guard-verdict > h3')?.textContent");
 assert.equal(await verdict(),'No baseline loaded');
 await evalPage("(()=>{const f=document.querySelector('.guard-policy');f.querySelector('[aria-label=\"Minimum point-score margin\"]').value='5';for(const x of f.querySelectorAll('input[type=checkbox]'))x.checked=true;f.requestSubmit();return true})()");
 assert.equal(await verdict(),'PASS · policy holds');
 await evalPage("document.querySelector('#decision-guard').scrollIntoView({block:'start'})");await nap(100);
 const passShot=await command('Page.captureScreenshot',{format:'png'});await writeFile(join(out,'decision-guard-pass.png'),Buffer.from(passShot.data,'base64'));
 await command('Page.setDownloadBehavior',{behavior:'allow',downloadPath:out});await click('Export baseline');
 let baseline;for(let i=0;i<50;i++){try{baseline=JSON.parse(await readFile(join(out,'decision-baseline.json'),'utf8'));break;}catch{await nap(100);}}
 assert.equal(baseline?.policy.selectedId,'staged');assert.equal(baseline.policy.requireRobust,true);
 await evalPage("(()=>{const get=k=>[...document.querySelectorAll('[data-focus-key]')].find(x=>x.getAttribute('data-focus-key')===k);get('rating:staged:audit:value').value='50';get('rating:staged:audit:low').value='40';get('rating:staged:audit:high').value='60';get('rating:staged:audit:value').closest('form').requestSubmit();return true})()");
 assert.equal(await verdict(),'REVIEW · policy needs attention');
 await evalPage("document.querySelector('#decision-guard').scrollIntoView({block:'start'})");await nap(100);
 const reviewShot=await command('Page.captureScreenshot',{format:'png'});await writeFile(join(out,'decision-guard-review.png'),Buffer.from(reviewShot.data,'base64'));
 await click('Export guard report');let guardReport;for(let i=0;i<50;i++){try{guardReport=JSON.parse(await readFile(join(out,'decision-guard-report.json'),'utf8'));break;}catch{await nap(100);}}
 assert.equal(guardReport?.verdict,'review');assert.equal(guardReport?.checks.find(x=>x.code==='definition').status,'pass');assert.equal(guardReport?.checks.find(x=>x.code==='unique-leader').status,'review');
 await click('Load example');assert.equal(await verdict(),'PASS · policy holds');
 await click('Clear baseline');assert.equal(await verdict(),'No baseline loaded');
 await evalPage("(()=>{const x=document.querySelector('input[aria-label=\"Import baseline JSON file\"]');const d=new DataTransfer();d.items.add(new File(["+JSON.stringify(JSON.stringify(baseline))+"],'baseline.json',{type:'application/json'}));x.files=d.files;x.dispatchEvent(new Event('change',{bubbles:true}));return true})()");await nap(250);
 assert.equal(await verdict(),'PASS · policy holds');

 await command('Page.setDownloadBehavior',{behavior:'allow',downloadPath:out});await click('Export ADR');await click('Export project');
 let report,project;for(let i=0;i<50;i++){try{report=await readFile(join(out,'decision-record.md'),'utf8');project=JSON.parse(await readFile(join(out,'decision.json'),'utf8'));break;}catch{await nap(100);}}
 assert.ok(report?.includes('Staged review and automated checks'));assert.equal(project?.title,'Choose a release approval workflow');
 const importDoc=async data=>{await evalPage("(()=>{const x=document.querySelector('input[aria-label=\"Import decision JSON\"]');const d=new DataTransfer();d.items.add(new File(["+JSON.stringify(JSON.stringify(data))+"],'synthetic.json',{type:'application/json'}));x.files=d.files;x.dispatchEvent(new Event('change',{bubbles:true}));return true})()");await nap(200);};
 await importDoc({version:999});assert.ok(await evalPage("document.querySelector('.statusline').textContent.includes('Import rejected')"));assert.equal(await lead(),'Staged review and automated checks');
 await importDoc(project);assert.ok(await evalPage("document.querySelector('.statusline').textContent.includes('Decision imported')"));
 await click('Start a blank decision');assert.equal(await lead(),'No eligible result');
 await click('Add criterion');await click('Add option');assert.ok(await evalPage("document.querySelectorAll('input[data-focus-key^=\"rating:\"]').length>=3"));
 await choose('Choose example','database');await click('Load example');
 await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await nap(100);
 assert.ok(await evalPage("document.documentElement.scrollWidth<=document.documentElement.clientWidth+1"));
 await evalPage("window.scrollTo(0,0)");await nap(100);const mobile=await command('Page.captureScreenshot',{format:'png'});await writeFile(join(out,'decision-mobile.png'),Buffer.from(mobile.data,'base64'));
 await command('Page.navigate',{url:offlineUrl});await waitReady();assert.equal(await lead(),'Embedded store');
 await key('criterion:throughput:weight','100');assert.equal(await lead(),'Distributed document store');await click('Load example');await click('Create baseline');assert.equal(await verdict(),'PASS · policy holds');await key('criterion:throughput:weight','100');assert.equal(await verdict(),'REVIEW · policy needs attention');
 const nonlocal=network.filter(u=>!permitted(u));assert.equal(nonlocal.length,0);assert.equal(blocked.length,0);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,requests:network.length,external:nonlocal.length,blocked:blocked.length,errors:errors.length,verified:'default score, weight change, invalid edit, missing/uncertain, robust comparison, import/export, blank and add, narrow viewport, baseline create/export/import and regression review, offline HTML guard'}));
}finally{try{ws?.close()}catch{}child.kill();await new Promise(r=>server.close(r));}
