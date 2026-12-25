// Packs this reviewed, fixed module graph into an offline private preview.
// Not a general-purpose JS bundler; it intentionally rejects unsupported module syntax.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const order=['json-strict','model','engine','report','editor','visuals','guard','guard-ui','app'];
export async function buildStandalone() {
 let js='';
 for(const name of order){
  let source=await readFile(resolve(root,'src',name+'.mjs'),'utf8');source=source.replace(/\r\n?/g,'\n');
  const exports=[];
  source=source.replace(/^import\s+\{([\s\w,]+)\}\s+from\s+['"]\.\/([a-z-]+)\.mjs['"];?\s*$/gm,(_m,names,dep)=>{
   if(!order.includes(dep)||order.indexOf(dep)>=order.indexOf(name))throw Error('Unexpected module dependency');
   if(!names.split(',').every(n=>/^\s*[A-Za-z_$][\w$]*\s*$/.test(n)))throw Error('Unsupported import syntax');
   return 'const {'+names+'}=modules['+JSON.stringify(dep)+'];';
  });
  source=source.replace(/^export\s+(?=(?:async\s+)?function\s+([\w$]+)|(?:const|let|class)\s+([\w$]+))/gm,(_m,fn,v)=>{exports.push(fn??v);return '';});
  if(/^\s*(?:import|export)\s/m.test(source))throw Error('Unsupported module syntax');
  if(!exports.every(x=>/^[A-Za-z_$][\w$]*$/.test(x)))throw Error('Unexpected export');
  js+='modules['+JSON.stringify(name)+']=(()=>{\n'+source+'\nreturn Object.freeze({'+exports.join(',')+'});\n})();\n';
 }
 js='const modules=Object.create(null);\n'+js;
 const css=(await readFile(resolve(root,'styles.css'),'utf8')).replace(/\r\n?/g,'\n');
 let html=await readFile(resolve(root,'index.html'),'utf8');
 if(/<\/script/i.test(js)||/<\/style/i.test(css))throw Error('Unexpected closing element in source');
 const hash=v=>createHash('sha256').update(v).digest('base64');
 const policy="default-src 'none';script-src 'sha256-"+hash('\n'+js+'\n')+"';style-src 'sha256-"+hash('\n'+css+'\n')+"';img-src data:;connect-src 'none';base-uri 'none';object-src 'none';form-action 'none'";
 const meta=/<meta\s+http-equiv="Content-Security-Policy"\s+content="[^"]*"\s*\/?\s*>/i;
 const style=/<link\s+rel="stylesheet"\s+href="\.\/styles\.css"\s*\/?\s*>/i;
 const module=/<script\s+type="module"\s+src="\.\/src\/app\.mjs"\s*>\s*<\/script>/i;
 if(!meta.test(html)||!style.test(html)||!module.test(html))throw Error('Unexpected entrypoint template');
 html=html.replace(meta,'<meta http-equiv="Content-Security-Policy" content="'+policy+'">').replace(style,()=>'<style>\n'+css+'\n</style>').replace(module,()=>'<script type="module">\n'+js+'\n</script>');
 return html;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const out=process.argv[2];if(!out)throw Error('Usage: node scripts/pack-standalone.mjs <output.html>');const html=await buildStandalone();await writeFile(resolve(out),html,{flag:'wx'});console.log('Offline preview saved.');}
