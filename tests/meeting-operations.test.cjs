const {test}=require('node:test'),assert=require('node:assert/strict');
const database=require('../lib/booking-node-db.cjs');
async function fixture(){
 const {observeAppointment}=await import('../lib/booking-calendar.mjs'),{meetingOperation}=await import('../lib/booking-operations.mjs'),{manageConsultation}=await import('../lib/booking-management.mjs'),{signSlot}=await import('../lib/booking-api.mjs');
 const db=database(':memory:'),now=()=>Date.parse('2026-11-30T12:00:00Z'),env={BOOKING_DB:db,SESSION_SECRET:'test-signing-key-that-is-long-enough-1234567890'};
 const model={business:{schedulingPolicy:{}},service:{id:'consultation',displayName:'Free Marketing Consultation',maximumAttendeesCount:2,defaultDuration:'PT30M',isLocationOnline:true},staff:[{id:'staff'}],questions:[{id:'goal',label:'Business goal',type:'text',options:[],required:true}],businessZone:'Asia/Dubai'};
 const start='2026-12-03T09:00:00.000Z',end='2026-12-03T09:30:00.000Z';
 let a={id:'microsoft-appointment',serviceId:'consultation',serviceName:model.service.displayName,startDateTime:{dateTime:'2026-12-02T08:00:00Z'},endDateTime:{dateTime:'2026-12-02T08:30:00Z'},staffMemberIds:['staff'],joinWebUrl:'https://teams.microsoft.com/l/meetup-join/private-test',customers:[{customerId:'customer-one',name:'Test Guest',emailAddress:'guest@example.invalid',phone:'+971529972923',notes:'Original message',customQuestionAnswers:[]}]},mode='ok',busy=false;
 const writes=[];const graph={business:'test',model:async()=>model,cancellationAllowed:async()=>true,slots:async()=>busy?[]:[{start,end,staffId:'staff'}],collection:async path=>path==='/customers'?[{id:'new-customer',emailAddress:'new@example.invalid'}]:[a],call:async(path,args)=>{if(args?.method){writes.push({path,...args});if(mode==='rejected')throw Object.assign(Error('Denied'),{graphStatus:403});if(path==='/appointments'){a={id:'created-appointment',...args.body,joinWebUrl:'https://teams.microsoft.com/l/meetup-join/created-test'};return a;}if(mode!=='unknown')a={...a,...args.body};if(mode==='lost')throw Error('Lost response');if(mode==='unknown')throw Error('Uncertain write');return {};}return structuredClone(a);}};
 const observed=await observeAppointment(db,a,{now:now()}),id=observed.references[0];
 const call=(action,body)=>meetingOperation(new Request('https://example.com/api/consultations/'+(action==='create'?'create':id+'/'+action),{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),env,{graph,now});
 const view=async()=>await(await manageConsultation(new Request('https://example.com/api/consultations/'+id),env,{graph,now})).json();
 const payload=async()=>({requestId:crypto.randomUUID(),confirm:true,version:(await view()).version,slotToken:await signSlot(env,{start,service:model.service.id,exp:now()+600000}),timeZone:'Asia/Dubai',reason:'Requested by attendee'});
 return {db,now,env,model,graph,writes,id,view,call,payload,get a(){return a;},setMode:v=>mode=v,setBusy:v=>busy=v};
}
test('rescheduling uses a signed available time, records old/new history and replays without another PATCH',async()=>{
 const f=await fixture(),body=await f.payload();const response=await f.call('reschedule',body),result=await response.json();assert.equal(response.status,200);assert.equal(result.state,'confirmed');assert.equal(result.meeting.start,'2026-12-03T09:00:00.000Z');assert.equal(result.meeting.history[0].kind,'rescheduled');assert.equal(result.meeting.history[0].details.reason,body.reason);assert.equal(f.writes.length,1);assert.equal(f.writes[0].body.optOutOfCustomerEmail,false);assert.equal(f.writes[0].body.startDateTime.timeZone,'UTC');assert(!f.writes[0].body.customers);assert.match(result.meeting.brandedUrl,/\/meeting\//);assert((await(await f.call('reschedule',body)).json()).meeting.invitation);assert.equal(f.writes.length,1);
});
test('stale versions, occupied slots, tampered slots and shared changes require explicit review',async()=>{
 const f=await fixture(),body=await f.payload();assert.equal((await f.call('reschedule',{...body,version:'stale'})).status,409);assert.equal((await f.call('reschedule',{...body,slotToken:'tampered'})).status,409);f.setBusy(true);assert.equal((await f.call('reschedule',body)).status,409);f.setBusy(false);f.a.customers.push({customerId:'second',emailAddress:'second@example.invalid'});const shared=await f.payload();assert.equal((await f.call('reschedule',shared)).status,409);assert.equal(f.writes.length,0);assert.equal((await f.call('reschedule',{...shared,confirmShared:true})).status,200);assert.equal(f.a.customers.length,2);
});
test('editing preserves other attendees and verifies custom answers, notes and contact details',async()=>{
 const f=await fixture();const other={customerId:'second',name:'Other Guest',emailAddress:'other@example.invalid',phone:'+971501234568',notes:'Keep these notes',customQuestionAnswers:[{questionId:'goal',answer:'Do not change'}]};f.a.customers.push(other);const body={...await f.payload(),confirmShared:true,name:'Updated Guest',email:'updated@example.invalid',phone:'+971501234567',company:'Updated Company',notes:'Updated discussion',answers:{goal:'More inquiries'}};
 const response=await f.call('edit',body),result=await response.json();assert.equal(response.status,200);assert.equal(result.meeting.contact.email,body.email);assert.equal(result.meeting.contact.notes,body.notes);assert.equal(result.meeting.contact.company,body.company);assert.equal(f.a.customers.length,2);assert.equal(f.a.customers[1].notes,other.notes);assert.deepEqual(f.a.customers[1].customQuestionAnswers,other.customQuestionAnswers);assert.equal(f.a.customers[0].customQuestionAnswers[0].answer,'More inquiries');assert.equal(f.writes.length,1);assert.equal((await f.call('edit',body)).status,200);assert.equal(f.writes.length,1);
});
test('lost responses recover by reading Microsoft; unresolved changes block further writes and are not repeated',async()=>{
 const recovered=await fixture();recovered.setMode('lost');assert.equal((await recovered.call('reschedule',await recovered.payload())).status,200);assert.equal(recovered.writes.length,1);
 const f=await fixture();f.setMode('unknown');const body=await f.payload();assert.equal((await f.call('reschedule',body)).status,202);assert.equal((await f.call('reschedule',body)).status,202);assert.equal(f.writes.length,1);assert.equal((await f.view()).canReschedule,false);assert.equal((await f.call('reschedule',{...body,requestId:crypto.randomUUID()})).status,409);assert.equal(f.writes.length,1);
});
test('definite rejection never marks a change confirmed and different services cannot receive the wrong questions',async()=>{
 const f=await fixture(),body=await f.payload();f.setMode('rejected');assert.equal((await f.call('reschedule',body)).status,409);assert.equal((await f.call('reschedule',body)).status,409);assert.equal(f.writes.length,1);f.a.serviceId='different-service';assert.equal((await f.call('edit',{...await f.payload(),name:'Test',email:'guest@example.invalid',phone:'+971529972923',answers:{goal:'Test'}})).status,409);assert.equal(f.writes.length,1);
});
test('admin creation returns a branded invitation and records authorization without inventing visitor consent',async()=>{
 const f=await fixture(),body={...await f.payload(),name:'New Guest',email:'new@example.invalid',phone:'+971501234567',company:'New Company',notes:'New discussion',answers:{goal:'New strategy'}};assert.equal((await f.call('create',{...body,confirm:false})).status,422);const response=await f.call('create',body),result=await response.json();assert.equal(response.status,201);assert.equal(result.state,'confirmed');assert.match(result.meeting.invitation,/You have been invited/);assert.match(result.meeting.invitation,/talkthetaste.com\/meeting\//);assert.equal(result.meeting.contact.source,'admin');assert.equal(result.meeting.contact.authorizationBasis,'admin_arranged');assert.equal(result.meeting.contact.consentAt,undefined);assert.equal((await f.call('create',body)).status,201);assert.equal(f.writes.filter(w=>w.path==='/appointments').length,1);
 assert.match(f.writes.find(w=>w.path==='/appointments').body.customers[0].notes,/Admin authorization:/);assert(!f.writes.find(w=>w.path==='/appointments').body.customers[0].notes.includes('Contact consent:'));
});
test('admin custom time bypasses public slots and advance limits while keeping duration, staff and Dubai conversion',async()=>{
 const f=await fixture();f.a.staffMemberIds=['staff','second-staff'];f.a.endDateTime.dateTime='2026-12-02T08:45:00Z';f.graph.slots=async()=>{throw Error('Public slots must not be consulted');};
 const body={...await f.payload(),scheduleMode:'custom',customDate:'2027-02-20',customTime:'23:17',slotToken:undefined};
 const response=await f.call('reschedule',body),result=await response.json();assert.equal(response.status,200);assert.equal(result.meeting.start,'2027-02-20T19:17:00.000Z');assert.equal(result.meeting.end,'2027-02-20T20:02:00.000Z');assert.deepEqual(f.writes[0].body.staffMemberIds,['staff','second-staff']);assert.equal(f.writes[0].body.optOutOfCustomerEmail,false);assert.equal((await f.call('reschedule',body)).status,200);assert.equal(f.writes.length,1);
});
test('custom time accepts a future minute without public lead time but rejects invalid or past dates before writing',async()=>{
 const f=await fixture(),base={...await f.payload(),scheduleMode:'custom',customDate:'2026-11-30',customTime:'16:01'};
 for(const values of [{customDate:'2026-02-30'},{customDate:'2026-13-01'},{customTime:'24:00'},{customTime:'10:99'},{customTime:''},{customTime:'15:59'},{customDate:'2026-11-29'}])assert.equal((await f.call('reschedule',{...base,...values})).status,422);
 assert.equal(f.writes.length,0);assert.equal((await f.call('reschedule',base)).status,200);assert.equal(f.writes.length,1);
});
test('overlapping bookings warn before any change and require explicit acknowledgement; other staff and adjacent times do not conflict',async()=>{
 const f=await fixture(),body={...await f.payload(),scheduleMode:'custom',customDate:'2026-12-04',customTime:'10:07'};
 const other={id:'another-appointment',staffMemberIds:['staff'],startDateTime:{dateTime:'2026-12-04T06:00:00Z'},endDateTime:{dateTime:'2026-12-04T06:30:00Z'}};
 f.graph.collection=async()=>[f.a,other];const warning=await f.call('reschedule',body);assert.equal(warning.status,409);assert.equal((await warning.json()).code,'schedule_conflict');assert.equal(f.writes.length,0);assert.equal((await f.call('reschedule',{...body,confirmConflict:true})).status,200);assert.equal(f.writes.length,1);
 const clear=await fixture();clear.graph.collection=async()=>[{...other,staffMemberIds:['unrelated-staff']},{...other,id:'adjacent',endDateTime:{dateTime:'2026-12-04T06:07:00Z'}}];assert.equal((await clear.call('reschedule',{...await clear.payload(),scheduleMode:'custom',customDate:'2026-12-04',customTime:'10:07'})).status,200);
});
test('the public booking API cannot use the admin custom time override',async()=>{
 const f=await fixture(),{handleBooking}=await import('../lib/booking-api.mjs');const body={...await f.payload(),scheduleMode:'custom',customDate:'2026-12-04',customTime:'23:17',slotToken:'invalid',name:'Guest',email:'guest@example.invalid',phone:'+971529972923',consent:true};
 const response=await handleBooking(new Request('https://example.com/api/booking/appointments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),f.env,{graph:f.graph,now:f.now});assert.equal(response.status,409);assert.equal(f.writes.length,0);
});
async function quickFixture(){
 const f=await fixture();f.model.staff[0].displayName='Configured Host';f.model.staff[0].emailAddress='host@example.invalid';f.model.service.staffMemberIds=['staff'];
 const collection=f.graph.collection;f.graph.collection=async path=>path==='/customers'?[{id:'host-customer',emailAddress:'host@example.invalid'},{id:'guest-customer',emailAddress:'new@example.invalid'}]:collection(path);
 f.quick=async values=>({...await f.payload(),meetingMode:'now',inviteAttendee:false,title:'Quick strategy meeting',durationMinutes:30,...values});return f;
}
test('Meet now creates a private link-only meeting using the real host, with no guest fields, slots or invitation',async()=>{
 const f=await quickFixture();f.graph.slots=async()=>{throw Error('Must not use public availability for Meet now');};f.model.service.defaultReminders=[{offset:'PT1H',recipients:'customer'}];f.model.service.smsNotificationsEnabled=true;
 const body=await f.quick({email:'not-invited@example.invalid',name:'Not an attendee'}),response=await f.call('create',body),result=await response.json();assert.equal(response.status,201);assert.equal(result.state,'confirmed');assert(result.meeting.brandedUrl);assert(result.meeting.invitation);assert.equal(result.meeting.contact.email,'host@example.invalid');assert.equal(result.meeting.contact.inviteAttendee,false);assert.equal(result.meeting.contact.consentAt,undefined);assert.equal(result.meeting.service,body.title);
 const payload=f.writes.find(w=>w.path==='/appointments').body;assert.equal(payload.customers[0].name,'Configured Host');assert.equal(payload.customers[0].emailAddress,'host@example.invalid');assert.equal(payload.optOutOfCustomerEmail,true);assert.equal(payload.smsNotificationsEnabled,false);assert.deepEqual(payload.reminders,[]);assert.equal(payload.maximumAttendeesCount,1);assert(!JSON.stringify(payload).includes('not-invited@example.invalid'));assert.equal(Date.parse(result.meeting.end)-Date.parse(result.meeting.start),1800000);
 assert.equal((await f.call('create',body)).status,200);assert.equal(f.writes.filter(w=>w.path==='/appointments').length,1);
});
test('custom creation accepts any future Dubai minute and optional attendee email without phone, name or required consultation answers',async()=>{
 const f=await quickFixture();f.graph.slots=async()=>{throw Error('Must not use slots');};const body=await f.quick({meetingMode:'custom',customDate:'2027-02-20',customTime:'23:17',durationMinutes:45,inviteAttendee:true,email:'new@example.invalid'});
 const r=await f.call('create',body),result=await r.json();assert.equal(r.status,201);assert.equal(result.meeting.start,'2027-02-20T19:17:00.000Z');assert.equal(result.meeting.end,'2027-02-20T20:02:00.000Z');const payload=f.writes.find(w=>w.path==='/appointments').body;assert.equal(payload.customers[0].emailAddress,'new@example.invalid');assert.equal(payload.optOutOfCustomerEmail,false);assert.deepEqual(payload.customers[0].customQuestionAnswers,[]);assert.equal(payload.customers[0].phone,undefined);assert.equal(payload.maximumAttendeesCount,1);
});
test('optional phone is omitted when adding a new customer, while explicitly enabled invitations require a real email',async()=>{
 const f=await quickFixture(),body=await f.quick({inviteAttendee:true,email:'new@example.invalid'});assert.equal((await f.call('create',{...body,email:''})).status,422);assert.equal(f.writes.length,0);
 const original=f.graph.call;f.graph.collection=async path=>path==='/customers'?[]:[f.a];f.graph.call=async(path,args)=>{if(path==='/customers'){f.writes.push({path,...args});return {id:'created-customer'};}return original(path,args);};assert.equal((await f.call('create',body)).status,201);const customer=f.writes.find(w=>w.path==='/customers');assert.equal(customer.body.phones,undefined);assert.equal(customer.body.emailAddress,body.email);
});
test('available-slot creation stays restricted, but an empty calendar never blocks switching to Meet now',async()=>{
 const f=await quickFixture(),body=await f.quick({meetingMode:'available'});f.setBusy(true);assert.equal((await f.call('create',body)).status,409);assert.equal(f.writes.length,0);assert.equal((await f.call('create',{...body,meetingMode:'now'})).status,201);
 const fixed=await quickFixture(),r=await fixed.call('create',await fixed.quick({meetingMode:'available',durationMinutes:90})),result=await r.json();assert.equal(r.status,201);assert.equal(result.meeting.start,'2026-12-03T09:00:00.000Z');assert.equal(Date.parse(result.meeting.end)-Date.parse(result.meeting.start),1800000);
});
test('creation overlaps need explicit acknowledgement before any Microsoft appointment is submitted',async()=>{
 const f=await quickFixture();f.a.startDateTime.dateTime='2026-11-30T12:00:00Z';f.a.endDateTime.dateTime='2026-11-30T13:00:00Z';const body=await f.quick();const warning=await f.call('create',body);assert.equal(warning.status,409);assert.equal((await warning.json()).code,'schedule_conflict');assert.equal(f.writes.length,0);assert.equal((await f.call('create',{...body,confirmConflict:true})).status,201);
});
test('lost creation responses remain uncertain and never submit an additional meeting on retry',async()=>{
 const f=await quickFixture(),original=f.graph.call;f.graph.call=async(path,args)=>{if(path==='/appointments'&&args?.method==='POST'){f.writes.push({path,...args});throw Error('Lost response');}return original(path,args);};const body=await f.quick();assert.equal((await f.call('create',body)).status,202);assert.equal((await f.call('create',body)).status,202);assert.equal(f.writes.filter(w=>w.path==='/appointments').length,1);
});
test('link-only meeting reschedules retain the no-invitation setting',async()=>{
 const f=await quickFixture();const result=await(await f.call('create',await f.quick())).json();const view=result.meeting;const {meetingOperation}=await import('../lib/booking-operations.mjs');const body={requestId:crypto.randomUUID(),confirm:true,version:view.version,scheduleMode:'custom',customDate:'2027-02-20',customTime:'23:17'};
 const response=await meetingOperation(new Request('https://example.com/api/consultations/'+view.reference+'/reschedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),f.env,{graph:f.graph,now:f.now});assert.equal(response.status,200);assert.equal(f.writes.find(w=>w.method==='PATCH').body.optOutOfCustomerEmail,true);
});
test('private create availability excludes existing group meetings and validates dates',async()=>{
 const f=await quickFixture(),{manageConsultation}=await import('../lib/booking-management.mjs');f.graph.slots=async()=>[{start:'2026-12-03T09:00:00.000Z',end:'2026-12-03T09:30:00.000Z',staffId:'staff'},{start:'2026-12-03T10:00:00.000Z',end:'2026-12-03T10:30:00.000Z',staffId:'staff',appointmentId:'existing-group'}];
 const get=date=>manageConsultation(new Request('https://example.com/api/consultations/create-availability?date='+date),f.env,{graph:f.graph,now:f.now});const result=await(await get('2026-12-03')).json();assert.equal(result.slots.length,1);assert(result.slots[0].token);assert(!JSON.stringify(result).includes('staff'));assert.equal((await get('2026-13-01')).status,400);assert.equal(f.writes.length,0);
});
test('a missing host email is reported before creating a link-only meeting, without inventing contact details',async()=>{
 const f=await quickFixture();delete f.model.staff[0].emailAddress;const response=await f.call('create',await f.quick());assert.equal(response.status,503);assert.match((await response.json()).message,/host needs an email/);assert.equal(f.writes.length,0);
});
test('a temporarily delayed Teams link is read again without creating a second appointment',async()=>{
 const f=await quickFixture(),original=f.graph.call;let reads=0;f.graph.call=async(path,args)=>{const a=await original(path,args);if(!args?.method&&path.startsWith('/appointments/')&&++reads===1)return {...a,joinWebUrl:null};return a;};const result=await(await f.call('create',await f.quick())).json();assert.equal(result.state,'confirmed');assert(result.meeting.brandedUrl);assert(reads>=2);assert.equal(f.writes.filter(w=>w.path==='/appointments').length,1);
});
