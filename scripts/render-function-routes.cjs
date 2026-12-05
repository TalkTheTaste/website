// Only real dynamic endpoints should consume the shared Workers allowance.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
function routes(){
 const include=new Set();
 function exact(route){include.add(route);if(!path.posix.basename(route).includes('.'))include.add(route+'/');}
 function apiEndpoints(filename,prefix){const source=fs.readFileSync(path.join(root,filename),'utf8');for(const match of source.matchAll(/\bpath\s*[!=]==?\s*['"]([^'"]+)['"]/g))exact(prefix+'/'+match[1].replace(/^\//,''));for(const match of source.matchAll(/\bpath\.startsWith\(['"]([^'"]+)['"]\)/g))include.add(prefix+match[1]+'*');}
 apiEndpoints('functions/api/[[path]].js','/api');
 apiEndpoints('lib/booking-api.mjs','/api/booking');
 function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const filename=path.join(dir,entry.name);if(entry.isDirectory()){walk(filename);continue;}if(!entry.name.endsWith('.js')||entry.name.startsWith('_'))continue;const relative=path.relative(path.join(root,'functions'),filename).split(path.sep).join('/');if(relative==='api/[[path]].js'||relative==='api/booking/[[path]].js')continue;let route='/'+relative.replace(/\.js$/,'').replace(/\/index$/,'');if(route.includes('['))include.add(route.slice(0,route.indexOf('['))+'*');else exact(route);}}
 walk(path.join(root,'functions'));
 // Small, established API families keep room for future endpoints without routing /api/*.
 for(const prefix of ['/api/portfolio','/api/notifications/whatsapp']){
  for(const route of include)if(route===prefix||route.startsWith(prefix+'/'))include.delete(route);
  exact(prefix);include.add(prefix+'/*');
 }
 const wildcards=[...include].filter(route=>route.endsWith('*'));
 for(const route of include)if(!route.includes('*')&&wildcards.some(pattern=>route.startsWith(pattern.slice(0,-1))))include.delete(route);
 const exclude=['/assets/*','/css/*','/js/*','/images/*','/*.html','/TTTprofile.pdf','/robots.txt','/llms.txt','/*.php','/*.ini','/*.sql','/*.bak'];
 const result={version:1,include:[...include].sort(),exclude};
 if(include.size+exclude.length>100||[...include,...exclude].some(p=>p.length>100))throw Error('Function routing exceeds Cloudflare limits.');
 return result;
}
module.exports=routes;
if(require.main===module){const result=routes();fs.writeFileSync(path.join(root,'_routes.json'),JSON.stringify(result,null,2)+'\n');console.log(`Prepared ${result.include.length} dynamic invocation routes; static and unknown paths bypass Functions.`);}
