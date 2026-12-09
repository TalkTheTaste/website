const {test}=require('node:test'),assert=require('node:assert/strict');
const database=require('../lib/booking-node-db.cjs');
const env=()=>({META_DATASET_ID:'4512104002403990',META_ACCESS_TOKEN:'fixture-token-not-a-real-credential-123',META_ALLOWED_HOSTS:'talkthetaste.com'});
test('Meta configuration uses one dataset, detects mismatches and never exposes token values',async()=>{
 const {metaConfiguration}=await import('../lib/meta-events.mjs');
 const configuration=metaConfiguration(env());assert.equal(configuration.configuredDatasetMatches,true);assert.equal(configuration.tokenConfigured,true);
 assert(!JSON.stringify(configuration).includes(env().META_ACCESS_TOKEN));assert.equal(metaConfiguration({...env(),META_DATASET_ID:'wrong'}).configuredDatasetMatches,false);
});
test('marketing requires a separate explicit opt-in, matching cookie and no browser privacy signal',async()=>{
 const {bookingMarketing}=await import('../lib/meta-events.mjs');
 const input={email:' Customer@Example.invalid ',phone:'+971501234567'},body={consent:true,meta:{marketingConsent:true,consentVersion:'1'}};
 const request=headers=>new Request('https://talkthetaste.com/api/booking/appointments',{headers});
 assert.equal(await bookingMarketing(request({}),body,input,env()),null);
 for(const header of ['DNT','Sec-GPC'])assert.equal(await bookingMarketing(request({Cookie:'ttt_meta_consent=granted.v1',[header]:'1'}),body,input,env()),null);
 assert.equal(await bookingMarketing(request({Cookie:'ttt_meta_consent=denied.v1'}),body,input,env()),null);
 const marketing=await bookingMarketing(request({Cookie:'ttt_meta_consent=granted.v1','User-Agent':'Fixture browser'}),body,input,env());
 assert.equal(marketing.consented,true);assert.match(marketing.userData.em[0],/^[a-f0-9]{64}$/);assert.match(marketing.userData.ph[0],/^[a-f0-9]{64}$/);
 assert(!JSON.stringify(marketing).includes(input.email));assert(!JSON.stringify(marketing).includes(input.phone));
 assert.equal(await bookingMarketing(new Request('https://preview.example/api/booking/appointments',{headers:{Cookie:'ttt_meta_consent=granted.v1'}}),body,input,env()),null);
});
test('CAPI test code is ephemeral, environment test codes never affect normal events, errors are sanitised',async()=>{
 const {sendMetaEvent}=await import('../lib/meta-events.mjs');const payloads=[];
 const request=async(url,options)=>{assert.equal(url,'https://graph.facebook.com/v26.0/4512104002403990/events');assert.equal(options.headers.Authorization,'Bearer '+env().META_ACCESS_TOKEN);assert.equal(options.redirect,'manual');payloads.push(JSON.parse(options.body));return Response.json({events_received:1,fbtrace_id:'safe-trace'});};
 const event={event_name:'PageView',event_time:Math.floor(Date.now()/1000),event_id:'fixture-event',user_data:{external_id:['a'.repeat(64)]},action_source:'website'};
 assert.equal((await sendMetaEvent({...env(),META_TEST_EVENT_CODE:'TESTNEVERPRODUCTION'},event,{request})).ok,true);assert.equal(payloads[0].test_event_code,undefined);
 assert.equal((await sendMetaEvent(env(),event,{request,testEventCode:'TESTFIXTURE123'})).ok,true);assert.equal(payloads[1].test_event_code,'TESTFIXTURE123');
 const rejected=await sendMetaEvent(env(),event,{request:async()=>Response.json({error:{code:190,error_subcode:463,type:'OAuthException',message:'Do not return this message or '+env().META_ACCESS_TOKEN,fbtrace_id:'error-trace'}},{status:400})});
 assert.equal(rejected.ok,false);assert.equal(rejected.errorCode,190);assert.equal(rejected.traceId,'error-trace');assert(!JSON.stringify(rejected).includes(env().META_ACCESS_TOKEN));
});
test('only confirmed opted-in website bookings send Schedule; repeated status checks deduplicate',async()=>{
 const {initStore,reserveAttempt,finishAttempt}=await import('../lib/booking-store.mjs'),{deliverConfirmedSchedule,scheduleEventId}=await import('../lib/meta-events.mjs');
 const db=database(':memory:'),id=crypto.randomUUID(),now=Date.now(),sent=[];await initStore(db);await reserveAttempt(db,id,'fixture',now);
 const marketing={consented:true,consentVersion:'1',sourceUrl:'https://talkthetaste.com/book-consultation',userData:{em:['a'.repeat(64)]}};
 await db.prepare("INSERT INTO booking_contacts(id,details,notification) VALUES (?,?,'pending')").bind(id,JSON.stringify({source:'website',marketing})).run();
 const options={now:()=>now,metaFetch:async(url,request)=>{sent.push(JSON.parse(request.body));return Response.json({events_received:1});}};
 await deliverConfirmedSchedule(db,id,{...env(),BOOKING_DB:db},options);assert.equal(sent.length,0);
 await finishAttempt(db,id,'rejected',{});await deliverConfirmedSchedule(db,id,env(),options);assert.equal(sent.length,0);
 await finishAttempt(db,id,'confirmed',{metaConfirmedAt:Math.floor(now/1000)});
 await Promise.all([deliverConfirmedSchedule(db,id,env(),options),deliverConfirmedSchedule(db,id,env(),options)]);
 assert.equal(sent.length,1);assert.equal(sent[0].data[0].event_name,'Schedule');assert.equal(sent[0].data[0].event_id,scheduleEventId(id));assert.equal(sent[0].test_event_code,undefined);
 await deliverConfirmedSchedule(db,id,env(),options);assert.equal(sent.length,1);
 assert.equal((await db.prepare('SELECT state,attempts FROM meta_event_delivery WHERE event_id=?').bind(scheduleEventId(id)).first()).state,'sent');
 const old=crypto.randomUUID();await reserveAttempt(db,old,'old-fixture',now-48*3600000);await finishAttempt(db,old,'confirmed',{metaConfirmedAt:Math.floor((now-48*3600000)/1000)});await db.prepare("INSERT INTO booking_contacts(id,details,notification) VALUES (?,?,'pending')").bind(old,JSON.stringify({source:'website',marketing})).run();await deliverConfirmedSchedule(db,old,env(),options);assert.equal(sent.length,1);assert.equal((await db.prepare('SELECT state FROM meta_event_delivery WHERE event_id=?').bind(scheduleEventId(old)).first()).state,'expired');
});
test('booking confirmation survives a Meta API outage and returns the same server/browser event ID',async()=>{
 const {handleBooking,signSlot}=await import('../lib/booking-api.mjs');const now=Date.now(),id=crypto.randomUUID(),db=database(':memory:');
 const slot={start:new Date(now+86400000).toISOString(),end:new Date(now+86400000+1800000).toISOString(),staffId:'staff'};
 const model={service:{id:'service',displayName:'Fixture consultation',defaultDuration:'PT30M'},questions:[]};
 let writes=0,capi=0;
 const graph={business:'fixture',model:async()=>model,slots:async()=>[slot],call:async(path,options)=>{assert.equal(path,'/appointments');assert.equal(options.method,'POST');writes++;return {id:'fixture-appointment'};}};
 const config={...env(),BOOKING_DB:db,SESSION_SECRET:'fixture-signing-secret-that-is-at-least-32-characters'};
 const body={requestId:id,slotToken:await signSlot(config,{start:slot.start,service:'service',exp:now+600000}),timeZone:'Asia/Dubai',name:'Fixture',email:'fixture@example.invalid',phone:'+971501234567',consent:true,answers:{},meta:{marketingConsent:true,consentVersion:'1'}};
 const request=new Request('https://talkthetaste.com/api/booking/appointments',{method:'POST',headers:{'Content-Type':'application/json',Cookie:'ttt_meta_consent=granted.v1'},body:JSON.stringify(body)});
 const response=await handleBooking(request,config,{graph,now:()=>now,metaFetch:async()=>{capi++;throw Error('Simulated network outage');}});
 assert.equal(response.status,201);const result=await response.json();assert.equal(result.state,'confirmed');assert.equal(result.metaEventId,'schedule-'+id);assert.equal(writes,1);assert.equal(capi,1);
 assert.equal((await db.prepare('SELECT state FROM booking_attempts WHERE id=?').bind(id).first()).state,'confirmed');
 assert.equal((await db.prepare('SELECT state FROM meta_event_delivery WHERE event_id=?').bind(result.metaEventId).first()).state,'failed');
 const {retryMetaDeliveries}=await import('../lib/meta-events.mjs');
 const retry=await retryMetaDeliveries(config,{now:()=>now+61000,metaFetch:async(url,request)=>{capi++;assert.equal(JSON.parse(request.body).data[0].event_id,result.metaEventId);return Response.json({events_received:1});}});
 assert.equal(retry.status,200);assert.equal(capi,2);assert.equal(writes,1);assert.equal((await db.prepare('SELECT state FROM meta_event_delivery WHERE event_id=?').bind(result.metaEventId).first()).state,'sent');
});
test('production diagnostics and retry endpoints cannot be called without admin authentication',async()=>{
 const {onRequest}=await import('../functions/api/[[path]].js');
 for(const [path,method]of [['status','GET'],['test','POST'],['retry','POST']]){
  const response=await onRequest({env:{...env(),ADMIN_PASSWORD:'fixture-admin-password',SESSION_SECRET:'s'.repeat(48)},params:{path:['meta',path]},request:new Request('https://talkthetaste.com/api/meta/'+path,{method,...method==='POST'?{headers:{'Content-Type':'application/json'},body:'{}'}:{}})});
  assert.equal(response.status,401);assert(!JSON.stringify(await response.json()).includes(env().META_ACCESS_TOKEN));
 }
});
