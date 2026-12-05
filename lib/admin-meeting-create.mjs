import security from './security.cjs';
import {createAppointment,readSlot,handleBooking} from './booking-api.mjs';
import {day,validDate,wallTime} from './booking-time.mjs';
import {findAttempt,reserveAttempt,finishAttempt,rememberAppointment,lock,unlock} from './booking-store.mjs';
import {saveBookingContact,notifyConfirmedBooking} from './booking-admin.mjs';
import {digest} from './meeting-store.mjs';
import {record,snapshot} from './booking-management.mjs';
import {bookingConflicts} from './meeting-conflicts.mjs';

const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const text=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
const email=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

// Only the authenticated admin handler calls this. Public appointments still use signed slots.
export async function createAdminMeeting(body,env,{graph,now=Date.now,...options}) {
  const db=env.BOOKING_DB;
  let owner=null,uncertain=false;
  try {
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId||''))fail(422,'Use a valid meeting reference. Reopen the form.');
    if(!['now','custom','available'].includes(body.meetingMode)||body.confirm!==true)fail(422,'Choose a meeting option and confirm creation.');
    if(typeof body.inviteAttendee!=='boolean')fail(422,'Choose whether to send an attendee invitation.');
    const fingerprint=await digest(JSON.stringify(body));
    const existing=await findAttempt(db,body.requestId);
    const confirmed=async(status=200)=>{
      let view;
      for(let check=0;check<3;check++){
        try{view=await snapshot(graph,db,body.requestId,await record(db,body.requestId),now());if(view.body.brandedUrl)break;}catch{}
        if(check<2)await new Promise(resolve=>setTimeout(resolve,300));
      }
      return json({state:'confirmed',reference:body.requestId,...(view?{meeting:view.body}:{message:'Meeting saved. Refresh its details to retrieve the Teams link.'})},status);
    };
    if(existing){
      if(existing.fingerprint!==fingerprint)fail(409,'This reference has already been used. Reopen the meeting form.');
      if(existing.state==='confirmed')return confirmed();
      if(['pending','uncertain'].includes(existing.state)){
        // Status recovery only reads Microsoft; it never submits a second appointment.
        await handleBooking(new Request('https://talkthetaste.com/api/booking/status?id='+body.requestId),env,{graph,now,...options});
        if((await findAttempt(db,body.requestId))?.state==='confirmed')return confirmed();
        return json({state:'uncertain',reference:body.requestId,message:'Confirmation is still being checked. Refresh this meeting before creating another one.'},202);
      }
      fail(409,'This meeting request was rejected or cancelled. Reopen the form after reviewing its details.');
    }
    const model=await graph.model(true);
    let host=model.staff.find(s=>s.id===model.service.staffMemberIds?.[0])||model.staff[0];
    if(!host?.id)fail(503,'No meeting host is configured in Microsoft Bookings.');
    const title=text(body.title,160)||'Meeting with TalkTheTaste';
    const invite=body.inviteAttendee;
    const guestEmail=text(body.email,254),guestName=text(body.name,160);
    if(invite&&!email(guestEmail))fail(422,'Enter the email address of the person you want to invite.');
    if(!invite&&body.meetingMode!=='available'&&!email(host.emailAddress||''))fail(503,'The configured meeting host needs an email address in Microsoft Bookings to create a link-only meeting.');
    const phone=invite&&body.phone?security.normalizePhone(text(body.phone,50)):'';
    if(invite&&body.phone&&!phone)fail(422,'Enter a valid international phone number, or leave it blank.');
    const input={name:invite?(guestName||guestEmail):(host.displayName||host.emailAddress),email:invite?guestEmail:host.emailAddress,phone:phone||'',company:invite?text(body.company,200):'',notes:text(body.notes,2000),answers:[]};
    let minutes=Number(body.durationMinutes??30);
    if(!Number.isInteger(minutes)||minutes<5||minutes>180)fail(422,'Choose a meeting duration between 5 and 180 minutes.');
    let chosenStart;
    if(body.meetingMode==='now')chosenStart=now()+5000;
    else if(body.meetingMode==='custom'){
      try{if(!validDate(body.customDate)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.customTime||''))throw Error();chosenStart=wallTime(body.customDate,body.customTime+':00','Asia/Dubai');}catch{fail(422,'Choose a valid date and time in Dubai, UAE.');}
      if(chosenStart<=now())fail(422,'Choose a future date and time.');
    }
    owner=body.requestId;
    if(!await lock(db,graph.business,owner,now())){owner=null;fail(409,'Another meeting change is in progress. Please try again shortly.');}
    let slot;
    if(body.meetingMode==='available'){
      const signed=await readSlot(env,body.slotToken,now());
      if(signed.service!==model.service.id)fail(409,'Choose a time for the configured consultation service.');
      slot=(await graph.slots(model,day(Date.parse(signed.start),'Asia/Dubai'),'Asia/Dubai')).find(s=>s.start===signed.start&&!s.appointmentId);
      if(!slot)fail(409,'That booking slot is no longer available. Choose another time, Meet now, or a custom time.');
    }else{
      slot={start:new Date(chosenStart).toISOString(),end:new Date(chosenStart+minutes*60000).toISOString(),staffId:host.id};
      if(await bookingConflicts(graph,{...slot,staffMemberIds:[host.id]})&&body.confirmConflict!==true)return json({code:'schedule_conflict',message:'The host has another booking at this time. Confirm the overlap to proceed, or choose another time.'},409);
    }
    host=model.staff.find(s=>s.id===slot.staffId);
    if(!host)fail(503,'The assigned meeting host could not be verified.');
    if(!invite){
      if(!email(host.emailAddress||''))fail(503,'The configured meeting host needs an email address in Microsoft Bookings to create a link-only meeting.');
      input.name=host.displayName||host.emailAddress;input.email=host.emailAddress;
    }
    if(!await reserveAttempt(db,owner,fingerprint,now()))fail(409,'This meeting request is already being processed.');
    await saveBookingContact(db,owner,input,title,'',now(),{start:slot.start,end:slot.end,timeZone:'Asia/Dubai'},{source:'admin'});
    const stored=await db.prepare('SELECT details FROM booking_contacts WHERE id=?').bind(owner).first();
    await db.prepare('UPDATE booking_contacts SET details=? WHERE id=?').bind(JSON.stringify({...JSON.parse(stored.details),meetingMode:body.meetingMode,inviteAttendee:invite,title,hostEmail:host.emailAddress||null}),owner).run();
    let recovery={start:slot.start,end:slot.end,timeZone:'Asia/Dubai',serviceId:model.service.id};
    const checkpoint=async patch=>{recovery={...recovery,...patch};await rememberAppointment(db,owner,{serviceId:model.service.id,...patch});await finishAttempt(db,owner,'pending',recovery);};
    await checkpoint({});
    let created;
    try{
      created=await createAppointment(graph,model,slot,input,'Asia/Dubai','',owner,now(),checkpoint,{adminCreation:true,meetingTitle:title,privateMeeting:true,suppressCustomerEmail:!invite});
    }catch(error){
      const definite=!error.appointmentAttempted||!error.ambiguous&&[400,401,403,404,409,412,422,429].includes(error.graphStatus);
      uncertain=!definite;
      await finishAttempt(db,owner,definite?'rejected':'uncertain',recovery);
      if(definite)fail(409,'Microsoft could not accept this meeting. Review its details or choose another time.');
      return json({state:'uncertain',reference:owner,message:'Microsoft has not confirmed this meeting yet. Refresh its details before creating another meeting.'},202);
    }
    if(!created?.id){uncertain=true;await finishAttempt(db,owner,'uncertain',recovery);return json({state:'uncertain',reference:owner,message:'Confirmation needs checking. Refresh this meeting before trying again.'},202);}
    await rememberAppointment(db,owner,{appointmentId:created.id,serviceId:model.service.id});
    await finishAttempt(db,owner,'confirmed',{reference:owner,start:slot.start,end:slot.end,timeZone:'Asia/Dubai'});
    await notifyConfirmedBooking(db,owner,env,options);
    return confirmed(201);
  }catch(error){return json({message:error.status?error.message:'Meeting creation is temporarily unavailable. Please refresh and try again.'},error.status||503);}
  finally{if(owner&&!uncertain)await unlock(db,graph.business,owner);}
}
