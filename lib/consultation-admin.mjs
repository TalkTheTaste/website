import {parseCSV,spendRecords,previewSpend,commitSpend,deleteSpend} from './advertising-spend.mjs';
import {initConsultationStore} from './consultation-schema.mjs';
import {advertisingReport,marketingConfiguration} from './advertising-report.mjs';
import {enrichConsultations} from './consultation-presentation.mjs';
import {outboxSummary,requeueFailed,crmConfig} from './crm-outbox.mjs';
import {processConsultationIntegrations} from './consultation-crm.mjs';
import {metaConfiguration,digest} from './meta-events.mjs';
import {consultationSelection} from './booking-admin.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function integrationHealth(env){
 const db=env.BOOKING_DB;await initConsultationStore(db);let meta=[];
 try{meta=(await db.prepare('SELECT state,count(*) AS count,max(updated) AS updated FROM meta_event_delivery GROUP BY state').all()).results;}catch{}
 const sync=await db.prepare('SELECT last_success,last_error FROM booking_sync_state ORDER BY last_started DESC LIMIT 1').first();
 const missing=await db.prepare("SELECT count(*) AS n FROM booking_attempts a LEFT JOIN booking_contacts c ON c.id=a.id WHERE a.state IN ('confirmed','cancelled') AND json_extract(c.details,'$.attribution.firstTouch.source') IS NULL AND json_extract(c.details,'$.attribution.latestTouch.source') IS NULL").first();
 const status=await outboxSummary(db,env);
 const readbackRow=await db.prepare("SELECT details FROM advertising_report_cache WHERE id='crm-readback-health'").first();
 const readback=readbackRow?JSON.parse(readbackRow.details):{available:false,reason:'not_synced'};
 const metaReceipt=await db.prepare("SELECT details FROM advertising_report_cache WHERE id='meta-last-test-receipt'").first();
 const lastTest=metaReceipt?JSON.parse(metaReceipt.details):null;
 const lastCRM=await db.prepare("SELECT MAX(delivered_at) AS at FROM crm_outbox WHERE status='delivered'").first();
 let metaAttention=[];try{metaAttention=(await db.prepare("SELECT event_id,state,attempts,updated,http_status,error_code FROM meta_event_delivery WHERE state IN ('pending','failed','sending','expired') ORDER BY updated DESC LIMIT 20").all()).results;}catch{}
 return {pixel:{datasetId:metaConfiguration(env).datasetId,state:'configured_consent_required',note:'Browser delivery requires consent. SDK configuration alone does not prove a receipt.'},capi:{...metaConfiguration(env),states:meta,attention:metaAttention,lastTestReceipt:lastTest,lastSuccessfulEvent:meta.find(r=>r.state==='sent')?.updated?new Date(meta.find(r=>r.state==='sent').updated).toISOString():null},marketing:marketingConfiguration(env),bookings:{lastSync:sync?.last_success?new Date(sync.last_success).toISOString():null,state:sync?.last_error?'error':sync?.last_success?'synced':'not_synced'},crm:{...status,lastDelivery:lastCRM.at?new Date(lastCRM.at).toISOString():null,readback,pipelineReadback:readback.available?'connected':'unavailable',note:'CRM stage and attendance readback is minimal and signed. Invoice/contract attribution remains unavailable without an explicit financial link.'},unattributedBookings:missing.n};
}
export async function saveWorkflow(db,reference,body,now=Date.now()){
 if(!/^[a-f0-9-]{36}$/i.test(reference))throw Object.assign(Error('Invalid booking reference.'),{status:400});
 const row=await db.prepare('SELECT details FROM booking_contacts WHERE id=?').bind(reference).first();if(!row)throw Object.assign(Error('Booking not found.'),{status:404});
 const current=JSON.parse(row.details),previousWorkflow=JSON.stringify(current.workflow||{});
 if(typeof body.version!=='string'||body.version!==await digest(previousWorkflow))throw Object.assign(Error('This booking changed. Refresh before saving.'),{status:409});
 const states={stage:['appointment_booked','meeting_attended','qualified','proposal_sent','negotiation','won','lost'],attendance:['not_recorded','attended','no_show'],qualification:['not_recorded','qualified','unqualified']};
 const workflow={...current.workflow};
 for(const [key,values] of Object.entries(states)){if(!values.includes(body[key]))throw Object.assign(Error('Choose a valid '+key+'.'),{status:422});workflow[key]=body[key];}
 for(const key of ['contractValueCents','revenueCents']){const value=body[key];if(value===null||value==='')workflow[key]=null;else if(!Number.isSafeInteger(value)||value<0||value>100000000000)throw Object.assign(Error('Enter a valid AED amount.'),{status:422});else workflow[key]=value;}
 if(typeof body.internalNotes!=='string'||body.internalNotes.length>10000)throw Object.assign(Error('Internal notes must be under 10,000 characters.'),{status:422});
 if(workflow.stage==='qualified'&&workflow.qualification==='not_recorded')workflow.qualification='qualified';
 if(workflow.stage==='meeting_attended'&&workflow.attendance==='not_recorded')workflow.attendance='attended';
 workflow.internalNotes=body.internalNotes.trim();workflow.updatedAt=new Date(now).toISOString();workflow.source='website_admin';
 workflow.history=[...(workflow.history||[]).slice(-49),{at:workflow.updatedAt,stage:workflow.stage,attendance:workflow.attendance,qualification:workflow.qualification}];
 const saved=await db.prepare("UPDATE booking_contacts SET details=json_set(details,'$.workflow',json(?)) WHERE id=? AND COALESCE(json_extract(details,'$.workflow'),'{}')=?").bind(JSON.stringify(workflow),reference,previousWorkflow).run();
 if(saved.meta.changes!==1)throw Object.assign(Error('Another change was saved. Refresh before saving.'),{status:409});
 return {ok:true,workflow,version:await digest(JSON.stringify(workflow))};
}
const csvCell=value=>{const text=String(value??'');return '"'+(/^[\s]*[=+@\-\t\r]/.test(text)?"'"+text:text).replace(/"/g,'""')+'"';};
export async function consultationAdmin(request,env,options={}){
 try{
  const db=env.BOOKING_DB;await initConsultationStore(db);const url=new URL(request.url),path=url.pathname.replace(/^\/api\/advertising\/?/,'');
  if(request.method==='GET'&&path==='report')return json(await advertisingReport(env,url,options));
  if(request.method==='GET'&&path==='spend')return json(await spendRecords(db));
  if(request.method==='GET'&&path==='health')return json(await integrationHealth(env));
  if(request.method==='POST'){
   if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return json({error:'Origin not allowed.'},403);
   if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Use JSON.'},415);
   const text=await request.text();if(text.length>(['spend/preview','spend/columns'].includes(path)?2100000:16000))return json({error:'Request too large.'},413);let body;try{body=JSON.parse(text);}catch{return json({error:'Invalid JSON.'},400);}
   if(path==='retry'){if(body.confirm!==true)return json({error:'Confirm the retry.'},422);await requeueFailed(db,{id:typeof body.id==='string'?body.id:undefined});return json(await processConsultationIntegrations(env,{...options,manual:true}));}
   if(path==='spend/columns'){const csv=parseCSV(body.csv,body.delimiter||',');return json({headers:csv.headers,rowCount:csv.rows.length,sample:csv.rows.slice(0,3)});}
   if(path==='spend/preview')return json(await previewSpend(db,body,(options.now||Date.now)()));
   if(path==='spend/commit')return json(await commitSpend(db,body,(options.now||Date.now)()));
   if(path==='spend/delete')return json(await deleteSpend(db,body,(options.now||Date.now)()));
   if(path==='workflow')return json(await saveWorkflow(db,body.reference,body,(options.now||Date.now)()));
  }
  if(request.method==='GET'&&path==='export'){
   const {where,args,order}=consultationSelection(url,(options.now||Date.now)());
   const rows=(await db.prepare(`SELECT a.id,a.state,a.result,a.created,c.details FROM booking_attempts a LEFT JOIN booking_contacts c ON c.id=a.id WHERE ${where} ORDER BY ${order} LIMIT 1001`).bind(...args).all()).results;
   if(rows.length>1000)return json({error:'Narrow the export to 1,000 bookings or fewer using the date/search filters.'},422);
   const plain=rows.map(r=>({reference:r.id,state:r.state,createdAt:new Date(r.created).toISOString(),...JSON.parse(r.result||'{}'),contact:JSON.parse(r.details||'{}')}));let items=[];
   for(let offset=0;offset<plain.length;offset+=50)items.push(...await enrichConsultations(db,plain.slice(offset,offset+50)));
   const fields=['Booking reference','Name','Company','Phone','Email','Service','Meeting time UTC','Booking status','Traffic source','Advertisement','Ad ID','Campaign','Campaign ID','Ad set','Ad set ID','Platform','Placement','CRM lead','Meta status','Review stage','Attendance','Qualification','Contract value AED','Recorded revenue AED','Submitted UTC','Discussion topics','Submitted answers','UTM source','UTM medium','UTM campaign','UTM content','UTM term','First landing page','First referrer host','First touch UTC','Internal notes'];
   const body=[fields,...items.map(i=>[i.reference,i.contact.name,i.contact.company,i.contact.phone,i.contact.email,i.requestedService,i.start,i.state,i.attribution.source,i.attribution.adName,i.attribution.adId,i.attribution.campaignName,i.attribution.campaignId,i.attribution.adsetName,i.attribution.adsetId,i.attribution.platform,i.attribution.placement,i.crm.leadReference,i.meta.state,i.workflow.stage,i.workflow.attendance,i.workflow.qualification,i.workflow.contractValueCents==null?'':i.workflow.contractValueCents/100,i.workflow.revenueCents==null?'':i.workflow.revenueCents/100,i.createdAt,i.contact.notes,(i.contact.answers||[]).map(a=>a.question+': '+a.answer).join('\n'),i.attribution.utm.source,i.attribution.utm.medium,i.attribution.utm.campaign,i.attribution.utm.content,i.attribution.utm.term,i.attribution.firstTouch?.landingPage,i.attribution.firstTouch?.referrer,i.attribution.firstTouch?.at,i.workflow.internalNotes])].map(r=>r.map(csvCell).join(',')).join('\r\n');
   return new Response('\ufeff'+body,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="consultations.csv"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  return json({error:'Not found.'},404);
 }catch(error){return json({error:error.status?error.message:'Consultation reporting is temporarily unavailable.'},error.status||503);}
}
export async function workflowVersion(db,reference){const row=await db.prepare('SELECT details FROM booking_contacts WHERE id=?').bind(reference).first();return row?digest(JSON.stringify(JSON.parse(row.details).workflow||{})):null;}
