import {digest} from './meta-events.mjs';
const fail=(message,status=422)=>{throw Object.assign(Error(message),{status});};
export const spendSchema=`
CREATE TABLE IF NOT EXISTS advertising_spend (id TEXT PRIMARY KEY,record_key TEXT NOT NULL UNIQUE,details TEXT NOT NULL,source TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,deleted INTEGER);
CREATE TABLE IF NOT EXISTS advertising_spend_revision (id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,last_commit TEXT);
INSERT OR IGNORE INTO advertising_spend_revision(id,revision) VALUES(1,0);
CREATE TABLE IF NOT EXISTS advertising_spend_previews (id TEXT PRIMARY KEY,revision INTEGER NOT NULL,details TEXT NOT NULL,expires INTEGER NOT NULL,applied INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS advertising_spend_updated ON advertising_spend(updated);
`;
const ready=new WeakMap();
export async function initSpend(db){if(ready.has(db))return ready.get(db);const task=(async()=>{for(const s of spendSchema.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(s).run()})();ready.set(db,task);try{await task}catch(e){ready.delete(db);throw e}}
const clean=v=>typeof v==='string'?v.trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,200):'';
export function platformName(value){const v=clean(value),known={meta:'Meta',facebook:'Facebook',fb:'Facebook',instagram:'Instagram',ig:'Instagram',google:'Google',linkedin:'LinkedIn',tiktok:'TikTok',youtube:'YouTube',messenger:'Messenger',audience_network:'Audience Network',threads:'Threads'};return known[v.toLowerCase()]||v;}
export const family=p=>['Meta','Facebook','Instagram','Messenger','Audience Network','Threads'].includes(platformName(p))?'Meta':platformName(p).toLowerCase();
export const currencyDigits=code=>new Intl.NumberFormat('en',{style:'currency',currency:code}).resolvedOptions().maximumFractionDigits;
const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export function canonicalSpend(raw,source='manual'){
 if(!raw||typeof raw!=='object')fail('Supply a spending record.');const r={};
 for(const key of ['account','campaignId','campaignName','adsetId','adsetName','adId','adName','placement'])r[key]=clean(raw[key]);
 r.account=r.account.replace(/^act_/i,'');r.placement=placement(r.placement);r.platform=platformName(raw.platform);r.currency=clean(raw.currency).toUpperCase();r.start=clean(raw.start);r.end=clean(raw.end)||r.start;
 if(!r.platform||!r.account)fail('Advertising platform and ad account are required.');if(family(r.platform)==='Meta'&&!/^\d+$/.test(r.account))fail('Use the numeric Meta ad account ID, not its display name.');
 if(!Intl.supportedValuesOf('currency').includes(r.currency))fail('Choose a supported ISO currency code.');
 if(!validDay(r.start)||!validDay(r.end)||r.end<r.start||Date.parse(r.end)-Date.parse(r.start)>366*86400000)fail('Use valid reporting dates, no more than one year apart.');
 for(const key of ['campaignId','adsetId','adId'])if(r[key]&&(!/^[a-zA-Z0-9_-]{1,120}$/.test(r[key])||/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(r[key])))fail('IDs must be copied as text without spaces, formulas or scientific notation.');
 if(!r.campaignId&&!r.adsetId&&!r.adId&&(r.campaignName||r.adsetName||r.adName))fail('Add a campaign, ad set or ad ID. Names alone cannot safely identify spending. For account totals, leave campaign and ad fields empty.');
 const amount=typeof raw.amount==='number'?String(raw.amount):clean(raw.amount),digits=currencyDigits(r.currency);
 if(!/^\d+(?:\.\d+)?$/.test(amount)||amount.split('.')[1]?.length>digits)fail('Enter a non-negative actual amount with the currency’s valid decimal precision.');
 r.amountMinor=Math.round(Number(amount)*10**digits);if(!Number.isSafeInteger(r.amountMinor)||r.amountMinor>100000000000000)fail('Amount is too large.');r.amount=r.amountMinor/10**digits;
 for(const key of ['impressions','reach','clicks']){const v=raw[key];if(v===undefined||v===null||v==='')r[key]=null;else if(!/^\d+$/.test(String(v))||!Number.isSafeInteger(Number(v)))fail('Optional impressions, reach and clicks must be non-negative whole numbers.');else r[key]=Number(v);}
 r.source=source;return r;
}
const identity=r=>[family(r.platform),r.platform,r.account,r.campaignId,r.adsetId,r.adId,r.placement,r.currency,r.start,r.end];
const contradicts=(a,b)=>family(a.platform)==='Meta'&&family(b.platform)==='Meta'&&(['campaignId','adsetId','adId'].some(k=>a[k]&&a[k]===b[k])&&a.account!==b.account||a.adId&&a.adId===b.adId&&['campaignId','adsetId'].some(k=>a[k]&&b[k]&&a[k]!==b[k]));
const overlapDates=(a,b)=>a.start<=b.end&&b.start<=a.end;
export function scopesOverlap(a,b){
 if(family(a.platform)!==family(b.platform)||a.account!==b.account)return false;
 if(a.platform!==b.platform&&a.platform!=='Meta'&&b.platform!=='Meta')return false;
 if(a.placement&&b.placement&&a.placement.toLowerCase()!==b.placement.toLowerCase())return false;
 for(const key of ['adId','adsetId','campaignId'])if(a[key]&&b[key])return a[key]===b[key];
 return true;
}
export async function spendRecords(db){await initSpend(db);const revision=(await db.prepare('SELECT revision FROM advertising_spend_revision WHERE id=1').first()).revision;const rows=(await db.prepare('SELECT id,record_key,details,source,created,updated FROM advertising_spend WHERE deleted IS NULL ORDER BY updated DESC LIMIT 10001').all()).results;if(rows.length>10000)fail('Spending ledger exceeds the reporting limit. Narrow or archive old records.',422);return {revision,records:rows.map(row=>({...JSON.parse(row.details),id:row.id,key:row.record_key,source:row.source,createdAt:row.created,updatedAt:row.updated}))};}
export function parseCSV(text,delimiter=','){
 if(typeof text!=='string'||text.length>2000000)fail('CSV must be under 2 MB.');if(![',',';','\t'].includes(delimiter))fail('Choose a valid delimiter.');
 const rows=[];let row=[],value='',quoted=false,closed=false;const push=()=>{row.push(value);value='';closed=false;};
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){value+='"';i++}else{quoted=false;closed=true}}else value+=c;}else if(c==='"'){if(value||closed)fail('Invalid CSV quotation.');quoted=true;}else if(c===delimiter){push()}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;push();if(row.some(v=>v.trim()))rows.push(row);row=[];}else{if(closed&&c.trim())fail('Unexpected text after a quoted CSV field.');if(!closed)value+=c;}}
 if(quoted)fail('CSV contains an unfinished quoted field.');push();if(row.some(v=>v.trim()))rows.push(row);
 if(rows.length<2||rows.length>501)fail('Import 1–500 data rows at a time.');rows[0][0]=rows[0][0].replace(/^\uFEFF/,'');if(rows[0].length>80||new Set(rows[0]).size!==rows[0].length)fail('CSV needs unique column headings (maximum 80).');if(rows.some(r=>r.length!==rows[0].length))fail('CSV rows have inconsistent column counts.');return {headers:rows[0],rows:rows.slice(1)};
}
const numberValue=(v,format)=>{if(v===''||v==null)return '';v=String(v).trim();const pattern=format==='comma'?/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/:/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;if(!pattern.test(v))fail('Invalid number; choose the correct decimal format.');return format==='comma'?v.replace(/\./g,'').replace(',','.'):v.replace(/,/g,'');};
const dateValue=(v,format)=>{v=clean(v);if(validDay(v))return v;if(['DMY','MDY'].includes(format)){const m=v.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);if(m)return m[3]+'-'+String(m[format==='DMY'?2:1]).padStart(2,'0')+'-'+String(m[format==='DMY'?1:2]).padStart(2,'0');}return v;};
export async function previewSpend(db,body,now=Date.now()){
 const source=body.mode==='csv'?'imported':'manual';let inputs=[];
 if(source==='imported'){
  const {headers,rows}=parseCSV(body.csv,body.delimiter||',');const mapping=body.mapping||{};if(Number.isInteger(mapping.amount)&&/budget|cost per|\bcpc\b|\bcpm\b/i.test(headers[mapping.amount]||''))fail('Map actual Amount spent, not a budget or unit cost column.');
  for(const [key,column]of Object.entries(mapping))if(column!==''&&(!Number.isInteger(column)||column<0||column>=headers.length))fail('Choose valid mapped columns.');
  inputs=rows.map(row=>{try{const r={...(body.defaults||{})};for(const key of ['platform','account','campaignId','campaignName','adsetId','adsetName','adId','adName','placement','start','end','amount','currency','impressions','reach','clicks'])if(Number.isInteger(mapping[key]))r[key]=row[mapping[key]];for(const key of ['amount','impressions','reach','clicks'])r[key]=numberValue(r[key],body.numberFormat);r.start=dateValue(r.start,body.dateFormat);r.end=dateValue(r.end,body.dateFormat);return r;}catch(e){return {_validationError:e.status?e.message:'Invalid row.'}}});
 }else inputs=[body.record];
 const {revision,records}=await spendRecords(db);const entries=[];
 for(let i=0;i<inputs.length;i++){
  try{if(inputs[i]?._validationError)fail(inputs[i]._validationError);const record=canonicalSpend(inputs[i],source);const key=await digest(JSON.stringify(identity(record)));const same=records.find(r=>r.key===key),others=records.filter(r=>r.key!==key&&(contradicts(r,record)||(overlapDates(r,record)&&scopesOverlap(r,record))));
   const entry={row:i+2,record,key,action:'new',message:''};
   if(others.length){entry.action='conflict';entry.message='Overlaps or contradicts '+others.length+' existing record(s). Remove or correct the earlier reporting period/scope before importing.';}
   else if(same){entry.id=same.id;const prior={...same};for(const k of ['id','key','createdAt','updatedAt'])delete prior[k];entry.action=JSON.stringify(prior)===JSON.stringify(record)?'unchanged':'updated';entry.message=entry.action==='updated'?'Replaces the same scope and exact date range; it is not added to the previous total.':'';}
   for(const prior of entries){if(!prior.record)continue;if(prior.key===key){if(JSON.stringify(prior.record)===JSON.stringify(record)){entry.action='duplicate';entry.message='Duplicate row within this file.';}else{entry.action=prior.action='conflict';entry.message=prior.message='Conflicting totals for the same scope and reporting dates in this file.';}}else if(contradicts(prior.record,record)||(overlapDates(prior.record,record)&&scopesOverlap(prior.record,record))){entry.action=prior.action='conflict';entry.message=prior.message='Overlapping or mixed summary/detail rows in this file. Import one reporting level per overlapping scope.';}}
   entries.push(entry);
  }catch(e){entries.push({row:i+2,action:'invalid',message:e.status?e.message:'Invalid row.'});}
 }
 const counts=Object.fromEntries(['new','updated','unchanged','duplicate','conflict','invalid'].map(k=>[k,entries.filter(e=>e.action===k).length]));const blocked=counts.conflict+counts.invalid>0;
 const id=crypto.randomUUID(),details={source,entries,counts};await db.prepare('DELETE FROM advertising_spend_previews WHERE expires<? AND applied=0').bind(now).run();await db.prepare('INSERT INTO advertising_spend_previews(id,revision,details,expires) VALUES(?,?,?,?)').bind(id,revision,JSON.stringify(details),now+900000).run();
 return {previewId:id,revision,entries,counts,blocked,expiresAt:new Date(now+900000).toISOString()};
}
export async function commitSpend(db,body,now=Date.now()){
 await initSpend(db);const draft=await db.prepare('SELECT * FROM advertising_spend_previews WHERE id=?').bind(clean(body.previewId)).first();if(!draft)fail('Preview not found. Preview the data again.',404);const plan=JSON.parse(draft.details);if(draft.applied)return {ok:true,replayed:true,counts:plan.counts};if(draft.expires<now)fail('Preview expired. Preview the data again.',409);
 if(plan.counts.conflict||plan.counts.invalid)fail('Resolve all invalid and conflicting rows before importing.');if(plan.counts.updated&&body.confirmUpdates!==true)fail('Confirm the reviewed updates before importing.');
 const rows=await Promise.all(plan.entries.filter(e=>['new','updated'].includes(e.action)).map(async e=>({id:e.id||crypto.randomUUID(),key:e.key,details:JSON.stringify(e.record),source:e.record.source})));
 const results=await db.batch([
  db.prepare('UPDATE advertising_spend_revision SET revision=revision+1,last_commit=? WHERE id=1 AND revision=?').bind(draft.id,draft.revision),
  db.prepare(`INSERT INTO advertising_spend(id,record_key,details,source,created,updated,deleted) SELECT json_extract(value,'$.id'),json_extract(value,'$.key'),json_extract(value,'$.details'),json_extract(value,'$.source'),?,?,NULL FROM json_each(?) WHERE EXISTS(SELECT 1 FROM advertising_spend_revision WHERE id=1 AND last_commit=? AND EXISTS(SELECT 1 FROM advertising_spend_previews WHERE id=last_commit AND applied=0)) ON CONFLICT(record_key) DO UPDATE SET details=excluded.details,source=excluded.source,updated=excluded.updated,deleted=NULL`).bind(now,now,JSON.stringify(rows),draft.id),
  db.prepare('UPDATE advertising_spend_previews SET applied=1 WHERE id=? AND EXISTS(SELECT 1 FROM advertising_spend_revision WHERE id=1 AND last_commit=?)').bind(draft.id,draft.id)
 ]);
 if(results[0].meta.changes!==1){const applied=await db.prepare('SELECT applied FROM advertising_spend_previews WHERE id=?').bind(draft.id).first();if(applied?.applied)return {ok:true,replayed:true,counts:plan.counts};fail('The spending ledger changed. Preview again before importing.',409);}return {ok:true,counts:plan.counts};
}
export async function deleteSpend(db,body,now=Date.now()){
 await initSpend(db);if(body.confirm!==true||!Number.isSafeInteger(body.revision))fail('Confirm deletion with the current ledger version.');const mutation=crypto.randomUUID();const results=await db.batch([db.prepare('UPDATE advertising_spend_revision SET revision=revision+1,last_commit=? WHERE id=1 AND revision=?').bind(mutation,body.revision),db.prepare('UPDATE advertising_spend SET deleted=?,updated=? WHERE id=? AND deleted IS NULL AND EXISTS(SELECT 1 FROM advertising_spend_revision WHERE last_commit=?)').bind(now,now,clean(body.id),mutation)]);if(results[0].meta.changes!==1)fail('The spending ledger changed. Refresh before deleting.',409);return {ok:true};
}
const placement=v=>/^(?:all|all placements|all platforms|[-—])$/i.test(String(v||''))?'':String(v||'').toLowerCase().replace(/^(instagram|facebook|messenger|audience_network)_/,'');
export function recordMatches(r,filters={}){
 return (!filters.platform||r.platform.toLowerCase()===filters.platform.toLowerCase()||(filters.platform==='Meta'&&family(r.platform)==='Meta'))&&['campaign','adset','ad'].every(k=>!filters[k]||[r[k+'Id'],r[k+'Name']].includes(filters[k]))&&(!filters.placement||placement(r.placement)===placement(filters.placement));
}
export function recordCovers(r,a){
 if(family(r.platform)!==family(a.platform))return false;if(r.platform!=='Meta'&&r.platform!==a.platform)return false;if(r.placement&&placement(r.placement)!==placement(a.placement))return false;
 for(const k of ['adId','adsetId','campaignId'])if(r[k])return !!a[k]&&r[k]===a[k];return false;
}
export function resolveExpenditure(ledger,api,range,currency,filters={},bookings=[]){
 const touches=r=>r.start<=range.until&&r.end>=range.since,contained=r=>r.start>=range.since&&r.end<=range.until;
 const relevant=ledger.filter(touches),matched=relevant.filter(r=>recordMatches(r,filters));
 const selected=matched.filter(r=>contained(r)&&r.currency===currency);let suppressedAPI=0,ambiguousAPI=0;
 for(const r of api.filter(r=>touches(r)&&recordMatches(r,filters)&&r.currency===currency)){if(r.amount==null||!Number.isFinite(r.amount)){ambiguousAPI++;continue;}
  const overlaps=relevant.filter(l=>scopesOverlap(l,r)&&overlapDates(l,r));
  if(overlaps.length){suppressedAPI++;if(!overlaps.some(l=>l.start<=r.start&&l.end>=r.end))ambiguousAPI++;continue;}
  if(contained(r))selected.push(r);else ambiguousAPI++;
 }
 const crossing=matched.filter(r=>!contained(r)).length;
 const broad=relevant.filter(r=>!recordMatches(r,filters)&&Object.entries(filters).some(([key,value])=>value&&['campaign','adset','ad','placement'].includes(key)&&!(r[key+'Id']||r[key+'Name']||r[key]))&&(!filters.platform||r.platform===filters.platform||r.platform==='Meta')).length;
 const unavailableCoverage=bookings.filter(b=>!selected.some(r=>recordCovers(r,b.attribution))).length;
 const sources=Object.fromEntries(['manual','imported','api'].map(source=>[source,selected.filter(r=>r.source===source).length]));
 const amount=selected.length?selected.reduce((n,r)=>n+(r.amountMinor??Math.round(r.amount*10**currencyDigits(currency))),0)/10**currencyDigits(currency):null;
 const complete=selected.length>0&&!crossing&&!broad&&!ambiguousAPI&&!unavailableCoverage;
 return {currency,amount,complete,state:amount===null?'unavailable':complete?'recorded':'partial',sources,crossingPeriods:crossing,unallocatedScopes:broad,uncoveredBookings:unavailableCoverage,suppressedAPI,ambiguousAPI,currencies:[...new Set([...relevant,...api.filter(touches)].map(r=>r.currency))],rows:selected};
}
