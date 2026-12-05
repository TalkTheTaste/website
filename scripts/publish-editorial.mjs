// Explicit release command only. Never runs during a build or a scheduled job.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {makeSeries} from '../data/editorial-series.mjs';
const release='2026-12-seven-guides-v1';
const account='37d41cec41f034832da24df0dac933bd',namespace='86a29cb479ca48b9b3e0eea3083f4404',project='talkthetastewebsite';
if(!process.argv.includes('--publish'))throw Error('Use --publish only after QA and a successful production deployment.');
const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const {token}=JSON.parse(execFileSync('./node_modules/.bin/wrangler',['auth','token','--json'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));
async function cf(route,options={}){const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+route,{...options,headers:{Authorization:'Bearer '+token,...options.headers}});if(!response.ok)throw Error('Cloudflare request failed: '+response.status);return response;}
const projectInfo=await(await cf('/pages/projects/'+project)).json();
const deployment=projectInfo.result?.canonical_deployment;
if(deployment?.deployment_trigger?.metadata?.commit_hash!==commit||deployment?.latest_stage?.status!=='success')throw Error('This commit is not the successful canonical production deployment. No posts changed.');
const route='/storage/kv/namespaces/'+namespace+'/values/posts';
const before=await(await cf(route)).text(),previous=JSON.parse(before);
if(!Array.isArray(previous))throw Error('Unexpected posts store. No posts changed.');
const backupRoot=process.env.EDITORIAL_BACKUP_DIR;if(!backupRoot)throw Error('Set EDITORIAL_BACKUP_DIR to a private directory outside Git.');
fs.mkdirSync(backupRoot,{recursive:true,mode:0o700});fs.chmodSync(backupRoot,0o700);const backup=path.join(backupRoot,'posts-before-publication-'+Date.now()+'.json');fs.writeFileSync(backup,before,{mode:0o600});
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dubai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const manifest=JSON.parse(fs.readFileSync('reports/editorial-2026-12/images.json','utf8'));
const series=makeSeries({date,manifest}),next=previous.map(p=>({...p}));
for(const post of series){const index=next.findIndex(p=>p.slug===post.slug);if(index>=0&&next[index].editorialRelease===release)continue;const old=index>=0?next[index]:null;const record={...old,...post,id:old?.id||post.id,createdAt:old?.createdAt||post.createdAt,editorialRelease:release,...(post.status==='published'?{publishedAt:new Date().toISOString()}:{})};delete record.thumbnailSourceHash;if(index>=0)next[index]=record;else next.push(record);}
for(const post of next)if(/^social-media-management-cost-dubai-[2-6]$/.test(post.slug)&&post.status!=='archived'){post.status='archived';post.redirectTo='/blog/social-media-management-cost-dubai/';post.archiveReason='Duplicate pricing guide consolidated into original URL; content retained.';post.updatedAt=Date.now();}
if(new Set(next.map(p=>p.slug)).size!==next.length)throw Error('Unexpected duplicate slug. No posts changed.');
const expected=new Set(series.map(p=>p.slug));for(const p of previous){if(expected.has(p.slug)||/^social-media-management-cost-dubai-[2-6]$/.test(p.slug))continue;if(JSON.stringify(p)!==JSON.stringify(next.find(n=>n.id===p.id)))throw Error('Unrelated record changed. No posts changed.');}
if(await(await cf(route)).text()!==before)throw Error('Posts changed during preparation. Rerun after reviewing current content. No posts changed.');
if(JSON.stringify(next)!==JSON.stringify(previous)){
 const written=await(await cf(route,{method:'PUT',headers:{'Content-Type':'text/plain'},body:JSON.stringify(next)})).json();
 if(written.success!==true)throw Error('Store did not confirm the write. Inspect the backup before retrying.');
}
// KV writes are eventually consistent. Verification retries reads, never writes.
let after;
for(let attempt=0;attempt<24;attempt++){
 after=JSON.parse(await(await cf(route)).text());
 if(series.every(p=>after.filter(x=>x.slug===p.slug&&x.editorialRelease===release).length===1))break;
 if(attempt===23)throw Error('Read-back still pending. Do not create duplicates; inspect the private backup and current records.');
 await new Promise(resolve=>setTimeout(resolve,5000));
}
const originals=fs.readdirSync(backupRoot).filter(f=>/^posts-before-publication-/.test(f)).sort();
const original=originals.map(f=>fs.readFileSync(path.join(backupRoot,f),'utf8')).find(raw=>!JSON.parse(raw).some(p=>p.editorialRelease===release))||before;
const report={release,commit,publishedAt:after.find(p=>p.slug===series[0].slug)?.publishedAt||new Date().toISOString(),verifiedAt:new Date().toISOString(),timeZone:'Asia/Dubai',previousRecords:JSON.parse(original).length,totalRecords:after.length,archivedDuplicates:after.filter(p=>p.status==='archived'&&/^social-media-management-cost-dubai-[2-6]$/.test(p.slug)).map(p=>p.slug),unrelatedRecordsPreserved:true,backupSHA256:crypto.createHash('sha256').update(original).digest('hex'),articles:after.filter(p=>expected.has(p.slug)).map(p=>({id:p.id,title:p.title,slug:p.slug,url:'https://talkthetaste.com/blog/'+p.slug+'/',status:p.status,date:p.date,scheduledAt:p.scheduledAt,publishedAt:p.publishedAt||null}))};
fs.writeFileSync('reports/editorial-2026-12/publication.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({ok:true,commit,records:after.length,articles:report.articles.map(p=>({slug:p.slug,status:p.status,date:p.date,scheduledAt:p.scheduledAt}))},null,2));
