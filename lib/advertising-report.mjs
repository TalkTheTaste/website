import {spendRecords,resolveExpenditure,recordMatches,platformName} from './advertising-spend.mjs';
import {effectiveWorkflow} from './crm-readback.mjs';
import {initConsultationStore} from './consultation-schema.mjs';
import {attributionSummary} from './booking-attribution.mjs';
const numeric=value=>value!=null&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;
const clean=value=>typeof value==='string'?value.replace(/[\u0000-\u001f]/g,'').slice(0,200):'';
export function reportRange(url,now=Date.now()){
 const today=new Date(now+4*3600000).toISOString().slice(0,10),shift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 const preset=url.searchParams.get('range')||'last30';let since=today,until=today;
 if(preset==='yesterday')since=until=shift(today,-1);
 else if(preset==='last7')since=shift(today,-6);
 else if(preset==='last30')since=shift(today,-29);
 else if(preset==='thismonth')since=today.slice(0,8)+'01';
 else if(preset==='lastmonth'){until=shift(today.slice(0,8)+'01',-1);since=until.slice(0,8)+'01';}
 else if(preset==='custom'){since=url.searchParams.get('since');until=url.searchParams.get('until');}
 else if(preset!=='today')throw Object.assign(Error('Choose a valid report range.'),{status:400});
 const valid=day=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day+'T00:00:00Z'))&&new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;
 if(!valid(since)||!valid(until)||until<since||Date.parse(until)-Date.parse(since)>366*86400000)throw Object.assign(Error('Choose a date range of up to one year.'),{status:400});
 return {since,until,start:Date.parse(since+'T00:00:00+04:00'),end:Date.parse(shift(until,1)+'T00:00:00+04:00'),timeZone:'Asia/Dubai'};
}
export function marketingConfiguration(env){return {configured:Boolean(env.META_MARKETING_ACCESS_TOKEN&&/^(?:act_)?\d+$/.test(env.META_AD_ACCOUNT_ID||'')),authorization:'Separate ads_read access token; CAPI token is never reused.'};}
export async function marketingInsights(db,env,range,{request=fetch,now=Date.now(),refresh=false}={}){
 const config=marketingConfiguration(env);if(!config.configured)return {available:false,reason:'not_configured',rows:[],currency:null};
 const key='meta:'+await (await import('./meta-events.mjs')).digest(env.META_AD_ACCOUNT_ID+':'+range.since+':'+range.until);
 const cached=await db.prepare('SELECT details,updated FROM advertising_report_cache WHERE id=?').bind(key).first();if(!refresh&&cached&&now-cached.updated<600000)return JSON.parse(cached.details);
 const account='act_'+env.META_AD_ACCOUNT_ID.replace(/^act_/,'');
 let cursor='';const rows=[];let providerDate=null;
 try{
  for(let page=0;page<20;page++){
   const params=new URLSearchParams({fields:'campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,actions,account_currency,date_start,date_stop',level:'ad',breakdowns:'publisher_platform,platform_position',time_range:JSON.stringify({since:range.since,until:range.until}),limit:'100',time_increment:'1',...(cursor?{after:cursor}:{})});
   const response=await request('https://graph.facebook.com/v26.0/'+account+'/insights?'+params,{headers:{Authorization:'Bearer '+env.META_MARKETING_ACCESS_TOKEN},redirect:'manual',signal:AbortSignal.timeout(10000)});
   const data=await response.json().catch(()=>({}));if(!response.ok||!Array.isArray(data.data))return {available:false,reason:'provider_error',httpStatus:response.status,errorCode:Number(data.error?.code)||null,rows:[],currency:null};
   providerDate ||= response.headers.get('date');
   for(const r of data.data)rows.push({start:clean(r.date_start)||range.since,end:clean(r.date_stop)||range.until,account:String(env.META_AD_ACCOUNT_ID).replace(/^act_/,''),source:'api',campaignId:clean(r.campaign_id),campaignName:clean(r.campaign_name),adsetId:clean(r.adset_id),adsetName:clean(r.adset_name),adId:clean(r.ad_id),adName:clean(r.ad_name),platform:clean(r.publisher_platform),placement:clean(r.platform_position),spend:numeric(r.spend),impressions:numeric(r.impressions),clicks:numeric(r.clicks),currency:clean(r.account_currency),metaReportedSchedules:numeric((r.actions||[]).find(a=>['offsite_conversion.fb_pixel_schedule','schedule'].includes(a.action_type))?.value)});
   if(!data.paging?.next){cursor='';break;}cursor=data.paging?.cursors?.after;if(!cursor)return {available:false,reason:'incomplete_response',rows:[],currency:null};
  }
  if(cursor)return {available:false,reason:'report_too_large',rows:[],currency:null};
  const currencies=[...new Set(rows.map(r=>r.currency).filter(Boolean))];const result={available:true,rows,currency:currencies.length===1?currencies[0]:null,updatedAt:new Date(now).toISOString(),providerDate,attributionModel:'Meta-reported; separate from website attribution'};
  await db.prepare('INSERT INTO advertising_report_cache(id,details,updated) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET details=excluded.details,updated=excluded.updated').bind(key,JSON.stringify(result),now).run();return result;
 }catch{return {available:false,reason:'provider_unavailable',rows:[],currency:null};}
}
const divide=(n,d)=>n===null||d===null||d<=0?null:n/d;
export function calculateMetrics(bookings,visits,spend=null){
 const confirmed=bookings.filter(b=>['confirmed','cancelled'].includes(b.state));const attended=confirmed.filter(b=>b.workflow?.attendance==='attended').length,noShows=confirmed.filter(b=>b.workflow?.attendance==='no_show').length,qualified=confirmed.filter(b=>b.workflow?.qualification==='qualified').length;
 // Count a client once, even if it has several bookings. Financial totals require explicit recording; never substitute lead value for revenue.
 const won=confirmed.filter(b=>b.workflow?.stage==='won');const clientKeys=new Set(won.map(b=>b.crm?.clientReference||b.crm?.leadReference||b.contact?.email?.trim().toLowerCase()||b.reference));
 const financial=confirmed.filter(b=>b.workflow?.revenueCents!==undefined&&b.workflow?.revenueCents!==null);const revenue=financial.length?financial.reduce((sum,b)=>sum+Number(b.workflow.revenueCents)/100,0):null;
 return {visitors:visits.length,confirmedBookings:confirmed.length,qualifiedBookings:qualified,attended,noShows,noShowRate:divide(noShows,attended+noShows),clientsAcquired:clientKeys.size,revenue,spend,costPerBooking:divide(spend,confirmed.length),costPerQualifiedBooking:divide(spend,qualified),costPerClient:divide(spend,clientKeys.size),roas:divide(revenue,spend),conversionRate:divide(confirmed.length,visits.length),financialRecords:financial.length};
}
export async function advertisingReport(env,url,options={}){
 const db=env.BOOKING_DB;await initConsultationStore(db);const now=(options.now||Date.now)(),range=reportRange(url,now);
 const bookingRows=(await db.prepare("SELECT a.id,a.state,a.result,a.created,c.details,r.lead_reference FROM booking_attempts a JOIN booking_contacts c ON c.id=a.id LEFT JOIN booking_crm_receipts r ON r.booking_id=a.id WHERE a.created>=? AND a.created<? ORDER BY a.created DESC LIMIT 10001").bind(range.start,range.end).all()).results;
 if(bookingRows.length>10000)throw Object.assign(Error('Narrow the date range to load this report.'),{status:422});
 const all=bookingRows.map(row=>{const contact=JSON.parse(row.details);return {reference:row.id,state:row.state,contact,workflow:effectiveWorkflow(contact),crm:{leadReference:row.lead_reference||contact.crmSnapshot?.leadReference,clientReference:contact.crmSnapshot?.clientReference},attribution:attributionSummary(contact.attribution)};});
 const placementKey=value=>String(value||'').toLowerCase().replace(/^(instagram|facebook|messenger|audience_network)_/,'');
 const match=a=>(!url.searchParams.get('platform')||a.platform.toLowerCase()===url.searchParams.get('platform').toLowerCase()||(url.searchParams.get('platform')==='Meta'&&['Meta','Facebook','Instagram','Messenger','Audience Network','Threads'].includes(a.platform)))&&(!url.searchParams.get('campaign')||[a.campaignId,a.campaignName].includes(url.searchParams.get('campaign')))&&(!url.searchParams.get('adset')||[a.adsetId,a.adsetName].includes(url.searchParams.get('adset')))&&(!url.searchParams.get('ad')||[a.adId,a.adName].includes(url.searchParams.get('ad')))&&(!url.searchParams.get('placement')||placementKey(a.placement)===placementKey(url.searchParams.get('placement')));
 const bookings=all.filter(b=>b.attribution.paid&&match(b.attribution));
 const visits=(await db.prepare('SELECT details FROM attribution_visits WHERE first_seen>=? AND first_seen<? LIMIT 10001').bind(range.start,range.end).all()).results.map(row=>attributionSummary(JSON.parse(row.details))).filter(a=>a.paid&&match(a));
 if(visits.length>10000)throw Object.assign(Error('Narrow the visitor report range.'),{status:422});
 const marketing=await marketingInsights(db,env,range,{request:options.marketingFetch,now,refresh:url.searchParams.get('refresh')==='1'});
 const reportingRows=marketing.rows.map(r=>({...r,platform:platformName(r.platform),amount:r.spend}));
 const ledger=await spendRecords(db);const currency=(url.searchParams.get('currency')||'AED').toUpperCase();if(!Intl.supportedValuesOf('currency').includes(currency))throw Object.assign(Error('Choose a valid reporting currency.'),{status:400});
 const filters=Object.fromEntries(['platform','campaign','adset','ad','placement'].map(k=>[k,url.searchParams.get(k)||'']));
 const expenditure=resolveExpenditure(ledger.records,reportingRows,range,currency,filters,bookings);
 const metricsFor=(b,v,sp)=>{const m=calculateMetrics(b,v,sp.amount);if(!sp.complete){for(const k of ['costPerBooking','costPerQualifiedBooking','costPerClient','roas'])m[k]=null;}if(currency!=='AED')m.roas=null;return m;};
 const groupBy=['platform','campaign','adset','ad','placement'].includes(url.searchParams.get('group'))?url.searchParams.get('group'):'campaign';
 const key=a=>groupBy==='campaign'?a.campaignId||a.campaignName||'Unknown campaign':groupBy==='adset'?a.adsetId||a.adsetName||'Unknown ad set':groupBy==='ad'?a.adId||a.adName||'Unknown advertisement':groupBy==='placement'?placementKey(a.placement)||'Unknown placement':a[groupBy]||'Unknown '+groupBy;
 const reporting=[...ledger.records,...reportingRows];const scoped=reporting.filter(r=>r.start<=range.until&&r.end>=range.since&&recordMatches(r,filters));
 const metaRows=reportingRows.filter(r=>recordMatches(r,filters));
 const keys=new Set([...bookings.map(b=>key(b.attribution)),...visits.map(key),...scoped.map(key)]);
 const breakdown=[...keys].map(k=>{const b=bookings.filter(b=>key(b.attribution)===k),v=visits.filter(a=>key(a)===k),m=metaRows.filter(r=>key(r)===k),a=b[0]?.attribution||scoped.find(r=>key(r)===k)||v[0]||{};
  const name=groupBy==='campaign'?a.campaignName:groupBy==='adset'?a.adsetName:groupBy==='ad'?a.adName:a[groupBy];const unknown=k.startsWith('Unknown');
  const sp=unknown?{amount:null,complete:false,state:'unavailable',sources:{}}:resolveExpenditure(ledger.records,reportingRows,range,currency,{...filters,[groupBy]:k},b);
  return {key:k,name:name||k,metrics:metricsFor(b,v,sp),expenditure:{state:sp.state,sources:sp.sources},metaReportedSchedules:m.length?m.reduce((sum,r)=>sum+(r.metaReportedSchedules||0),0):null};});
 const coverageNotes=[];if(expenditure.crossingPeriods)coverageNotes.push('Some entered periods cross the selected dates and are excluded; totals are never prorated. Use matching dates or daily exports.');if(expenditure.unallocatedScopes)coverageNotes.push('Broader account/campaign totals cannot be allocated to a more specific filter.');if(expenditure.uncoveredBookings)coverageNotes.push('Some bookings have no matching expenditure IDs. Cost and ROAS ratios are unavailable until coverage is complete.');if(currency!=='AED')coverageNotes.push('Recorded revenue is AED. ROAS is unavailable for other spend currencies; no exchange rate is invented.');
 return {range,metrics:metricsFor(bookings,visits,expenditure),breakdown,groupBy,expenditure:{...expenditure,rows:undefined,impressions:expenditure.rows.some(r=>r.impressions!==null)?expenditure.rows.reduce((n,r)=>n+(r.impressions||0),0):null,clicks:expenditure.rows.some(r=>r.clicks!==null)?expenditure.rows.reduce((n,r)=>n+(r.clicks||0),0):null,reachNote:'Reach is stored per record, not summed across advertisements or dates because audiences may overlap.'},marketing:{...marketing,reportedTotals:marketing.available?{impressions:metaRows.reduce((n,r)=>n+(r.impressions||0),0),clicks:metaRows.reduce((n,r)=>n+(r.clicks||0),0),schedules:metaRows.reduce((n,r)=>n+(r.metaReportedSchedules||0),0)}:null,rows:undefined,scope:'Optional Meta reporting; website tracking, CAPI, CRM and expenditure records are independent.'},unattributedBookings:all.filter(b=>['confirmed','cancelled'].includes(b.state)&&b.attribution.channel==='unknown').length,allConfirmed:all.filter(b=>['confirmed','cancelled'].includes(b.state)).length,filters:{platforms:[...new Set([...all.map(b=>b.attribution.platform),...reporting.map(r=>r.platform)].filter(Boolean))],campaigns:[...new Map([...all.map(b=>b.attribution),...reporting].filter(a=>a.campaignId||a.campaignName).map(a=>[a.campaignId||a.campaignName,{id:a.campaignId||a.campaignName,name:a.campaignName||a.campaignId}])).values()],currencies:[...new Set(['AED',...reporting.map(r=>r.currency)])]},notes:['Visitors are consented sessions observed since deployment; historical traffic is not reconstructed.','Expenditure means actual entered/imported spending, never a daily budget. Imported/manual records take precedence over overlapping API coverage; they are not added together.','KPIs use the selected booking-created cohort and recorded CRM/review outcomes. Revenue is explicitly recorded AED; CRM lead estimates are never counted as paid revenue.',...coverageNotes]};
}
