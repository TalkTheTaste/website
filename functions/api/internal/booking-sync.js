import {processConsultationIntegrations} from '../../../lib/consultation-crm.mjs';
import {syncCalendar} from '../../../lib/booking-calendar.mjs';
export async function onRequestPost({request,env}){
 const secret=env.BOOKING_SYNC_SECRET;
 if(typeof secret!=='string'||secret.length<32)return new Response('Unavailable',{status:503});
 const provided=request.headers.get('Authorization')||'';
 const a=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(provided))),b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('Bearer '+secret)));
 let difference=0;for(let i=0;i<a.length;i++)difference|=a[i]^b[i];
 if(difference)return new Response('Unauthorized',{status:401});
 const result=await syncCalendar(env,{notify:true});
 try{await processConsultationIntegrations(env);}catch{console.error("consultation_integrations_unavailable");}
 return new Response(JSON.stringify(result),{status:result.ok?200:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
}
