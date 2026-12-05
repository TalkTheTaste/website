import security from './security.cjs';
import {BookingGraph,handleBooking,readSlot,validateBookingInput} from './booking-api.mjs';
import {day,graphTime,validDate,wallTime} from './booking-time.mjs';
import {record,snapshot,resolve} from './booking-management.mjs';
import {lock,unlock} from './booking-store.mjs';
import {initMeetingStore,digest,operationMatches} from './meeting-store.mjs';
import {observeAppointment,syncCalendar,sendCalendarAlerts} from './booking-calendar.mjs';
import {createAdminMeeting} from './admin-meeting-create.mjs';
import {bookingConflicts} from './meeting-conflicts.mjs';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const parse=value=>JSON.parse(value||'{}');
async function input(request){if(!request.headers.get('Content-Type')?.startsWith('application/json'))fail(415,'Send this request as JSON.');if(Number(request.headers.get('Content-Length'))>32768)fail(413,'The meeting request is too large.');const text=await request.text();if(text.length>32768)fail(413,'The meeting request is too large.');try{return JSON.parse(text);}catch{fail(400,'Invalid meeting request.');}}
function customerPayload(c){const keys=['customerId','name','emailAddress','phone','notes','location','timeZone','customQuestionAnswers'];return {'@odata.type':'#microsoft.graph.bookingCustomerInformation',...Object.fromEntries(keys.filter(k=>c[k]!==undefined).map(k=>[k,c[k]]))};}
export async function meetingOperation(request,env,{graph=new BookingGraph(env),now=Date.now,...options}={}){
 const db=env.BOOKING_DB;
 try{
  if(!db)fail(503,'Meeting storage is unavailable.');await initMeetingStore(db);
  const url=new URL(request.url),path=url.pathname.replace(/^\/api\/consultations\/?/,'');
  if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)fail(403,'Please use the admin panel on this website.');
  if(path==='sync'){if(request.method!=='POST')fail(405,'Use the Sync now button.');return json(await syncCalendar(env,{graph,now,force:true,notify:true,...options}));}
  if(path==='create-availability'){
   if(request.method!=='GET')fail(405,'Method not allowed.');const date=url.searchParams.get('date');
   try{if(!validDate(date)||Math.abs(Date.parse(date)-now())>370*86400000)throw Error();}catch{fail(400,'Choose a valid date within the booking window.');}
   const model=await graph.model(),slots=await graph.slots(model,date,'Asia/Dubai'),{signSlot}=await import('./booking-api.mjs');
   return json({date,timeZone:'Asia/Dubai',slots:await Promise.all(slots.filter(s=>!s.appointmentId).map(async s=>({start:s.start,end:s.end,token:await signSlot(env,{start:s.start,service:model.service.id,exp:now()+600000})})))});
  }
  if(path==='create'){
   if(request.method!=='POST')fail(405,'Submit the new meeting form.');const body=await input(request);
   if(body.confirm!==true)fail(422,'Confirm that you are authorized to arrange this meeting and notify the attendee.');
   if(body.meetingMode!==undefined)return createAdminMeeting(body,env,{graph,now,...options});
   const payload={requestId:body.requestId,name:body.name,email:body.email,phone:body.phone,company:body.company,notes:body.notes,answers:body.answers,slotToken:body.slotToken,timeZone:body.timeZone||'Asia/Dubai',context:body.context||'',consent:true};
   const response=await handleBooking(new Request(url.origin+'/api/booking/appointments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),env,{graph,now,adminCreation:true,...options});
   if(!response.ok)return response;const result=await response.json();
   if(result.state!=='confirmed')return json(result,response.status);
   try{const r=await record(db,result.reference),view=await snapshot(graph,db,result.reference,r,now());return json({state:'confirmed',reference:result.reference,meeting:view.body},201);}
   catch{return json({state:'confirmed',reference:result.reference,message:'Meeting confirmed. Refresh its details to retrieve the invitation.'},201);}
  }
  const match=path.match(/^([0-9a-f-]{36})\/(reschedule|edit|availability)$/i);if(!match||!uuid(match[1]))fail(404,'Meeting not found.');
  const [,id,action]=match,r=await record(db,id);
  if(r.attempt.state!=='confirmed')fail(409,'Only a confirmed meeting can be changed.');
  const model=await graph.model(true);
  if(action==='availability'){
   if(request.method!=='GET')fail(405,'Method not allowed.');
   const {a}=await resolve(graph,db,id,r);if(a.serviceId!==model.service.id)fail(409,'This meeting uses a different service. Please manage its schedule in Microsoft Bookings.');
   const date=url.searchParams.get('date');if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))fail(400,'Choose a valid date.');
   const {signSlot}=await import('./booking-api.mjs');const slots=await graph.slots(model,date,'Asia/Dubai');
   return json({date,timeZone:'Asia/Dubai',slots:await Promise.all(slots.filter(s=>!s.appointmentId).map(async s=>({start:s.start,end:s.end,token:await signSlot(env,{start:s.start,service:model.service.id,exp:now()+600000})})))});
  }
  if(request.method!=='POST')fail(405,'Submit the meeting form.');const body=await input(request);
  if(!uuid(body.requestId)||body.confirm!==true)fail(422,'Confirm this change and use a valid request reference.');
  const fingerprint=await digest(JSON.stringify({id,action,body}));
  const existing=await db.prepare('SELECT * FROM booking_admin_operations WHERE id=?').bind(body.requestId).first();
  if(existing){if(existing.fingerprint!==fingerprint)fail(409,'This change reference has already been used. Reopen the form.');if(existing.state==='confirmed'){const v=await snapshot(graph,db,id,await record(db,id),now());return json({state:'confirmed',reference:id,meeting:v.body});}if(existing.state==='rejected')fail(409,'Microsoft rejected this change. Reopen the form after reviewing the meeting.');return json({state:'uncertain',reference:id,message:'This change is not yet verified. Refresh meeting details before trying again.'},202);}
  const owner='admin:'+body.requestId;if(!await lock(db,graph.business,owner,now()))fail(409,'Another booking change is in progress. Try again shortly.');
  try{
   const fresh=await record(db,id),view=await snapshot(graph,db,id,fresh,now()),a=view.a;
   if(view.body.changePending)fail(409,'A previous change is unconfirmed. Refresh meeting details or check Microsoft Bookings before trying again.');
   if(body.version!==view.body.version)fail(409,'The meeting changed since you opened it. Refresh its details and review the change.');
   if(view.body.attendeeCount>1&&body.confirmShared!==true)fail(409,'Confirm that the shared meeting and its customer notifications may be affected.');
   let patch,expected;
   if(action==='reschedule'){
    if(!view.body.canReschedule)fail(409,'This meeting cannot currently be rescheduled.');
    let start,end,staffMemberIds;
    if(body.scheduleMode==='custom'){
     let timestamp;try{if(!validDate(body.customDate)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.customTime||''))throw Error();timestamp=wallTime(body.customDate,body.customTime+':00','Asia/Dubai');}catch{fail(422,'Choose a valid date and time in Dubai, UAE.');}
     if(timestamp<=now())fail(422,'Choose a future date and time for this meeting.');
     const length=graphTime(a.endDateTime||a.end)-graphTime(a.startDateTime||a.start);if(!Number.isFinite(length)||length<=0)fail(409,'The meeting duration could not be verified. Refresh its details.');
     start=new Date(timestamp).toISOString();end=new Date(timestamp+length).toISOString();staffMemberIds=a.staffMemberIds;
     if(!Array.isArray(staffMemberIds)||!staffMemberIds.length)fail(409,'Microsoft has not provided the assigned staff for this meeting.');
     const conflicts=await bookingConflicts(graph,{start,end,staffMemberIds,exclude:a.id});
     if(conflicts&&body.confirmConflict!==true)return json({code:'schedule_conflict',message:'This time overlaps another booking for the assigned staff. Confirm the overlap below to proceed, or choose another time.',conflicts},409);
    }else{
     const signed=await readSlot(env,body.slotToken,now());if(signed.service!==a.serviceId||a.serviceId!==model.service.id)fail(409,'Choose a time for this meeting’s service.');
     const slots=await graph.slots(model,day(Date.parse(signed.start),'Asia/Dubai'),'Asia/Dubai');const slot=slots.find(s=>s.start===signed.start&&!s.appointmentId);if(!slot)fail(409,'That time is no longer available. Choose another time.');
     start=slot.start;end=slot.end;staffMemberIds=[slot.staffId];
    }
    expected={appointmentId:a.id,start,end,reason:String(body.reason||'').trim().slice(0,1000),scheduleMode:body.scheduleMode==='custom'?'custom':'available',conflictAcknowledged:body.confirmConflict===true};
    patch={startDateTime:{'@odata.type':'#microsoft.graph.dateTimeTimeZone',dateTime:start.replace(/Z$/,''),timeZone:'UTC'},endDateTime:{'@odata.type':'#microsoft.graph.dateTimeTimeZone',dateTime:end.replace(/Z$/,''),timeZone:'UTC'},staffMemberIds,optOutOfCustomerEmail:fresh.contact.inviteAttendee===false};
   }else{
    if(!view.body.canEdit)fail(409,'This meeting cannot currently be edited.');
    if(a.serviceId!==model.service.id)fail(409,'This meeting uses a different service. Please edit its customer details in Microsoft Bookings.');
    const validated=validateBookingInput({...body,consent:true},model);
    const {customer}=await resolve(graph,db,id,fresh);if(!customer.customerId)fail(409,'Microsoft has not provided a customer identifier. This record cannot be safely edited here.');
    const customers=(a.customers||[]).map(c=>c.customerId===customer.customerId?{...customerPayload(c),name:validated.name,emailAddress:validated.email,phone:validated.phone,customQuestionAnswers:validated.answers,notes:['Website booking reference: '+id,validated.company&&'Business: '+validated.company,validated.notes].filter(Boolean).join('\n')}:customerPayload(c));
    patch={'customers@odata.type':'#Collection(microsoft.graph.bookingCustomerInformation)',customers,filledAttendeesCount:customers.length,maximumAttendeesCount:a.maximumAttendeesCount||model.service.maximumAttendeesCount||1,optOutOfCustomerEmail:false};
    if(customers.length===1)Object.assign(patch,{customerName:validated.name,customerEmailAddress:validated.email,customerPhone:validated.phone});
    const updated=customers.find(c=>c.customerId===customer.customerId);
    expected={appointmentId:a.id,customerId:customer.customerId,name:validated.name,email:validated.email,phone:validated.phone,company:validated.company,notes:validated.notes,customerNotes:updated.notes,answers:validated.answers};
   }
   await db.prepare("INSERT INTO booking_admin_operations (id,reference,kind,fingerprint,state,result,created) VALUES (?,?,?,?,'sending',?,?)").bind(body.requestId,id,action,fingerprint,JSON.stringify(expected),now()).run();
   let rejection=null;
   try{await graph.call('/appointments/'+encodeURIComponent(a.id),{method:'PATCH',body:{'@odata.type':'#microsoft.graph.bookingAppointment',...patch}});}catch(e){if([400,401,403,404,409,412,422,429].includes(e.graphStatus))rejection=e;}
   if(rejection){await db.prepare("UPDATE booking_admin_operations SET state='rejected' WHERE id=?").bind(body.requestId).run();fail(409,'Microsoft rejected this change. Refresh the meeting and check the supplied details and permissions.');}
   let latest,verified=false;
   for(let n=0;n<3&&!verified;n++){
    try{latest=await graph.call('/appointments/'+encodeURIComponent(a.id));
     verified=operationMatches(action,expected,latest);
    }catch{}
   }
   await db.prepare('UPDATE booking_admin_operations SET state=? WHERE id=?').bind(verified?'confirmed':'uncertain',body.requestId).run();
   if(!verified)return json({state:'uncertain',reference:id,message:'Microsoft has not confirmed the change. Refresh meeting details before trying again; this change will not be automatically submitted twice.'},202);
   if(action==='edit'){
    const stored=await db.prepare('SELECT details FROM booking_contacts WHERE id=?').bind(id).first();const c=parse(stored?.details);
    await db.prepare('UPDATE booking_contacts SET details=? WHERE id=?').bind(JSON.stringify({...c,name:expected.name,email:expected.email,phone:expected.phone,company:expected.company,notes:expected.notes}),id).run();
   }
   await observeAppointment(db,latest,{now:now(),origin:'admin',notify:true,reason:expected.reason||''});await sendCalendarAlerts(env,{now,...options});
   const updated=await snapshot(graph,db,id,await record(db,id),now());return json({state:'confirmed',reference:id,meeting:updated.body});
  }finally{await unlock(db,graph.business,owner);}
 }catch(e){return json({message:e.status?e.message:'Meeting management is temporarily unavailable. Please refresh and try again.'},e.status||503);}
}
