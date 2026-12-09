// Local contract fixture only: no real provider, credential, contact or booking is used.
const fs=require('fs'),database=require('../lib/booking-node-db.cjs');
(async()=>{
 const out=process.argv[2];if(!out)throw Error('Supply an output file.');
 const {handleBooking,signSlot}=await import('../lib/booking-api.mjs'),outbox=await import('../lib/crm-outbox.mjs');
 let skew=0,label='A confirmed';const now=()=>Date.now()+skew,db=database(':memory:'),captured=[];
 const secret='contract-shared-secret-0123456789',env={BOOKING_DB:db,SESSION_SECRET:'test-only-signing-secret-12345678901234567890',CRM_BOOKING_WEBHOOK_URL:'https://crm.example.invalid/api/crm/bookings/webhook/TOKEN',CRM_BOOKING_WEBHOOK_SECRET:secret,CRM_WITHDRAWAL_EVENTS:'on'};
 const slot={start:new Date(now()+10*86400000).toISOString(),end:new Date(now()+10*86400000+1800000).toISOString(),staffId:'fixture-staff'};
 const model={service:{id:'consultation',displayName:'Free Marketing Consultation',defaultDuration:'PT30M'},questions:[]};let writes=0;
 const graph={business:'fixture-business',model:async()=>model,slots:async()=>[slot],call:async()=>({id:'fixture-appointment-'+ ++writes})};
 const record=async(url,init)=>{captured.push({label,headers:{...init.headers},body:String(init.body)});return Response.json({received:true});};
 const options={now,graph,crmFetch:record};
 const call=(path,body)=>handleBooking(new Request('https://talkthetaste.com/api/booking/'+path,{method:'POST',headers:{'Content-Type':'application/json',Cookie:'ttt_meta_consent=granted.v1'},body:JSON.stringify(body)}),env,options);
 async function book(fresh=false){const privateToken=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');const touch={source:'facebook',medium:'paid_social',campaign:'contract_test',landingPage:'/services',at:new Date(now()-3600000).toISOString()};const response=await call('appointments',{requestId:crypto.randomUUID(),slotToken:await signSlot(env,{start:slot.start,service:'consultation',exp:now()+600000}),timeZone:'Asia/Dubai',name:'Contract Tester',email:'contract@example.invalid',phone:'+971501234567',company:'Contract Cafe',marketingWithdrawalToken:privateToken,consent:true,answers:{},meta:{marketingConsent:true,consentVersion:'1'},attribution:{firstTouch:touch,latestTouch:touch,fbclid:fresh?'IwAR0contract_fresh':'IwAR0contract_1',fbc:'fb.1.1700000000000.'+(fresh?'IwAR0contract_fresh':'IwAR0contract_1')}});if(response.status!==201)throw Error('Fixture booking rejected: '+response.status);return {...await response.json(),privateToken};}
 const a=await book();const original=await db.prepare("SELECT * FROM crm_outbox WHERE booking_id=? AND type='booking.confirmed'").bind(a.reference).first();
 skew+=2000;label='A withdrawn';await call('marketing-withdrawal',{reference:a.reference,token:a.privateToken});
 const withdrawal=await db.prepare("SELECT * FROM crm_outbox WHERE booking_id=? AND type='booking.marketing_withdrawn'").bind(a.reference).first();
 label='A withdrawn again (duplicate delivery)';await outbox.sendEvent(withdrawal,outbox.crmConfig(env),{fetch:record,now});
 skew+=2000;label='B confirmed (fresh consent, later)';const b=await book(true);
 label='A confirmed again (older event, retried)';await outbox.sendEvent(original,outbox.crmConfig(env),{fetch:record,now});
 const good=captured.find(r=>r.label==='A withdrawn');if(!good)throw Error('Withdrawal was not captured.');
 captured.push({label:'NEGATIVE bad signature',headers:{...good.headers,'X-TTT-Signature':'sha256='+'0'.repeat(64)},body:good.body},{label:'NEGATIVE tampered body',headers:{...good.headers},body:good.body.replace(a.reference,b.reference)},{label:'NEGATIVE stale timestamp',headers:{...good.headers,'X-TTT-Timestamp':String(Math.floor(now()/1000)-3600)},body:good.body});
 fs.writeFileSync(out,JSON.stringify({secret,bookings:{A:a.reference,B:b.reference},requests:captured}));console.log(JSON.stringify({syntheticRequests:captured.length,realProviderRequests:0}));
})().catch(error=>{console.error(error.name);process.exitCode=1;});
