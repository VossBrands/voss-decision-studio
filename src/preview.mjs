import http from 'node:http';
import {readFile,lstat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const allowed=new Map([['/','index.html'],['/index.html','index.html'],['/styles.css','styles.css'],...['app','model','engine','editor','visuals','report','guard','guard-ui','json-strict'].map(n=>['/src/'+n+'.mjs','src/'+n+'.mjs'])]);
const mimetype=p=>p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8';
export function createPreview(){return http.createServer(async(req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'none';script-src 'self';style-src 'self';img-src 'self' data:;connect-src 'none';base-uri 'none';object-src 'none';frame-ancestors 'none';form-action 'none'");
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Robots-Tag','noindex, nofollow');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','no-store');
 if(!['GET','HEAD'].includes(req.method)){res.statusCode=405;res.setHeader('Allow','GET, HEAD');return res.end();}
 const rel=allowed.get(req.url);if(!rel){res.statusCode=404;return res.end();}
 try{let parent=root;for(const part of rel.split('/').slice(0,-1)){parent=resolve(parent,part);const p=await lstat(parent);if(!p.isDirectory()||p.isSymbolicLink())throw Error();}
 const full=resolve(root,rel),st=await lstat(full);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>512*1024)throw Error();const data=await readFile(full);if(data.length>512*1024)throw Error();res.setHeader('Content-Type',mimetype(rel));res.setHeader('Content-Length',data.length);res.end(req.method==='HEAD'?undefined:data);}
 catch{res.statusCode=404;res.end();}
 });}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const port=Number(process.env.PORT??4176);if(!Number.isInteger(port)||port<0||port>65535){console.error('Invalid PORT');process.exitCode=2;}else{const s=createPreview();s.on('error',()=>{console.error('Unable to bind loopback preview.');process.exitCode=2;});s.listen(port,'127.0.0.1',()=>console.log('Decision Studio: http://127.0.0.1:'+s.address().port));}}
