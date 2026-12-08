// Explicit, idempotent content update. Never runs in the deployment build.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
if(!process.argv.includes('--apply'))throw Error('Use --apply to change existing article authors.');
const backupRoot=process.env.EDITORIAL_BACKUP_DIR;if(!backupRoot)throw Error('Set a private EDITORIAL_BACKUP_DIR outside Git.');
const {token}=JSON.parse(execFileSync('./node_modules/.bin/wrangler',['auth','token','--json'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));
const url='https://api.cloudflare.com/client/v4/accounts/37d41cec41f034832da24df0dac933bd/storage/kv/namespaces/86a29cb479ca48b9b3e0eea3083f4404/values/posts';
async function read(){const r=await fetch(url,{headers:{Authorization:'Bearer '+token}});if(!r.ok)throw Error('Posts read failed: '+r.status);return r.text();}
const before=await read(),posts=JSON.parse(before);if(!Array.isArray(posts)||!posts.length)throw Error('Unexpected posts store. No records changed.');
fs.mkdirSync(backupRoot,{recursive:true,mode:0o700});fs.writeFileSync(path.join(backupRoot,'posts-before-authors-'+Date.now()+'.json'),before,{mode:0o600});
const changed=posts.filter(p=>p.author!=='TTT team').length,now=Date.now();
const next=posts.map(p=>p.author==='TTT team'?p:{...p,author:'TTT team',updatedAt:now});
for(let i=0;i<posts.length;i++){const {author,updatedAt,...rest}=posts[i],{author:a,updatedAt:u,...after}=next[i];if(JSON.stringify(rest)!==JSON.stringify(after))throw Error('An unrelated field changed. No records written.');}
if(changed){if(await read()!==before)throw Error('Posts changed during preparation. Retry after checking the latest records.');const r=await fetch(url,{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'text/plain'},body:JSON.stringify(next)});if(!r.ok||(await r.json()).success!==true)throw Error('Author update was not confirmed.');}
let verified=false;for(let attempt=0;attempt<24;attempt++){const current=JSON.parse(await read());if(current.length===posts.length&&current.every(p=>p.author==='TTT team')){verified=true;break;}await new Promise(resolve=>setTimeout(resolve,5000));}
if(!verified)throw Error('Read-back still pending. Inspect the current store before trying another write.');
const report={verifiedAt:new Date().toISOString(),author:'TTT team',records:posts.length,changed,slugsAndSchedulesPreserved:true,articleContentAndImagesPreserved:true};
fs.mkdirSync('reports/journal-repair-2026-12-08',{recursive:true});fs.writeFileSync('reports/journal-repair-2026-12-08/author-update.json',JSON.stringify(report,null,2));console.log(report);
