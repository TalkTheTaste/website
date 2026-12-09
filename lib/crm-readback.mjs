import {crmConfig,signBody} from './crm-outbox.mjs';
import {initConsultationStore} from './consultation-schema.mjs';
const stages=new Set(['NEW_LEAD','CALLED_NO_ANSWER','CONTACTED','REPLIED','APPOINTMENT_BOOKED','PROPOSAL_SENT','NEGOTIATION','WON','LOST','NOT_QUALIFIED']);
const ref=value=>typeof value==='string'&&/^[a-z0-9_-]{1,120}$/i.test(value)?value:null;
export function effectiveWorkflow(contact){
 const manual=contact.workflow||{},remote=contact.crmSnapshot;if(!remote?.stage)return manual;
 return {...manual,stage:remote.stage.toLowerCase(),attendance:remote.appointmentStatus==='ATTENDED'?'attended':remote.appointmentStatus==='NO_SHOW'?'no_show':manual.attendance,qualification:remote.stage==='NOT_QUALIFIED'?'unqualified':manual.qualification,source:'crm',crmStage:remote.stage,crmAppointmentStatus:remote.appointmentStatus};
}
export async function readCRMStatuses(env,options={}){
 const db=env.BOOKING_DB;await initConsultationStore(db);const now=(options.now||Date.now)(),config=crmConfig(env);
 if(!config)return {available:false,reason:'not_configured'};
 const url=new URL(config.url);if(!/\/api\/crm\/bookings\/webhook\/[^/]+$/.test(url.pathname))return {available:false,reason:'unsupported_receiver'};
 url.pathname=url.pathname.replace('/webhook/','/status/');
 const health=async result=>{const safe={...result,checkedAt:new Date(now).toISOString()};await db.prepare("INSERT INTO advertising_report_cache(id,details,updated) VALUES ('crm-readback-health',?,?) ON CONFLICT(id) DO UPDATE SET details=excluded.details,updated=excluded.updated").bind(JSON.stringify(safe),now).run();return safe;};
 const recent=await db.prepare("SELECT details,updated FROM advertising_report_cache WHERE id='crm-readback-health'").first();
 if(!options.force&&recent&&now-recent.updated<60000)return JSON.parse(recent.details);
 const rows=(await db.prepare("SELECT a.id,c.details FROM booking_attempts a JOIN booking_contacts c ON c.id=a.id WHERE a.state IN ('confirmed','cancelled') AND a.created>=? AND EXISTS(SELECT 1 FROM crm_outbox o WHERE o.booking_id=a.id AND o.status='delivered') ORDER BY COALESCE(json_extract(c.details,'$.crmSnapshot.checkedAt'),'') LIMIT 100").bind(now-365*86400000).all()).results;
 const payload=JSON.stringify({type:'booking.status.read',bookingIds:rows.length?rows.map(r=>r.id):[crypto.randomUUID()]}),timestamp=String(Math.floor(now/1000));
 try{
  const response=await (options.crmReadFetch||fetch)(url.href,{method:'POST',headers:{'Content-Type':'application/json','X-TTT-Timestamp':timestamp,'X-TTT-Signature':'sha256='+await signBody(config.secret,timestamp,payload)},body:payload,redirect:'manual',signal:AbortSignal.timeout(10000)});
  const body=await response.json().catch(()=>({}));if(!response.ok||body.available!==true||!Array.isArray(body.records))return health({available:false,reason:response.status===404?'receiver_upgrade_required':'provider_error',httpStatus:response.status});
  let updated=0;
  for(const item of body.records.slice(0,100)){
   const row=rows.find(r=>r.id===item.bookingId);if(!row||!stages.has(item.stage)||!['SCHEDULED','ATTENDED','NO_SHOW','CANCELLED'].includes(item.appointmentStatus))continue;
   const contact=JSON.parse(row.details),snapshot={stage:item.stage,appointmentStatus:item.appointmentStatus,leadReference:ref(item.leadReference),appointmentReference:ref(item.appointmentReference),clientReference:ref(item.clientReference),assignedTeamMember:typeof item.assignedTeamMember==='string'?item.assignedTeamMember.replace(/[\u0000-\u001f]/g,'').slice(0,160):null,checkedAt:new Date(now).toISOString()};
   if(item.marketingWithdrawnAt&&Number.isFinite(Date.parse(item.marketingWithdrawnAt))){const previousSession=contact.attribution?.sessionId;if(previousSession)await db.prepare('DELETE FROM attribution_visits WHERE session_id=?').bind(previousSession).run();snapshot.marketingWithdrawnAt=new Date(item.marketingWithdrawnAt).toISOString();contact.marketingWithdrawnAt ||= snapshot.marketingWithdrawnAt;contact.marketingWithdrawalOrigin='crm';delete contact.attribution;contact.marketing={consented:false,consentVersion:'1'};await db.prepare("UPDATE crm_outbox SET payload=json_set(payload,'$.attribution',json(?)) WHERE booking_id=? AND type='booking.confirmed'").bind(JSON.stringify({consent:{marketing:false}}),row.id).run();}
   contact.crmSnapshot=snapshot;const saved=await db.prepare('UPDATE booking_contacts SET details=? WHERE id=? AND details=?').bind(JSON.stringify(contact),row.id,row.details).run();updated+=saved.meta.changes;
  }
  return health({available:true,state:rows.length?'synced':'connected_no_delivered_bookings',updated,financialAttribution:'unavailable'});
 }catch{return health({available:false,reason:'provider_unavailable'});}
}
