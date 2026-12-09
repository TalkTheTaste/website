(function(){
 'use strict';
 if(window.TTTAttribution||/^\/(admin|api\/|ttt-client-intake)/.test(location.pathname))return;
 const key='ttt_attribution_v1',maxAge=90*86400000;
 const allowed=()=>window.TTTMeta?.allowed()===true;
 let memory=null,reported=false,capturedUrl=null;
 const withdrawalsKey="ttt_booking_marketing_tokens_v1";
 const clean=v=>typeof v==='string'?v.trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,200):'';
 const cookie=name=>document.cookie.split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';
 function read(){try{const value=JSON.parse(localStorage.getItem(key));return value?.version===1&&Date.now()-Date.parse(value.firstTouch?.at)<maxAge?value:null;}catch{return null;}}
 function capture(){
  if(!allowed()){memory=null;try{localStorage.removeItem(key);sessionStorage.removeItem(key+'_session');}catch{}return null;}
  if(capturedUrl===location.href&&memory){for(const name of ['fbp','fbc']){const value=cookie('_'+name);if(value)memory[name]=value;}return memory;}capturedUrl=location.href;
  const params=new URLSearchParams(location.search),now=new Date().toISOString();
  const pick=(...keys)=>{for(const name of keys){const v=clean(params.get(name));if(v&&!/\{\{|\}\}/.test(v))return v;}return '';};
  const previous=read();let referrer='';try{referrer=new URL(document.referrer).hostname;}catch{}
  const internal=referrer===location.hostname||/(^|\.)talkthetaste\.com$/.test(referrer);
  const touch={source:pick('utm_source'),medium:pick('utm_medium'),campaign:pick('utm_campaign'),content:pick('utm_content'),term:pick('utm_term'),campaignId:pick('campaign_id','campaignid','utm_id'),campaignName:pick('campaign_name'),adsetId:pick('adset_id','ad_set_id'),adsetName:pick('adset_name','ad_set_name'),adId:pick('ad_id','adid'),adName:pick('ad_name'),platform:pick('platform','site_source_name'),placement:pick('placement'),landingPage:location.pathname,referrer:internal?'':referrer,at:now};
  const explicit=Boolean(touch.source||touch.medium||touch.campaignId||touch.adId);
  if(!touch.source&&pick('gclid','gbraid','wbraid')){touch.source='google';touch.medium='cpc';}
  if(!touch.source&&pick('fbclid'))touch.source='meta'; // A click ID alone cannot identify Instagram versus Facebook or prove paid delivery.
  if(!touch.source&&referrer&&!internal){if(/(^|\.)(google\.[a-z.]+|bing\.com|search\.yahoo\.com|duckduckgo\.com)$/.test(referrer)){touch.source=referrer;touch.medium='organic';}else{touch.source=referrer;touch.medium='referral';}}
  if(!touch.source&&!internal){touch.source='direct';touch.medium='none';}
  memory=previous||{version:1,firstTouch:touch};
  if((explicit||!internal)&&touch.source!=='direct'&&touch.source)memory.latestTouch=touch;
  memory.latestTouch ||= memory.firstTouch;
  const decision=Number(cookie('ttt_meta_decided_at'));memory.consent={marketing:true,...(Number.isFinite(decision)&&decision>0?{decidedAt:new Date(decision).toISOString()}:{})};
  for(const name of ['fbclid','gclid','gbraid','wbraid','li_fat_id']){const value=pick(name);if(value)memory[name]=value;}
  for(const name of ['fbp','fbc']){const value=cookie('_'+name);if(value)memory[name]=value;}
  try{let session=JSON.parse(sessionStorage.getItem(key+'_session')||'null');if(!session||Date.now()-session.at>30*60000)session={id:crypto.randomUUID(),at:Date.now()};session.at=Date.now();sessionStorage.setItem(key+'_session',JSON.stringify(session));memory.sessionId=session.id;localStorage.setItem(key,JSON.stringify(memory));}catch{memory.sessionId ||= crypto.randomUUID();}
  let visitKey=memory.sessionId+':'+JSON.stringify(Object.fromEntries(Object.entries(memory.latestTouch||{}).filter(([key])=>!['at','landingPage','referrer'].includes(key))));let previousVisit='';try{previousVisit=sessionStorage.getItem(key+'_reported')||'';}catch{}
  if(!reported&&visitKey!==previousVisit){reported=true;try{sessionStorage.setItem(key+'_reported',visitKey);}catch{}fetch('/api/booking/attribution',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({meta:window.TTTMeta.bookingContext(),attribution:memory}),keepalive:true}).then(r=>{if(!r.ok)throw Error('Visitor report unavailable');}).catch(()=>{try{if(sessionStorage.getItem(key+'_reported')===visitKey)sessionStorage.removeItem(key+'_reported');}catch{}});}
  return memory;
 }
 window.TTTAttribution={context:()=>allowed()?(capture()||undefined):undefined};
 function savedWithdrawals(){try{return JSON.parse(localStorage.getItem(withdrawalsKey)||'[]').filter(v=>v&&Date.now()-v.at<14*86400000).slice(-5);}catch{return [];}}
 function withdraw(){for(const item of savedWithdrawals())fetch('/api/booking/marketing-withdrawal',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({reference:item.reference,token:item.token}),keepalive:true}).then(r=>{if(r.ok)try{localStorage.setItem(withdrawalsKey,JSON.stringify(savedWithdrawals().filter(v=>v.reference!==item.reference)));}catch{}}).catch(()=>{});}
 window.addEventListener('ttt:booking-started',event=>{const {reference,token}=event.detail||{};if(!/^[a-f0-9-]{36}$/i.test(reference||'')||!/^[a-f0-9]{64}$/.test(token||''))return;try{localStorage.setItem(withdrawalsKey,JSON.stringify([...savedWithdrawals().filter(v=>v.reference!==reference),{reference,token,at:Date.now()}].slice(-5)));}catch{}});
 window.addEventListener('ttt:marketing-consent',()=>{if(allowed())capture();else{capture();reported=false;withdraw();}});
 window.addEventListener('storage',event=>{if(event.key===key&&!allowed()){memory=null;withdraw();}});
 window.addEventListener('pageshow',event=>{if(event.persisted)capture();});
 capture();if(!allowed())withdraw();
})();
