import {family} from './advertising-spend.mjs';
import {effectiveWorkflow} from './crm-readback.mjs';
import {attributionSummary} from './booking-attribution.mjs';
export function presentConsultation(item,tracking=null,crm=null){
 const contact=item.contact||{},attribution=attributionSummary(contact.attribution);
 const workflow=effectiveWorkflow(contact);
 const meta=contact.marketingWithdrawnAt?{state:'withdrawn'}:contact.marketing?.consented!==true?{state:'not_eligible'}:tracking?{state:tracking.state,attempts:tracking.attempts,httpStatus:tracking.http_status,errorCode:tracking.error_code,eventsReceived:tracking.events_received,updatedAt:new Date(tracking.updated).toISOString()}:{state:item.state==='confirmed'?'awaiting_delivery':'awaiting_confirmation'};
 return {...item,attribution,workflow,meta,crm:crm?{state:crm.status||(crm.lead_reference?'delivered':'not_linked'),leadReference:crm.lead_reference||contact.crmSnapshot?.leadReference||null,appointmentReference:crm.appointment_reference||contact.crmSnapshot?.appointmentReference||null,clientReference:contact.crmSnapshot?.clientReference||null,stage:contact.crmSnapshot?.stage||null,appointmentStatus:contact.crmSnapshot?.appointmentStatus||null,lastCheckedAt:contact.crmSnapshot?.checkedAt||null,lastReceivedAt:crm.last_received?new Date(crm.last_received).toISOString():null}: {state:'not_linked',leadReference:null},requestedService:contact.context||(contact.answers||[]).find(a=>/service|solution|interested/i.test(a.question||''))?.answer||contact.service||'Not recorded'};
}
export async function enrichConsultations(db,items){
 if(!items.length)return items;const marks=items.map(()=>'?').join(',');let meta=[],crm=[];
 try{meta=(await db.prepare(`SELECT * FROM meta_event_delivery WHERE event_id IN (${marks})`).bind(...items.map(i=>'schedule-'+i.reference)).all()).results;}catch{}
 try{crm=(await db.prepare(`SELECT a.id AS booking_id,r.lead_reference,r.appointment_reference,r.last_received, (SELECT o.status FROM crm_outbox o WHERE o.booking_id=a.id ORDER BY seq DESC LIMIT 1) AS status FROM booking_attempts a LEFT JOIN booking_crm_receipts r ON r.booking_id=a.id WHERE a.id IN (${marks})`).bind(...items.map(i=>i.reference)).all()).results;}catch{}
 let metadata=[];try{metadata=(await db.prepare('SELECT details FROM advertising_report_cache ORDER BY updated DESC LIMIT 10').all()).results.flatMap(row=>JSON.parse(row.details).rows||[]);}catch{}
 try{metadata.push(...(await db.prepare('SELECT details FROM advertising_spend WHERE deleted IS NULL ORDER BY updated DESC LIMIT 10000').all()).results.map(row=>JSON.parse(row.details)));}catch{}
 return items.map(i=>{const item=presentConsultation(i,meta.find(r=>r.event_id==='schedule-'+i.reference),crm.find(r=>r.booking_id===i.reference));const known=item.attribution.adId?metadata.find(a=>a.adId===item.attribution.adId&&(!a.platform||!item.attribution.platform||family(a.platform)===family(item.attribution.platform))&&(!item.attribution.campaignId||!a.campaignId||a.campaignId===item.attribution.campaignId)&&(!item.attribution.adsetId||!a.adsetId||a.adsetId===item.attribution.adsetId)):null;
 if(known)for(const field of ['adName','adsetName','campaignName','campaignId','adsetId'])if(!item.attribution[field]&&known[field])item.attribution[field]=known[field];return item;});
}
