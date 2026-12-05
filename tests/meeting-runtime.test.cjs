const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {buildSync}=require('esbuild');
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
test('calendar import, D1 history, admin reschedule and branded redirect run in Cloudflare workerd',async()=>{
 const source=`
 import {syncCalendar} from './lib/booking-calendar.mjs';
 import {listConsultations} from './lib/booking-admin.mjs';
 import {manageConsultation} from './lib/booking-management.mjs';
 import {meetingOperation} from './lib/booking-operations.mjs';
 import {signSlot} from './lib/booking-api.mjs';
 import {redirectMeeting} from './lib/meeting-links.mjs';
 export default {async fetch(request,env){
 const now=()=>Date.parse('2026-11-30T12:00:00Z');let writes=0;
 let a={id:'runtime-appointment',serviceId:'consultation',serviceName:'Consultation',startDateTime:{dateTime:'2026-12-02T08:00:00Z'},endDateTime:{dateTime:'2026-12-02T08:30:00Z'},joinWebUrl:'https://teams.microsoft.com/l/meetup-join/runtime?key=test',customers:[{customerId:'runtime-customer',name:'Runtime Test',emailAddress:'runtime@example.invalid',phone:'+971529972923'}]};
 const graph={business:'runtime-business',model:async()=>({service:{id:'consultation',maximumAttendeesCount:2,defaultDuration:'PT30M',staffMemberIds:['staff'],isLocationOnline:true},staff:[{id:'staff',displayName:'Runtime Host',emailAddress:'host@example.invalid'}],questions:[]}),collection:async path=>path==='/customers'?[{id:'host-customer',emailAddress:'host@example.invalid'}]:[a],cancellationAllowed:async()=>true,slots:async()=>[{start:'2026-12-03T08:00:00.000Z',end:'2026-12-03T08:30:00.000Z',staffId:'staff'}],call:async(path,args)=>{if(args?.method==='POST'&&path==='/appointments'){writes++;a={id:'runtime-quick',...args.body,joinWebUrl:'https://teams.microsoft.com/l/meetup-join/runtime-quick'};return a;}if(args?.method==='PATCH'){writes++;a={...a,...args.body};return {};}return a;}};
 const synced=await syncCalendar(env,{graph,now,notify:false});
 const list=await listConsultations(env.BOOKING_DB,new URL('https://example.com/api/consultations'),now()),id=list.items[0]?.reference;
 const view=await(await manageConsultation(new Request('https://example.com/api/consultations/'+id),env,{graph,now})).json();
 const body={requestId:crypto.randomUUID(),version:view.version,confirm:true,slotToken:await signSlot(env,{start:'2026-12-03T08:00:00.000Z',service:'consultation',exp:now()+600000})};
 const changed=await(await meetingOperation(new Request('https://example.com/api/consultations/'+id+'/reschedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),env,{graph,now})).json();
 const customBody={requestId:crypto.randomUUID(),version:changed.meeting?.version,confirm:true,scheduleMode:'custom',customDate:'2030-02-20',customTime:'23:17'};
 const custom=await(await meetingOperation(new Request('https://example.com/api/consultations/'+id+'/reschedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(customBody)}),env,{graph,now})).json();
 const redirected=await redirectMeeting(new Request(view.brandedUrl),env,{graph});
 const quickBody={requestId:crypto.randomUUID(),confirm:true,meetingMode:'now',inviteAttendee:false,title:'Runtime quick meeting',durationMinutes:15};
 const quick=await(await meetingOperation(new Request('https://example.com/api/consultations/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(quickBody)}),env,{graph,now})).json();
 return Response.json({synced:synced.ok,count:list.items.length,changed:changed.state,custom:custom.state,customStart:custom.meeting?.start,history:changed.meeting?.history.map(h=>h.kind),quick:quick.state,quickLink:!!quick.meeting?.brandedUrl,noInvitation:a.optOutOfCustomerEmail===true,privateCapacity:a.maximumAttendeesCount,writes,redirectStatus:redirected.status,target:redirected.headers.get('Location')});
 }};`;
 const script=buildSync({stdin:{contents:source,resolveDir:path.resolve(__dirname,'..'),sourcefile:'meeting-runtime-entry.mjs'},bundle:true,format:'esm',platform:'browser',write:false}).outputFiles[0].text;
 const options={modules:true,compatibilityDate:'2026-08-07',script,d1Databases:['BOOKING_DB'],bindings:{SESSION_SECRET:'runtime-test-signing-key-12345678901234567890'}};
 const mf=new Miniflare(convertV4MiniflareOptions?convertV4MiniflareOptions(options):options);
 try{const result=await(await mf.dispatchFetch('http://localhost/')).json();assert.equal(result.synced,true);assert.equal(result.count,1);assert.equal(result.changed,'confirmed');assert.equal(result.custom,'confirmed');assert.equal(result.customStart,'2030-02-20T19:17:00.000Z');assert(result.history.includes('rescheduled'));assert.equal(result.quick,'confirmed');assert.equal(result.quickLink,true);assert.equal(result.noInvitation,true);assert.equal(result.privateCapacity,1);assert.equal(result.writes,3);assert.equal(result.redirectStatus,302);assert.equal(result.target,'https://teams.microsoft.com/l/meetup-join/runtime?key=test');}finally{await mf.dispose();}
});
