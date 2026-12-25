import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPreview} from '../src/preview.mjs';
test('preview binds loopback and serves only application assets',async t=>{
 const s=createPreview();await new Promise((r,j)=>{s.once('error',j);s.listen(0,'127.0.0.1',r);});t.after(()=>new Promise(r=>s.close(r)));
 const base='http://127.0.0.1:'+s.address().port;const page=await fetch(base+'/');assert.equal(page.status,200);assert.match(await page.text(),/Decision Studio/);assert.match(page.headers.get('content-security-policy'),/connect-src 'none'/);assert.match(page.headers.get('x-robots-tag'),/noindex/);
 for(const path of ['/styles.css','/src/app.mjs','/src/model.mjs','/src/engine.mjs','/src/editor.mjs','/src/visuals.mjs','/src/report.mjs','/src/guard.mjs','/src/guard-ui.mjs','/src/json-strict.mjs'])assert.equal((await fetch(base+path)).status,200,path);
 for(const path of ['/README.md','/.git/config','/src/preview.mjs','/index.html?x=1','/test/model.test.mjs'])assert.equal((await fetch(base+path)).status,404,path);
 assert.equal((await fetch(base+'/',{method:'HEAD'})).status,200);assert.equal((await fetch(base+'/',{method:'POST'})).status,405);
});
