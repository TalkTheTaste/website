// Shared, bounded attribution contract. These are observed campaign claims, never inferred ad identities.
const text=value=>typeof value==='string'?value.trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,200):'';
const names=['source','medium','campaign','content','term','campaignId','campaignName','adsetId','adsetName','adId','adName','platform','placement'];
const ids=['fbclid','gclid','gbraid','wbraid','li_fat_id','fbp','fbc'];
const iso=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const path=value=>{try{return new URL(value,'https://talkthetaste.com').pathname.slice(0,500);}catch{return '';}};
const host=value=>{try{return new URL(value.includes('://')?value:'https://'+value).hostname.toLowerCase().slice(0,200);}catch{return '';}};
export function cleanTouch(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const out={};for(const key of names){const value=text(raw[key]);if(value&&!/\{\{|\}\}/.test(value))out[key]=value;}
 if(raw.landingPage)out.landingPage=path(raw.landingPage);
 if(raw.referrer)out.referrer=host(raw.referrer);
 if(iso(raw.at))out.at=iso(raw.at);
 return Object.keys(out).length?out:null;
}
export function attributionConsent(request,body){return body?.meta?.marketingConsent===true&&body.meta.consentVersion==='1'&&/(?:^|;\s*)ttt_meta_consent=granted\.v1(?:;|$)/.test(request.headers.get('Cookie')||'')&&request.headers.get('DNT')!=='1'&&request.headers.get('Sec-GPC')!=='1';}
export function sanitizeAttribution(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const firstTouch=cleanTouch(raw.firstTouch),latestTouch=cleanTouch(raw.lastNonDirectTouch||raw.latestTouch);
 if(!firstTouch&&!latestTouch)return null;
 const decision=iso(raw.consent?.decidedAt);
 const out={version:1,consent:{marketing:true,...(decision&&Date.parse(decision)<=Date.now()+60000?{decidedAt:decision}:{})},firstTouch,latestTouch};
 for(const key of ids){const value=typeof raw[key]==='string'?raw[key].trim():'';if(value&&/^[a-z0-9_.-]{1,500}$/i.test(value))out[key]=value;}
 if(/^[a-z0-9_-]{8,64}$/i.test(raw.sessionId||''))out.sessionId=raw.sessionId;
 return out;
}
export function attributionSummary(attribution){
 const first=cleanTouch(attribution?.firstTouch),latest=cleanTouch(attribution?.latestTouch||attribution?.lastNonDirectTouch),t=latest||first||{};
 const source=text(t.source).toLowerCase(),medium=text(t.medium).toLowerCase();
 const paid=/^(?:cpc|ppc|paid|paid_social|paid-social|paid_search|paid-search|display|retargeting|remarketing|cpm|social_paid)$/.test(medium);
 let label='Unknown Source',platform=text(t.platform),channel='unknown';
 const platformNames={ig:'Instagram',instagram:'Instagram',fb:'Facebook',facebook:'Facebook',meta:'Meta',google:'Google',linkedin:'LinkedIn',msg:'Messenger',messenger:'Messenger',an:'Audience Network',audience_network:'Audience Network',th:'Threads',threads:'Threads'};platform=platformNames[platform.toLowerCase()]||platform;
 if(['direct','(direct)'].includes(source)){label='Direct';channel='direct';}
 else if(medium==='organic'||medium==='organic_search'){label='Organic Search';channel='organic';}
 else if(['email','newsletter'].includes(medium)){label='Email';channel='email';}
 else if(source){const known={instagram:'Instagram',ig:'Instagram',facebook:'Facebook',fb:'Facebook',meta:'Meta',google:'Google',bing:'Bing',linkedin:'LinkedIn',tiktok:'TikTok',youtube:'YouTube'};label=known[source]||text(t.source);platform ||= known[source]||'';if(paid){label+=' Ads';channel='paid';}else if(medium==='referral'){label='Referral · '+label;channel='referral';}else channel='other';}
 else if(t.referrer&&!/(^|\.)talkthetaste\.com$/.test(t.referrer)){if(/(^|\.)(google\.[a-z.]+|bing\.com|search\.yahoo\.com|duckduckgo\.com)$/.test(t.referrer)){label='Organic Search';channel='organic';}else{label='Referral · '+t.referrer;channel='referral';}}
 return {source:label,channel,platform,paid,campaignName:text(t.campaignName||t.campaign),campaignId:text(t.campaignId),adsetName:text(t.adsetName),adsetId:text(t.adsetId),adName:text(t.adName),adId:text(t.adId),placement:text(t.placement),utm:{source:text(t.source),medium:text(t.medium),campaign:text(t.campaign),content:text(t.content),term:text(t.term)},firstTouch:first,latestTouch:latest};
}
