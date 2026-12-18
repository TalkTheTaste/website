const {test}=require('node:test'),assert=require('node:assert/strict');
const {Miniflare,convertV4MiniflareOptions}=require('miniflare'),{buildSync}=require('esbuild');
test('activity writes and atomic limits run in workerd/D1 with exhausted KV writes',async()=>{
 const script=buildSync({stdin:{contents:`import {onRequest} from './functions/api/[[path]].js';import {onRequest as secure} from './functions/_middleware.js';import {readSiteCache,writeSiteCache} from './lib/site-activity.mjs';export default {async fetch(request,env){env.ADMIN_PASSWORD='fixture-strong-password';env.SESSION_SECRET='fixture-signing-secret-32-characters-minimum';env.TTT_DATA={get:async()=>[],put:async()=>{throw Error('KV quota exhausted')}};const path=new URL(request.url).pathname.slice(5).split('/');if(path[0]==='cache-test'){await writeSiteCache(env,'portfolio',{projects:[]},120);return Response.json(await readSiteCache(env,'portfolio'));}return secure({request,next:()=>onRequest({request,env,params:{path}})});}};`,resolveDir:process.cwd(),sourcefile:'activity-runtime.js'},bundle:true,write:false,format:'esm',platform:'neutral',mainFields:['module','main']}).outputFiles[0].text;
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script,compatibilityDate:'2026-08-07',d1Databases:['BOOKING_DB']}));
 try{const call=(path,body,headers={})=>mf.dispatchFetch('https://talkthetaste.com/api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.15','User-Agent':'Mozilla/5.0 Safari/605.1.15',...headers},...(body?{body:JSON.stringify(body)}:{})});
 const unauth=await call('analytics');assert.equal(unauth.status,401);assert.equal(unauth.headers.get('strict-transport-security'),'max-age=86400');
 const login=await call('auth/login',{password:'fixture-strong-password'});assert.equal(login.status,200);const Cookie=login.headers.get('Set-Cookie').split(';')[0];
 for(let i=0;i<12;i++)assert.equal((await call('analytics/track',{page:'/about',type:'pageview'})).status,200);
 assert.equal((await(await call('analytics',undefined,{Cookie})).json()).length,12);assert.deepEqual(await(await call('cache-test')).json(),{projects:[]});
 for(let i=0;i<4;i++)assert.equal((await call('auth/login',{password:'wrong'})).status,401);assert.equal((await call('auth/login',{password:'wrong'})).status,429);
 assert.equal((await call('analytics/clear',{}, {Cookie})).status,200);assert.deepEqual(await(await call('analytics',undefined,{Cookie})).json(),[]);
 }finally{await mf.dispose();}
});
