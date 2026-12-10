const {test}=require('node:test'),assert=require('node:assert/strict');
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
test('consultation initialization, health and reporting run on the Cloudflare D1 runtime',async()=>{
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-08-07',d1Databases:['DB']}));
 try{
  const db=await mf.getD1Database('DB'),env={BOOKING_DB:db};
  const {initConsultationStore}=await import('../lib/consultation-schema.mjs');await initConsultationStore(db);await initConsultationStore(db);
  const {integrationHealth}=await import('../lib/consultation-admin.mjs');const health=await integrationHealth(env);assert.equal(health.crm.configured,false);assert.equal(health.unattributedBookings,0);
  const {advertisingReport}=await import('../lib/advertising-report.mjs');const report=await advertisingReport(env,new URL('https://example.invalid/api/advertising/report'));assert.equal(report.metrics.spend,null);assert.equal(report.marketing.reason,'not_configured');
 }finally{await mf.dispose();}
});
test('CAPI uses a redirect-safe fetch mode supported by the deployed Workers compatibility date',async()=>{
 const {buildSync}=require('esbuild');let calls=0;
 const script=buildSync({stdin:{contents:`import {sendMetaEvent} from './lib/meta-events.mjs';export default {async fetch(){return Response.json(await sendMetaEvent({META_ACCESS_TOKEN:'fixture-server-token-not-a-real-credential'},{event_name:'PageView',event_time:1,event_id:'fixture-runtime',action_source:'website',user_data:{external_id:['fixture']}}));}};`,resolveDir:process.cwd(),sourcefile:'runtime-test.js'},bundle:true,write:false,format:'esm',platform:'neutral'}).outputFiles[0].text;
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script,compatibilityDate:'2026-08-07',outboundService:async()=>{calls++;return Response.json({events_received:1});}}));
 try{const result=await(await mf.dispatchFetch('https://example.invalid')).json();assert.equal(result.ok,true);assert.equal(result.eventsReceived,1);assert.equal(calls,1);}finally{await mf.dispose();}
});
test('spending previews commit atomically on D1 and concurrent imports cannot duplicate a scope',async()=>{
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-08-07',d1Databases:['DB']}));
 try{const db=await mf.getD1Database('DB'),m=await import('../lib/advertising-spend.mjs');const record={platform:'Meta',account:'123',campaignId:'campaign',start:'2026-12-01',amount:'100',currency:'AED'};const a=await m.previewSpend(db,{record}),b=await m.previewSpend(db,{record});const results=await Promise.allSettled([m.commitSpend(db,{previewId:a.previewId}),m.commitSpend(db,{previewId:b.previewId})]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await m.spendRecords(db)).records.length,1);const replay=await m.commitSpend(db,{previewId:a.previewId}).catch(()=>m.commitSpend(db,{previewId:b.previewId}));assert.equal(replay.replayed,true);}finally{await mf.dispose();}
});
