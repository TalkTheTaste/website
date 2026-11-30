import {BookingGraph} from './booking-api.mjs';
import {initMeetingStore,digest} from './meeting-store.mjs';

export function safeTeamsURL(value){
 try{const u=new URL(value);const host=u.hostname.toLowerCase();return u.protocol==='https:'&&!u.username&&!u.password&&(host==='teams.microsoft.com'||host==='teams.live.com'||host==='teams.cloud.microsoft'||host==='teams.microsoft.us'||host.endsWith('.teams.microsoft.us'))?u.href:null;}catch{return null;}
}
export async function brandedMeetingURL(db,a,now=Date.now()){
 const target=safeTeamsURL(a.joinWebUrl||a.anonymousJoinWebUrl);if(!target||!a.id)return null;
 await initMeetingStore(db);
 const existing=await db.prepare('SELECT token FROM booking_meeting_urls WHERE appointment_id=? AND target=? ORDER BY created LIMIT 1').bind(a.id,target).first();
 if(existing)return 'https://talkthetaste.com/meeting/'+existing.token;
 // The full URL, including Microsoft's access parameters, determines the private code.
 // A numeric meeting ID alone must not expose a passcode-protected join URL.
 const token=(await digest(a.id+'\n'+target)).slice(0,48);
 await db.prepare('INSERT OR IGNORE INTO booking_meeting_urls (token,appointment_id,target,created) VALUES (?,?,?,?)').bind(token,a.id,target,now).run();
 return 'https://talkthetaste.com/meeting/'+token;
}
export function meetingInvitation({service,start,end,brandedUrl,access={}}){
 if(!brandedUrl)return null;
 const date=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dubai',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date(start));
 const time=value=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dubai',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(value));
 return ['You have been invited to a meeting with TalkTheTaste.','',service||'Marketing consultation',`Date: ${date}`,`Time: ${time(start)} – ${time(end)} (Dubai, UAE · GMT+04:00)`,'',`Join meeting: ${brandedUrl}`,'','This meeting will be held on Microsoft Teams. Open the link to join using the Teams app or your browser.',access.joinMeetingId&&`Meeting ID: ${access.joinMeetingId}`,access.passcode&&`Passcode: ${access.passcode}`,'','To request a change, reply to this invitation or use Manage booking in your confirmation email.'].filter(value=>value!==false&&value!==undefined&&value!==null).join('\n');
}
const unavailable=status=>new Response('This meeting link is unavailable. Please contact TalkTheTaste for the latest invitation.',{status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'}});
export async function redirectMeeting(request,env,{graph=new BookingGraph(env)}={}){
 if(!['GET','HEAD'].includes(request.method))return unavailable(405);
 const token=new URL(request.url).pathname.replace(/^\/meeting\//,'').replace(/\/$/,'');
 if(!/^[a-f0-9]{48}$/.test(token)||!env.BOOKING_DB)return unavailable(404);
 try{
  await initMeetingStore(env.BOOKING_DB);
  const row=await env.BOOKING_DB.prepare('SELECT appointment_id,target FROM booking_meeting_urls WHERE token=?').bind(token).first();if(!row)return unavailable(404);
  const audit=await env.BOOKING_DB.prepare('SELECT state FROM booking_cancellations WHERE appointment_id=?').bind(row.appointment_id).first();if(['cancelled','sending','uncertain'].includes(audit?.state))return unavailable(410);
  const known=await env.BOOKING_DB.prepare('SELECT state FROM booking_calendar WHERE appointment_id=?').bind(row.appointment_id).first();if(known?.state==='missing')return unavailable(503);if(known&&known.state!=='active')return unavailable(410);
  let a;try{a=await graph.call('/appointments/'+encodeURIComponent(row.appointment_id));}catch(error){return unavailable(error.graphStatus===404?410:503);}
  const target=safeTeamsURL(a.joinWebUrl||a.anonymousJoinWebUrl);
  if(!target||target!==row.target)return unavailable(410);
  return new Response(null,{status:302,headers:{Location:target,'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'}});
 }catch{return unavailable(503);}
}
