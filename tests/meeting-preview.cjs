// A functional, isolated review calendar. No Microsoft or WhatsApp requests leave this preview.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'ttt-meetings-preview-'));
for(const file of ['projects.json','posts.json'])fs.copyFileSync(path.join(root,'data',file),path.join(data,file));
Object.assign(process.env,{DATA_DIR:data,PORT:process.env.PORT||'4500',LOCAL_PREVIEW:'1',LOCAL_ADMIN_PASSWORD:process.env.LOCAL_ADMIN_PASSWORD||'admin2026',SESSION_SECRET:crypto.randomBytes(32).toString('hex'),MS_CLIENT_ID:'local-preview',MS_CLIENT_SECRET:'local-preview-only',MS_TENANT_ID:'local-preview',BOOKING_SERVICE_ID:'preview-consultation'});
for(const key of ['CALLMEBOT_PHONE','CALLMEBOT_APIKEY','BOOKINGS_CLIENT_ID','BOOKINGS_CLIENT_SECRET','BOOKINGS_TENANT_ID'])delete process.env[key];
const hours=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].map(day=>({day,timeSlots:[{startTime:'09:00:00',endTime:'18:00:00'}]}));
const business={isPublished:true,displayName:'TalkTheTaste · Local demo calendar',businessHours:hours,schedulingPolicy:{timeSlotInterval:'PT30M',minimumLeadTime:'PT1H',maximumAdvance:'P30D'}};
const service={id:'preview-consultation',displayName:'Free Marketing Consultation',defaultDuration:'PT30M',maximumAttendeesCount:1,defaultPrice:0,staffMemberIds:['preview-staff'],isLocationOnline:true,isHiddenFromCustomers:false,customQuestions:[{questionId:'goal',isRequired:true}]};
const staff=[{id:'preview-staff',displayName:'Preview Host',emailAddress:'host@example.invalid',useBusinessHours:true}],questions=[{id:'goal',displayName:'What would you like to achieve?',answerInputType:'text',answerOptions:[]}],meetings=new Map(),customers=[];
const start=new Date(Date.now()+2*86400000);start.setUTCHours(8,0,0,0);
const seed={id:'preview-external-meeting',serviceId:service.id,serviceName:service.displayName,staffMemberIds:['preview-staff'],maximumAttendeesCount:1,filledAttendeesCount:1,startDateTime:{dateTime:start.toISOString(),timeZone:'UTC'},endDateTime:{dateTime:new Date(+start+1800000).toISOString(),timeZone:'UTC'},joinWebUrl:'https://teams.microsoft.com/l/meetup-join/local-preview-only',createdDateTime:new Date().toISOString(),lastUpdatedDateTime:new Date().toISOString(),customers:[{customerId:'preview-guest',name:'Preview Guest · sample data',emailAddress:'preview@example.invalid',phone:'+971529972923',notes:'Business: Local preview only\nThis is sample data. Changes here do not affect Microsoft Bookings.',customQuestionAnswers:[{questionId:'goal',question:'What would you like to achieve?',answer:'Test the meeting tools'}]}]};
meetings.set(seed.id,seed);customers.push({id:'preview-guest',emailAddress:'preview@example.invalid'});
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
globalThis.fetch=async(input,options={})=>{
 const url=new URL(input instanceof Request?input.url:String(input));
 if(url.hostname==='login.microsoftonline.com')return json({access_token:'preview.'+Buffer.from(JSON.stringify({roles:['Bookings.Read.All','Bookings.ReadWrite.All','BookingsAppointment.ReadWrite.All']})).toString('base64url')+'.signature',expires_in:3600});
 if(url.hostname!=='graph.microsoft.com')throw Error('External requests are disabled in the meeting preview.');
 const tail=decodeURIComponent(url.pathname).split('/bookingBusinesses/')[1]||'';const endpoint=tail.includes('/')?tail.slice(tail.indexOf('/')):'';const method=options.method||'GET',body=options.body?JSON.parse(options.body):{};
 if(endpoint===''||endpoint===tail)return json(business);
 if(endpoint==='/services/'+service.id)return json(service);
 if(endpoint==='/services')return json({value:[service]});
 if(endpoint==='/staffMembers')return json({value:staff});
 if(endpoint==='/customQuestions')return json({value:questions});
 if(endpoint==='/getStaffAvailability')return json({staffAvailabilityItem:[{staffId:'preview-staff',availabilityItems:[{status:'Available',startDateTime:{dateTime:new Date(Date.now()-86400000).toISOString()},endDateTime:{dateTime:new Date(Date.now()+35*86400000).toISOString()}},...[...meetings.values()].map(a=>({status:'Busy',startDateTime:a.startDateTime,endDateTime:a.endDateTime}))]}]});
 if(endpoint==='/customers'){if(method==='POST'){const customer={id:crypto.randomUUID(),...body};customers.push(customer);return json(customer,201);}return json({value:customers});}
 if(endpoint==='/appointments'&&method==='POST'){const id=crypto.randomUUID(),a={...body,customers:(body.customers||[]).map(c=>({...c,customerId:c.customerId||crypto.randomUUID()})),id,createdDateTime:new Date().toISOString(),lastUpdatedDateTime:new Date().toISOString(),joinWebUrl:'https://teams.microsoft.com/l/meetup-join/local-preview-'+id};meetings.set(id,a);return json(a,201);}
 if(endpoint==='/appointments'||endpoint==='/calendarView')return json({value:[...meetings.values()]});
 if(endpoint.startsWith('/appointments/')){const id=endpoint.slice('/appointments/'.length).replace(/\/cancel$/,'');const a=meetings.get(id);if(!a)return json({error:{code:'NotFound'}},404);if(endpoint.endsWith('/cancel')){meetings.delete(id);return new Response(null,{status:204});}if(method==='PATCH'){meetings.set(id,{...a,...body,lastUpdatedDateTime:new Date().toISOString()});return new Response(null,{status:204});}return json(a);}
 return json({error:{code:'PreviewEndpointMissing'}},404);
};
process.on('exit',()=>fs.rmSync(data,{recursive:true,force:true}));
console.log('Meeting preview uses sample data only. Microsoft and WhatsApp are disconnected.');
require('../server.js');
