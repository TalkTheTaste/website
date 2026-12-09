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
