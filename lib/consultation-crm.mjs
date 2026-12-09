import {readCRMStatuses} from './crm-readback.mjs';
import {initConsultationStore} from './consultation-schema.mjs';
import {enqueueEvent,processOutbox,pruneOutbox,crmConfig} from './crm-outbox.mjs';
import {scheduleEventId,digest,retryMetaDeliveries} from './meta-events.mjs';
// Booking facts come only from the existing verified attempt/calendar tables. No second booking or CRM lead store.
export async function queueBookingCRM(db,reference,now=Date.now()){
 await initConsultationStore(db);
 const row=await db.prepare('SELECT a.state,a.result,a.created,c.details,l.details AS link FROM booking_attempts a JOIN booking_contacts c ON c.id=a.id LEFT JOIN booking_links l ON l.id=a.id WHERE a.id=?').bind(reference).first();
 if(!row||!['confirmed','cancelled'].includes(row.state))return;
 const c=JSON.parse(row.details),result=JSON.parse(row.result||'{}'),link=JSON.parse(row.link||'{}');
 if(!c.email&&!c.phone)return; // Private link-only admin meetings are not fabricated CRM leads.
 const start=result.start||c.requested?.start,end=result.end||c.requested?.end;if(!start||!end)return;
 const occurred=result.confirmedAt?Date.parse(result.confirmedAt):(result.metaConfirmedAt?result.metaConfirmedAt*1000:row.created);
 const confirmed=await db.prepare("SELECT id FROM crm_outbox WHERE booking_id=? AND dedupe_key='confirmed'").bind(reference).first();
 if(!confirmed&&row.state==='cancelled')return; // Do not manufacture a historical confirmation for an unverified attempt.
 if(!confirmed)await enqueueEvent(db,{bookingId:reference,type:'booking.confirmed',dedupeKey:'confirmed',eventId:scheduleEventId(reference),now:occurred,fields:{appointment:{start:c.requested?.start||start,end:c.requested?.end||end,timeZone:result.timeZone||'Asia/Dubai',service:String(c.context||c.service||'Free Marketing Consultation').slice(0,160)},contact:Object.fromEntries(['name','email','phone','company'].filter(k=>c[k]).map(k=>[k,c[k]])),attribution:c.marketingWithdrawnAt?{consent:{marketing:false}}:c.attribution||{consent:{marketing:false}}}});
 if(link.appointmentId){
  const history=(await db.prepare("SELECT id,kind,start,end,created FROM booking_history WHERE appointment_id=? AND kind IN ('rescheduled','cancelled') ORDER BY created,id").bind(link.appointmentId).all()).results;
  for(const h of history)await enqueueEvent(db,{bookingId:reference,type:'booking.'+h.kind,dedupeKey:h.kind==='cancelled'?'cancelled':h.kind+':'+h.id,eventId:h.kind==='cancelled'?'cancelled-'+reference:h.kind+'-'+await digest(reference+':'+h.id),now:h.created,fields:h.kind==='rescheduled'?{appointment:{start:h.start,end:h.end,timeZone:result.timeZone||'Asia/Dubai'}}:{}});
 }
 if(row.state==='cancelled')await enqueueEvent(db,{bookingId:reference,type:'booking.cancelled',dedupeKey:'cancelled',eventId:'cancelled-'+reference,now:Date.parse(result.cancelledAt)||now,fields:{}});
 if(c.marketingWithdrawnAt&&c.marketingWithdrawalOrigin!=='crm')await enqueueEvent(db,{bookingId:reference,type:'booking.marketing_withdrawn',dedupeKey:'withdrawn',eventId:'withdrawn-'+reference,now:Date.parse(c.marketingWithdrawnAt),exactAt:Date.parse(c.marketingWithdrawnAt),fields:{},maxAttempts:1000000});
}
export async function syncBookingCRM(db,reference,env,options={}){
 try{await queueBookingCRM(db,reference,(options.now||Date.now)());if(crmConfig(env))await processOutbox(db,env,{...options,fetch:options.crmFetch,limit:3,budgetMs:12000});}catch{console.error('consultation_crm_sync_unavailable');}
}
export async function processConsultationIntegrations(env,options={}){
 const db=env.BOOKING_DB;await initConsultationStore(db);const now=(options.now||Date.now)();
 // Bound repair to recent missing confirmations or newly changed calendars. The outbox's dedupe keys own delivery identity.
 const rows=(await db.prepare("SELECT a.id FROM booking_attempts a WHERE a.state IN ('confirmed','cancelled') AND (a.created>=? OR EXISTS (SELECT 1 FROM booking_links l JOIN booking_history h ON h.appointment_id=json_extract(l.details,'$.appointmentId') WHERE l.id=a.id AND h.created>=?)) ORDER BY a.created DESC LIMIT 100").bind(now-90*86400000,now-86400000).all()).results;
 for(const row of rows)try{await queueBookingCRM(db,row.id,now);}catch{console.error('consultation_crm_repair_unavailable');}
 const crm=await processOutbox(db,env,{...options,fetch:options.crmFetch,limit:10,budgetMs:15000});
 const meta=await retryMetaDeliveries(env,options).then(r=>r.json()).catch(()=>({ok:false}));
 const readback=await readCRMStatuses(env,options);
 await pruneOutbox(db,now);await db.prepare('DELETE FROM attribution_visits WHERE first_seen<?').bind(now-90*86400000).run();
 return {crm,meta,readback};
}
