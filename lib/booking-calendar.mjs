import {BookingGraph} from './booking-api.mjs';
import {graphTime} from './booking-time.mjs';
import {findAttempt,finishAttempt,rememberAppointment,lock,unlock} from './booking-store.mjs';
import {initMeetingStore,digest,stableReference,operationMatches} from './meeting-store.mjs';
import {sendWhatsApp} from './callmebot.mjs';
import {recordWhatsAppResult} from './whatsapp-diagnostics.mjs';
import {safeTeamsURL} from './meeting-links.mjs';

const parse=value=>JSON.parse(value||'{}');
const email=value=>String(value||'').trim().toLowerCase();
const iso=value=>new Date(graphTime(value)).toISOString();
export function calendarSnapshot(a){
 const customers=Array.isArray(a.customers)&&a.customers.length?a.customers:[{name:a.customerName||'',emailAddress:a.customerEmailAddress||'',phone:a.customerPhone||'',notes:a.customerNotes||''}];
 return {id:a.id,selfServiceAppointmentId:a.selfServiceAppointmentId||null,serviceId:a.serviceId,serviceName:a.serviceName||'Consultation',start:iso(a.startDateTime||a.start),end:iso(a.endDateTime||a.end),
  joinWebUrl:a.joinWebUrl||a.anonymousJoinWebUrl||null,staffMemberIds:a.staffMemberIds||[],customers,customerNotes:a.customerNotes||'',customerTimeZone:a.customerTimeZone||'Asia/Dubai',createdDateTime:a.createdDateTime||null,lastUpdatedDateTime:a.lastUpdatedDateTime||null};
}
export async function meetingHistory(db,appointmentId){
 await initMeetingStore(db);
 const rows=await db.prepare('SELECT kind,previous_start,previous_end,start,end,origin,details,created,notification FROM booking_history WHERE appointment_id=? ORDER BY created DESC,id DESC LIMIT 100').bind(appointmentId).all();
 return rows.results.map(r=>({kind:r.kind,previousStart:r.previous_start,previousEnd:r.previous_end,start:r.start,end:r.end,origin:r.origin,details:parse(r.details),detectedAt:new Date(r.created).toISOString(),notification:r.notification}));
}
async function event(db,snapshot,previous,kind,{now,origin,notify,details={}}){
 const id=await digest(JSON.stringify([snapshot.id,kind,previous?.start||null,previous?.end||null,snapshot.start,snapshot.end,details,previous?.lastUpdatedDateTime||null,snapshot.lastUpdatedDateTime||null]));
 await db.prepare('INSERT OR IGNORE INTO booking_history (id,appointment_id,kind,previous_start,previous_end,start,end,origin,details,created,notification) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id,snapshot.id,kind,previous?.start||null,previous?.end||null,snapshot.start,snapshot.end,origin,JSON.stringify(details),now,notify?'pending':'suppressed').run();
 return id;
}
function contactFrom(customer,snapshot,stored,origin,now){
 const answers=[...(stored.answers||[])];
 for(const q of customer.customQuestionAnswers||[]){const value={id:q.questionId,question:q.question||q.questionId||'Question',answer:q.answer||(q.selectedOptions||[]).join(', ')};const index=answers.findIndex(a=>a.question===value.question||a.id&&a.id===value.id);if(index<0)answers.push(value);else answers[index]=value;}
 const original=stored.originalSubmission||((stored.source||'website')==='website'&&stored.name?{name:stored.name,email:stored.email,phone:stored.phone,company:stored.company,notes:stored.notes,answers:stored.answers||[],consentAt:stored.consentAt||null}:null);
 return {...stored,name:customer.name||stored.name||'',email:customer.emailAddress||stored.email||'',phone:customer.phone||stored.phone||'',
  company:String(customer.notes||'').match(/(?:^|\n)Business: ([^\n]+)/)?.[1]||stored.company||'',notes:String(customer.notes||'').split('\n').filter(line=>!/^Website booking reference: |^Business: |^Contact consent: |^Admin authorization: |^Interest: /.test(line)).join('\n')||stored.notes||'',answers,
  assignedStaff:(snapshot.staffMemberIds||[]).map(id=>(stored.assignedStaff||[]).find(s=>s.id===id)||{id}),service:snapshot.serviceName,source:stored.source||(stored.name?'website':origin==='admin'?'admin':'microsoft'),importedAt:stored.importedAt||new Date(now).toISOString(),
  requested:stored.requested||{start:snapshot.start,end:snapshot.end,timeZone:snapshot.customerTimeZone},...(original?{originalSubmission:original}:{})};
}
export async function observeAppointment(db,a,{now=Date.now(),origin='microsoft',baseline=false,notify=false,reason=''}={}){
 await initMeetingStore(db);const s=calendarSnapshot(a);if(!s.id)throw Error('Missing appointment id');
 const pending=await db.prepare("SELECT * FROM booking_admin_operations WHERE json_extract(result,'$.appointmentId')=? AND state IN ('sending','uncertain')").bind(s.id).all();
 let adminReason=reason;
 for(const operation of pending.results){const expected=parse(operation.result);if(!operationMatches(operation.kind,expected,a))continue;origin='admin';adminReason=expected.reason||'';await db.prepare("UPDATE booking_admin_operations SET state='confirmed' WHERE id=?").bind(operation.id).run();if(operation.kind==='edit'){await db.prepare("UPDATE booking_contacts SET details=json_set(details,'$.company',?,'$.notes',?) WHERE id=?").bind(expected.company,expected.notes,operation.reference).run();}}
 let old=await db.prepare('SELECT * FROM booking_calendar WHERE appointment_id=?').bind(s.id).first();
 if(!old&&s.selfServiceAppointmentId){
  const previous=await db.prepare("SELECT * FROM booking_calendar WHERE json_extract(snapshot,'$.selfServiceAppointmentId')=? AND state IN ('active','missing') LIMIT 2").bind(s.selfServiceAppointmentId).all();
  if(previous.results.length===1){old=previous.results[0];if(old.appointment_id!==s.id){
   const linked=await db.prepare("SELECT id FROM booking_links WHERE json_extract(details,'$.appointmentId')=?").bind(old.appointment_id).all();
   for(const r of linked.results)await rememberAppointment(db,r.id,{appointmentId:s.id,serviceId:s.serviceId});
   await db.prepare("UPDATE booking_calendar SET state='superseded' WHERE appointment_id=?").bind(old.appointment_id).run();
   await db.prepare('UPDATE booking_history SET appointment_id=? WHERE appointment_id=?').bind(s.id,old.appointment_id).run();
   const target=safeTeamsURL(s.joinWebUrl);if(target)await db.prepare('UPDATE booking_meeting_urls SET appointment_id=? WHERE appointment_id=? AND target=?').bind(s.id,old.appointment_id,target).run();
  }}
 }
 const links=await db.prepare("SELECT l.id,l.details,c.details AS contact,a.result,a.state FROM booking_links l LEFT JOIN booking_contacts c ON c.id=l.id JOIN booking_attempts a ON a.id=l.id WHERE json_extract(l.details,'$.appointmentId')=?").bind(s.id).all();
 let previous=old?parse(old.snapshot):null;let hadExisting=false;
 const references=[];
 for(const [index,customer] of s.customers.entries()){
  const marked=String(customer.notes||'').match(/Website booking reference: ([0-9a-f-]{36})/i)?.[1];
  let linked=links.results.find(r=>{if(references.includes(r.id))return false;const l=parse(r.details),c=parse(r.contact);return Boolean(customer.customerId&&l.customerId===customer.customerId)||Boolean(email(customer.emailAddress)&&email(customer.emailAddress)===email(c.email));});
  if(!linked&&marked){const known=await findAttempt(db,marked);if(known){const c=await db.prepare('SELECT details FROM booking_contacts WHERE id=?').bind(marked).first();linked={id:marked,result:known.result,state:known.state,contact:c?.details};}}
  const id=linked?.id||await stableReference('microsoft:'+s.id+':'+(customer.customerId||(email(customer.emailAddress)+':'+index)));
  const stored=linked?parse(linked.contact):parse((await db.prepare('SELECT details FROM booking_contacts WHERE id=?').bind(id).first())?.details);
  if(linked){hadExisting=true;if(!previous){const p=parse(linked.result);if(p.start&&p.end)previous={...s,start:p.start,end:p.end};}}
  const created=Number.isFinite(Date.parse(s.createdDateTime))?Date.parse(s.createdDateTime):now;
  await db.prepare("INSERT OR IGNORE INTO booking_attempts (id,fingerprint,state,result,created) VALUES (?,?,'confirmed',?,?)").bind(id,'import:'+s.id,JSON.stringify({reference:id,start:s.start,end:s.end,timeZone:s.customerTimeZone}),created).run();
  const contact=contactFrom(customer,s,stored,origin,now);
  const providerFields=Object.fromEntries(['name','email','phone','company','notes','answers','service','source','importedAt','requested','originalSubmission','assignedStaff'].filter(key=>key in contact).map(key=>[key,contact[key]]));
  await db.prepare("INSERT INTO booking_contacts (id,details,notification) VALUES (?,?,'legacy') ON CONFLICT(id) DO UPDATE SET details=json_patch(booking_contacts.details,json(?))").bind(id,JSON.stringify(contact),JSON.stringify(providerFields)).run();
  await rememberAppointment(db,id,{appointmentId:s.id,serviceId:s.serviceId,customerId:customer.customerId||null,imported:contact.source==='microsoft'});
  const cancelled=await db.prepare("SELECT state FROM booking_cancellations WHERE appointment_id=? AND state='cancelled'").bind(s.id).first();
  if(!cancelled)await finishAttempt(db,id,'confirmed',{...parse(linked?.result),reference:id,start:s.start,end:s.end,timeZone:s.customerTimeZone});
  references.push(id);
 }
 const removed=links.results.filter(r=>r.state==='confirmed'&&!references.includes(r.id));
 for(const r of removed)await finishAttempt(db,r.id,'cancelled',{...parse(r.result),cancelledAt:new Date(now).toISOString(),attendeeRemoved:true});
 if(removed.length)await event(db,s,previous,'participant_removed',{now,origin,notify:notify&&!baseline,details:{removed:removed.map(r=>parse(r.contact).name||'Customer')}});
 const fingerprint=await digest(JSON.stringify(s));
 const cancelled=await db.prepare("SELECT state FROM booking_cancellations WHERE appointment_id=? AND state='cancelled'").bind(s.id).first();
 const changed=previous&&(previous.start!==s.start||previous.end!==s.end);
 if(changed)await event(db,s,previous,'rescheduled',{now,origin,notify:notify&&!baseline,details:adminReason?{reason:adminReason}:{}});
 else if(!old&&!hadExisting)await event(db,s,null,'created',{now,origin,notify:notify&&!baseline,details:{}});
 else if(old&&old.fingerprint!==fingerprint&&!cancelled){
  const before=new Set((previous?.customers||[]).map(c=>c.customerId||email(c.emailAddress)));
  const added=s.customers.filter(c=>!before.has(c.customerId||email(c.emailAddress)));
  const externalAdded=added.filter(c=>!String(c.notes||'').includes('Website booking reference: '));
  await event(db,s,previous,externalAdded.length?'participant_added':'updated',{now,origin,notify:notify&&!baseline&&externalAdded.length>0,details:externalAdded.length?{added:externalAdded.map(c=>c.name||c.emailAddress||'Customer')}:{}});
 }
 await db.prepare('INSERT INTO booking_calendar (appointment_id,snapshot,fingerprint,state,last_seen,missing_since) VALUES (?,?,?,?,?,NULL) ON CONFLICT(appointment_id) DO UPDATE SET snapshot=excluded.snapshot,fingerprint=excluded.fingerprint,state=excluded.state,last_seen=excluded.last_seen,missing_since=NULL').bind(s.id,JSON.stringify(s),fingerprint,cancelled?'cancelled':'active',now).run();
 return {snapshot:s,references,rescheduled:Boolean(changed)};
}
export async function recordCalendarCancellation(db,appointmentId,{now=Date.now(),origin='microsoft',reason='',notify=true}={}){
 await initMeetingStore(db);const row=await db.prepare('SELECT snapshot,state FROM booking_calendar WHERE appointment_id=?').bind(appointmentId).first();if(!row||row.state==='cancelled')return;
 const s=parse(row.snapshot);
 await event(db,s,s,'cancelled',{now,origin,notify,details:reason?{reason}:{}});
 await db.prepare("UPDATE booking_calendar SET state='cancelled',last_seen=? WHERE appointment_id=?").bind(now,appointmentId).run();
 const linked=await db.prepare("SELECT id FROM booking_links WHERE json_extract(details,'$.appointmentId')=?").bind(appointmentId).all();
 for(const r of linked.results){const attempt=await findAttempt(db,r.id);if(attempt)await finishAttempt(db,r.id,'cancelled',{...parse(attempt.result),cancelledAt:new Date(now).toISOString()});}
}
export async function sendCalendarAlerts(env,{fetch:send,now=Date.now}={}){
 const db=env.BOOKING_DB;if(!env.CALLMEBOT_PHONE||!env.CALLMEBOT_APIKEY)return;
 const rows=await db.prepare("SELECT * FROM booking_history WHERE notification='pending' ORDER BY created LIMIT 10").all();
 for(const row of rows.results){
  const claim=await db.prepare("UPDATE booking_history SET notification='sending' WHERE id=? AND notification='pending'").bind(row.id).run();if(claim.meta.changes!==1)continue;
  const current=await db.prepare('SELECT snapshot FROM booking_calendar WHERE appointment_id=?').bind(row.appointment_id).first();const s=parse(current?.snapshot);
  const date=value=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dubai',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  const title={created:'New Microsoft Bookings meeting',participant_added:'New Microsoft Bookings attendee',participant_removed:'Microsoft Bookings attendee removed',rescheduled:'TalkTheTaste meeting rescheduled',cancelled:'TalkTheTaste meeting cancelled'}[row.kind]||'TalkTheTaste meeting updated';
  const text=[title,s.serviceName,parse(row.details).removed&&'Removed: '+parse(row.details).removed.join(', '),(s.customers||[]).map(c=>[c.name,c.emailAddress,c.phone].filter(Boolean).join(' · ')).join('\n'),row.kind==='rescheduled'&&`Previous: ${date(row.previous_start)}`,`When: ${date(row.start)} (Dubai, UAE · UTC+4)`,parse(row.details).reason&&`Reason: ${parse(row.details).reason}`].filter(Boolean).join('\n');
  const result=await sendWhatsApp(env,text,send?{fetch:send}:{});await recordWhatsAppResult(db,'event:'+row.id,result,now());
  await db.prepare('UPDATE booking_history SET notification=? WHERE id=?').bind(result.ok?'queued':'unconfirmed',row.id).run();
 }
}
export async function syncCalendar(env,{graph=new BookingGraph(env),now=Date.now,force=false,notify=true,fetch:send}={}){
 const db=env.BOOKING_DB;if(!db)return {ok:false,error:'storage_unavailable'};await initMeetingStore(db);
 const state=await db.prepare('SELECT * FROM booking_sync_state WHERE id=?').bind(graph.business).first();
 if(!force&&state?.last_success&&now()-state.last_success<45000)return {ok:true,lastSuccess:new Date(state.last_success).toISOString(),skipped:true};
 const owner='sync:'+crypto.randomUUID();if(!await lock(db,graph.business,owner,now()))return {ok:true,skipped:true,busy:true};
 try{
  await db.prepare('INSERT INTO booking_sync_state (id,last_started,last_error) VALUES (?,?,NULL) ON CONFLICT(id) DO UPDATE SET last_started=excluded.last_started,last_error=NULL').bind(graph.business,now()).run();
  const entries=await graph.collection('/appointments');const seen=new Set();const baseline=!state?.last_success;
  for(const candidate of entries){
   const lease=await db.prepare('UPDATE booking_locks SET expires=? WHERE id=? AND owner=?').bind(now()+120000,graph.business,owner).run();if(lease.meta.changes!==1)throw Error('Sync lease expired');
   if(!force&&candidate.lastUpdatedDateTime){
    const cached=await db.prepare("SELECT snapshot,state FROM booking_calendar WHERE appointment_id=?").bind(candidate.id).first();
    const old=cached?parse(cached.snapshot):null;
    if(cached?.state==='active'&&old.lastUpdatedDateTime===candidate.lastUpdatedDateTime&&old.start===iso(candidate.startDateTime||candidate.start)&&old.end===iso(candidate.endDateTime||candidate.end)&&(!candidate.joinWebUrl||candidate.joinWebUrl===old.joinWebUrl)){
     await db.prepare('UPDATE booking_calendar SET last_seen=? WHERE appointment_id=?').bind(now(),candidate.id).run();seen.add(candidate.id);continue;
    }
   }
   let a;try{a=await graph.call('/appointments/'+encodeURIComponent(candidate.id));}catch(e){if(e.graphStatus===404)continue;throw e;}
   await observeAppointment(db,a,{now:now(),origin:'microsoft',baseline,notify});seen.add(a.id);
  }
  const tracked=await db.prepare("SELECT appointment_id,missing_since FROM booking_calendar WHERE state IN ('active','missing')").all();
  for(const row of tracked.results){
   if(seen.has(row.appointment_id))continue;
   try{const a=await graph.call('/appointments/'+encodeURIComponent(row.appointment_id));await observeAppointment(db,a,{now:now(),origin:'microsoft',baseline,notify});}
   catch(e){if(e.graphStatus!==404)throw e;
    if(row.missing_since&&now()-row.missing_since>=60000)await recordCalendarCancellation(db,row.appointment_id,{now:now(),notify:notify&&!baseline});
    else await db.prepare("UPDATE booking_calendar SET state='missing',missing_since=COALESCE(missing_since,?) WHERE appointment_id=?").bind(now(),row.appointment_id).run();
   }
  }
  await db.prepare('UPDATE booking_sync_state SET last_success=?,last_error=NULL WHERE id=?').bind(now(),graph.business).run();
  if(notify)await sendCalendarAlerts(env,{fetch:send,now});
  return {ok:true,lastSuccess:new Date(now()).toISOString(),appointments:seen.size,initialImport:baseline};
 }catch(e){const code=e.graphStatus?'microsoft_'+e.graphStatus:e.code||'sync_unavailable';await db.prepare('UPDATE booking_sync_state SET last_error=? WHERE id=?').bind(code,graph.business).run();return {ok:false,error:code,lastSuccess:state?.last_success?new Date(state.last_success).toISOString():null};}
 finally{await unlock(db,graph.business,owner);}
}
export async function syncStatus(db){await initMeetingStore(db);const row=await db.prepare('SELECT last_started,last_success,last_error FROM booking_sync_state ORDER BY last_started DESC LIMIT 1').first();return row?{lastSuccess:row.last_success?new Date(row.last_success).toISOString():null,error:row.last_error||null}: {lastSuccess:null,error:null};}
