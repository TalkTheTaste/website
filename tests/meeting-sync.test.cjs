const {test}=require('node:test'),assert=require('node:assert/strict');
const database=require('../lib/booking-node-db.cjs');
test('private sync endpoint rejects missing or incorrect shared secrets before touching the calendar',async()=>{
 const {onRequestPost}=await import('../functions/api/internal/booking-sync.js');
 const request=new Request('https://example.com/api/internal/booking-sync',{method:'POST'});
 assert.equal((await onRequestPost({request,env:{}})).status,503);
 assert.equal((await onRequestPost({request,env:{BOOKING_SYNC_SECRET:'x'.repeat(48)}})).status,401);
});
test('a valid sync secret reaches the scheduler without exposing credentials or calling Microsoft unnecessarily',async()=>{
 const {onRequestPost}=await import('../functions/api/internal/booking-sync.js'),{initMeetingStore}=await import('../lib/meeting-store.mjs');
 const db=database(':memory:');await initMeetingStore(db);await db.prepare('INSERT INTO booking_sync_state (id,last_success) VALUES (?,?)').bind('BookaMeetingwithUs@talkthetaste.com',Date.now()).run();
 const secret='test-only-sync-secret-that-is-at-least-32-characters',response=await onRequestPost({request:new Request('https://example.com/api/internal/booking-sync',{method:'POST',headers:{Authorization:'Bearer '+secret}}),env:{BOOKING_DB:db,BOOKING_SYNC_SECRET:secret}});
 assert.equal(response.status,200);const body=await response.text();assert.equal(JSON.parse(body).skipped,true);assert(!body.includes(secret));assert.equal(response.headers.get('Cache-Control'),'no-store');
});
test('scheduled worker calls only the authenticated Pages sync endpoint and has no public API',async()=>{
 const worker=(await import('../workers/booking-sync/index.mjs')).default,original=global.fetch;const calls=[],tasks=[];
 try{global.fetch=async(url,init)=>{calls.push({url,...init});return Response.json({ok:true});};await worker.scheduled({}, {BOOKING_SYNC_SECRET:'test-only-sync-secret'}, {waitUntil:promise=>tasks.push(promise)});await Promise.all(tasks);assert.equal(calls.length,1);assert.equal(calls[0].url,'https://talkthetaste.com/api/internal/booking-sync');assert.equal(calls[0].method,'POST');assert.equal(calls[0].headers.Authorization,'Bearer test-only-sync-secret');assert.equal(calls[0].redirect,'manual');assert.equal((await worker.fetch()).status,404);}finally{global.fetch=original;}
});
