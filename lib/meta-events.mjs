export const META_MAX_ATTEMPTS=12;
export const META_DATASET_ID = '4512104002403990';
export const META_CONSENT_VERSION = '1';
export const scheduleEventId = reference => /^[a-z0-9_-]{8,100}$/i.test(reference || '') ? 'schedule-' + reference : '';
const defaults = ['talkthetaste.com','www.talkthetaste.com'];
export function metaConfiguration(env = {}) {
    const id = String(env.META_DATASET_ID || META_DATASET_ID).trim();
    const token = env.META_ACCESS_TOKEN || env.META_CAPI_ACCESS_TOKEN || '';
    const allowedHosts = String(env.META_ALLOWED_HOSTS || defaults.join(',')).split(/[\s,]+/).map(s=>s.toLowerCase()).filter(Boolean);
    return {datasetId:META_DATASET_ID, datasetSettingPresent:Boolean(env.META_DATASET_ID), configuredDatasetMatches:id===META_DATASET_ID, tokenConfigured:typeof token==='string'&&token.length>20,
        allowedHosts, graphVersion:'v26.0', testCodeConfigured:Boolean(env.META_TEST_EVENT_CODE || env.FB_TEST_EVENT_CODE || env.TEST_EVENT_CODE)};
}
export async function digest(value) {
    const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
    return [...new Uint8Array(bytes)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
function cookie(request,name) {
    return (request.headers.get('Cookie') || '').split(';').map(part=>part.trim()).find(part=>part.startsWith(name+'='))?.slice(name.length+1) || '';
}
export async function bookingMarketing(request,body,input,env,options={}) {
    const value = body.meta;
    if (!value || value.marketingConsent!==true || value.consentVersion!==META_CONSENT_VERSION || cookie(request,'ttt_meta_consent')!=='granted.v1') return null;
    if (request.headers.get('Sec-GPC')==='1' || request.headers.get('DNT')==='1') return null;
    const url = new URL(request.url),config=metaConfiguration(env);
    if (!config.allowedHosts.includes(url.hostname)) return null;
    const userData = {em:[await digest(input.email.trim().toLowerCase())],ph:[await digest(input.phone.replace(/\D/g,''))]};
    const agent=String(request.headers.get('User-Agent')||'').slice(0,512);
    const ip=request.headers.get('CF-Connecting-IP')||options.ip;
    if(agent)userData.client_user_agent=agent;
    if(typeof ip==='string'&&/^[a-f0-9:.]{3,64}$/i.test(ip))userData.client_ip_address=ip;
    for(const name of ['fbp','fbc'])if(typeof value[name]==='string'&&/^fb\.\d\.\d{10,16}\.[a-z0-9_.-]{1,500}$/i.test(value[name]))userData[name]=value[name];
    return {consented:true,consentVersion:META_CONSENT_VERSION,recordedAt:new Date((options.now||Date.now)()).toISOString(),sourceUrl:url.origin+'/book-consultation',userData};
}
export async function sendMetaEvent(env,event,{testEventCode,request=globalThis.fetch.bind(globalThis)}={}) {
    const config=metaConfiguration(env);
    if(!config.configuredDatasetMatches||!config.tokenConfigured){const reason=config.configuredDatasetMatches?'not_configured':'dataset_mismatch';console.info('meta_capi_skipped',{reason,eventName:event.event_name,test:Boolean(testEventCode)});return {ok:false,reason};}
    const body={data:[event]};
    // The test code is request-scoped only. Environment test codes never tag real bookings.
    if(testEventCode){if(!/^TEST[A-Z0-9]{4,32}$/.test(testEventCode))return {ok:false,reason:'invalid_test_code'};body.test_event_code=testEventCode;}
    try {
        const response=await request(`https://graph.facebook.com/${config.graphVersion}/${config.datasetId}/events`,{
            method:'POST',headers:{Authorization:'Bearer '+(env.META_ACCESS_TOKEN||env.META_CAPI_ACCESS_TOKEN),'Content-Type':'application/json'},
            body:JSON.stringify(body),signal:AbortSignal.timeout(8000),redirect:'manual',
        });
        const data=await response.json().catch(()=>({}));
        const rawTrace=data.fbtrace_id||data.error?.fbtrace_id;
        const result={ok:response.ok&&Number(data.events_received)===1,status:response.status,eventsReceived:Number(data.events_received)||0,
            errorCode:Number(data.error?.code)||null,errorSubcode:Number(data.error?.error_subcode)||null,
            errorType:['OAuthException','GraphMethodException','FacebookApiException','TransientException','APIException'].includes(data.error?.type)?data.error.type:null,
            traceId:typeof rawTrace==='string'&&/^[a-z0-9_-]{1,100}$/i.test(rawTrace)&&!rawTrace.includes(env.META_ACCESS_TOKEN||env.META_CAPI_ACCESS_TOKEN||'never-a-trace-secret')?rawTrace:null};
        console.info('meta_capi_response',{eventName:event.event_name,test:Boolean(testEventCode),...result});
        return result;
    } catch {
        console.error('meta_capi_unavailable',{eventName:event.event_name,test:Boolean(testEventCode)});
        return {ok:false,reason:'network_unavailable'};
    }
}
const schema=`CREATE TABLE IF NOT EXISTS meta_event_delivery (event_id TEXT PRIMARY KEY,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,updated INTEGER NOT NULL,http_status INTEGER,error_code INTEGER,error_subcode INTEGER,events_received INTEGER NOT NULL DEFAULT 0);`;
export async function deliverConfirmedSchedule(db,reference,env,options={}) {
    // Marketing is isolated: it cannot turn a confirmed booking into an error or alter CRM/WhatsApp delivery.
    const configuration=metaConfiguration(env);
    if(!configuration.tokenConfigured||!configuration.configuredDatasetMatches||!db)return;
    try {
        const row=await db.prepare('SELECT a.state,a.created,a.result,c.details FROM booking_attempts a JOIN booking_contacts c ON c.id=a.id WHERE a.id=?').bind(reference).first();
        if(!row||!['confirmed','cancelled'].includes(row.state))return;
        if(row.state==='cancelled'&&!JSON.parse(row.result||'{}').metaConfirmedAt)return;
        const contact=JSON.parse(row.details||'{}'),marketing=contact.marketing;
        if(contact.source==='admin'||marketing?.consented!==true||marketing.consentVersion!==META_CONSENT_VERSION)return;
        const eventId=scheduleEventId(reference);if(!eventId)return;
        const now=(options.now||Date.now)();
        const confirmed=JSON.parse(row.result||'{}');
        const eventTime=confirmed.metaConfirmedAt||Math.floor(row.created/1000);
        await db.exec(schema);
        // Meta only deduplicates a browser/server pair received within 48 hours.
        // Stop at 47 hours to leave headroom rather than backfilling stale conversions.
        if(now-eventTime*1000>47*3600000||eventTime*1000>now+60000){
            await db.prepare("INSERT OR IGNORE INTO meta_event_delivery(event_id,state,updated) VALUES (?,'expired',?)").bind(eventId,now).run();
            await db.prepare("UPDATE meta_event_delivery SET state='expired',updated=? WHERE event_id=? AND state!='sent'").bind(now,eventId).run();
            return;
        }
        await db.prepare("INSERT OR IGNORE INTO meta_event_delivery(event_id,state,updated) VALUES (?,'pending',0)").bind(eventId).run();
        const previous=await db.prepare('SELECT state,attempts,updated,error_code FROM meta_event_delivery WHERE event_id=?').bind(eventId).first();
        if(previous?.state==='failed'&&(previous.error_code===100||previous.attempts>=META_MAX_ATTEMPTS||now-previous.updated<Math.min(21600000,60000*2**Math.max(0,previous.attempts-1))))return;
        const claim=await db.prepare("UPDATE meta_event_delivery SET state='sending',attempts=attempts+1,updated=? WHERE event_id=? AND attempts<12 AND ((state IN ('pending','failed') AND updated<?) OR (state='sending' AND updated<?))").bind(now,eventId,now-30000,now-60000).run();
        if(claim.meta.changes!==1)return;
        const result=await sendMetaEvent(env,{event_name:'Schedule',event_time:eventTime,event_id:eventId,action_source:'website',event_source_url:marketing.sourceUrl,user_data:marketing.userData,custom_data:{value:1,currency:'AED'}},{request:options.metaFetch||globalThis.fetch.bind(globalThis)});
        await db.prepare('UPDATE meta_event_delivery SET state=?,http_status=?,error_code=?,error_subcode=?,events_received=?,updated=? WHERE event_id=?').bind(result.ok?'sent':'failed',result.status||null,result.errorCode||null,result.errorSubcode||null,result.eventsReceived||0,now,eventId).run();
    } catch { console.error('meta_schedule_delivery_unavailable'); }
}
export async function metaDiagnostics(request,env,options={}) {
    const config=metaConfiguration(env);
    if(request.method==='GET'){
        let deliveries=[];
        try{await env.BOOKING_DB.exec(schema);deliveries=(await env.BOOKING_DB.prepare('SELECT state,http_status,error_code,error_subcode,events_received,count(*) AS count FROM meta_event_delivery GROUP BY state,http_status,error_code,error_subcode,events_received').all()).results;}catch{}
        return Response.json({...config,deliveries},{headers:{'Cache-Control':'no-store'}});
    }
    if(Number(request.headers.get('Content-Length'))>2048)return Response.json({error:'Invalid test request'},{status:413});
    const body=await request.json().catch(()=>({}));
    if(!/^TEST[A-Z0-9]{4,32}$/.test(body.testEventCode||''))return Response.json({error:'Supply a valid test event code.'},{status:400});
    const eventId='diagnostic-'+crypto.randomUUID();
    const result=await sendMetaEvent(env,{event_name:'PageView',event_time:Math.floor(Date.now()/1000),event_id:eventId,action_source:'website',event_source_url:'https://talkthetaste.com/',user_data:{external_id:[await digest(eventId)],client_user_agent:'TalkTheTaste authorised integration diagnostic'}},{testEventCode:body.testEventCode,request:options.metaFetch||globalThis.fetch.bind(globalThis)});
    if(result.ok)try{const {initConsultationStore}=await import('./consultation-schema.mjs');await initConsultationStore(env.BOOKING_DB);const receipt={eventName:'PageView',testOnly:true,checkedAt:new Date().toISOString(),...result};await env.BOOKING_DB.prepare("INSERT INTO advertising_report_cache(id,details,updated) VALUES ('meta-last-test-receipt',?,?) ON CONFLICT(id) DO UPDATE SET details=excluded.details,updated=excluded.updated").bind(JSON.stringify(receipt),Date.now()).run();}catch{}
    return Response.json({...result,eventId,testOnly:true},{status:result.ok?200:503,headers:{'Cache-Control':'no-store'}});
}
export async function retryMetaDeliveries(env,options={}) {
    const config=metaConfiguration(env);
    if(!config.configuredDatasetMatches||!config.tokenConfigured)return Response.json({ok:false,reason:config.configuredDatasetMatches?'not_configured':'dataset_mismatch'},{status:503});
    const db=env.BOOKING_DB;
    if(!db)return Response.json({ok:false,reason:'storage_unavailable'},{status:503});
    await db.exec(schema);
    const now=(options.now||Date.now)();
    if(options.manual===true)await db.prepare("UPDATE meta_event_delivery SET state='pending',attempts=0,updated=0 WHERE state='failed' AND event_id IN (SELECT 'schedule-'||id FROM booking_attempts WHERE created>=?)").bind(now-47*3600000).run();
    const rows=await db.prepare("SELECT event_id FROM meta_event_delivery WHERE state IN ('pending','failed','sending') AND attempts<12 AND NOT(state='failed' AND COALESCE(error_code,0)=100) AND updated<?-(CASE WHEN state='failed' THEN MIN(21600000,(60000 << MAX(0,attempts-1))) ELSE 60000 END) ORDER BY updated LIMIT 20").bind(now).all();
    const missing=await db.prepare("SELECT a.id FROM booking_attempts a JOIN booking_contacts c ON c.id=a.id WHERE a.state IN ('confirmed','cancelled') AND a.created>=? AND json_extract(c.details,'$.marketing.consented')=1 AND NOT EXISTS (SELECT 1 FROM meta_event_delivery m WHERE m.event_id='schedule-'||a.id) LIMIT 20").bind(now-47*3600000).all();
    for(const row of missing.results)await deliverConfirmedSchedule(db,row.id,env,options);
    for(const row of rows.results)await deliverConfirmedSchedule(db,row.event_id.replace(/^schedule-/,''),env,options);
    return Response.json({ok:true,attempted:rows.results.length},{headers:{'Cache-Control':'no-store'}});
}
