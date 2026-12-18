const {test}=require('node:test'),assert=require('node:assert/strict'),database=require('../lib/booking-node-db.cjs');
const NOW=Date.parse('2026-12-18T12:01:10Z');
const event=(id,n=0)=>({id,type:'pageview',page:'/about',createdAt:new Date(NOW+n).toISOString()});
function fixture(legacy=[]){const db=database(':memory:'),values=new Map([['analytics',legacy]]);let writes=0;return {env:{BOOKING_DB:db,TTT_DATA:{get:async k=>values.get(k)||null,put:async()=>{writes++;throw Error('KV write quota exhausted');}}},values,writes:()=>writes};}
test('concurrent analytics events persist individually with zero KV writes and retain historical data',async()=>{
 const m=await import('../lib/site-activity.mjs'),f=fixture([event('legacy',-1000),event('shared',-500)]);await m.initSiteActivity(f.env.BOOKING_DB);
 await Promise.all(Array.from({length:180},(_,i)=>m.appendSiteAnalytics(f.env,event('event-'+i,i),NOW+i)));
 await m.appendSiteAnalytics(f.env,event('shared',500),NOW+500);
 const rows=await m.readSiteAnalytics(f.env);assert.equal(rows.length,182);assert.equal(rows.filter(e=>e.id==='shared').length,1);assert.equal(rows[0].id,'shared');assert.equal(f.writes(),0);assert.equal(f.values.get('analytics').length,2);
});
test('clearing analytics is atomic, keeps legacy backup intact and does not resurrect it on new events',async()=>{
 const m=await import('../lib/site-activity.mjs'),f=fixture([event('legacy')]);await m.appendSiteAnalytics(f.env,event('recent'),NOW);await m.clearSiteAnalytics(f.env);assert.deepEqual(await m.readSiteAnalytics(f.env),[]);await m.appendSiteAnalytics(f.env,event('after-clear',1000),NOW+1000);const fresh={...f.env,BOOKING_DB:{exec:f.env.BOOKING_DB.exec,prepare:f.env.BOOKING_DB.prepare,batch:f.env.BOOKING_DB.batch}};assert.deepEqual((await m.readSiteAnalytics(fresh)).map(e=>e.id),['after-clear']);assert.equal(f.values.get('analytics')[0].id,'legacy');assert.equal(f.writes(),0);
});
test('D1 limit is atomic across independent isolates, rejects excess requests and resets at the next window',async()=>{
 const m=await import('../lib/site-activity.mjs'),f=fixture(),request=new Request('https://example.invalid',{headers:{'CF-Connecting-IP':'192.0.2.10'}}),db=f.env.BOOKING_DB,other={...f.env,BOOKING_DB:{exec:db.exec,prepare:db.prepare,batch:db.batch}};
 const results=await Promise.allSettled(Array.from({length:20},(_,i)=>m.enforceSiteLimit(request,i%2?f.env:other,'/auth/login',5,900,NOW)));assert.equal(results.filter(r=>r.status==='fulfilled').length,5);for(const r of results.filter(r=>r.status==='rejected'))assert.equal(r.reason.status,429);assert.equal((await db.prepare('SELECT count FROM site_request_limits').first()).count,5);await m.enforceSiteLimit(request,f.env,'/auth/login',5,900,NOW+900000);assert.equal(f.writes(),0);
});
test('migration carries an active KV login counter forward without additional KV writes',async()=>{
 const m=await import('../lib/site-activity.mjs'),f=fixture();f.env.TTT_DATA.get=async key=>key.startsWith('rate:')?4:null;const request=new Request('https://example.invalid',{headers:{'CF-Connecting-IP':'192.0.2.11'}});await m.enforceSiteLimit(request,f.env,'/auth/login',5,900,NOW);await assert.rejects(m.enforceSiteLimit(request,f.env,'/auth/login',5,900,NOW),e=>e.status===429);assert.equal(f.writes(),0);
});
test('rate protection fails closed on database failure and remains available if legacy KV is unavailable',async()=>{
 const m=await import('../lib/site-activity.mjs'),r=new Request('https://example.invalid');await assert.rejects(m.enforceSiteLimit(r,{BOOKING_DB:{exec:async()=>{throw Error('private database failure');}}},'auth',5,60,NOW),e=>e.status===503&&!e.message.includes('private'));
 const f=fixture();f.env.TTT_DATA.get=async()=>{throw Error('KV quota');};await m.enforceSiteLimit(r,f.env,'auth',5,60,NOW);assert.equal(f.writes(),0);
});
test('portfolio caches expire and overwrite correctly without using KV',async()=>{
 const m=await import('../lib/site-activity.mjs'),f=fixture();assert.equal(await m.readSiteCache(f.env,'portfolio',NOW),null);await m.writeSiteCache(f.env,'portfolio',{projects:[{id:'fixture'}]},120,NOW);assert.equal((await m.readSiteCache(f.env,'portfolio',NOW+119999)).projects[0].id,'fixture');assert.equal(await m.readSiteCache(f.env,'portfolio',NOW+120000),null);await m.writeSiteCache(f.env,'portfolio',{projects:[]},60,NOW+120001);assert.deepEqual(await m.readSiteCache(f.env,'portfolio',NOW+120002),{projects:[]});assert.equal(f.writes(),0);
});
test('bounded housekeeping retains latest events and leaves booking tables untouched',async()=>{
 const m=await import('../lib/site-activity.mjs'),f=fixture(),db=f.env.BOOKING_DB;await m.initSiteActivity(db);await db.exec('CREATE TABLE booking_fixture(id TEXT PRIMARY KEY);');await db.prepare('INSERT INTO booking_fixture(id) VALUES (?)').bind('unchanged').run();
 for(let i=0;i<2505;i++)await db.prepare('INSERT INTO site_analytics(id,created,details) VALUES (?,?,?)').bind('old-'+i,NOW+i,JSON.stringify(event('old-'+i,i))).run();await db.prepare('INSERT INTO site_request_limits(id,count,expires) VALUES (?,?,?)').bind('expired',1,NOW-1).run();await m.appendSiteAnalytics(f.env,event('latest',3000),NOW+3000);assert.equal((await db.prepare('SELECT count(*) AS n FROM site_analytics').first()).n,2500);assert.equal((await m.readSiteAnalytics(f.env))[0].id,'latest');assert.equal((await db.prepare('SELECT count(*) AS n FROM site_request_limits').first()).n,0);assert.equal((await db.prepare('SELECT id FROM booking_fixture').first()).id,'unchanged');
});
test('deployed API shape keeps analytics private and tracks/clears even when KV writes fail',async()=>{
 const {onRequest}=await import('../functions/api/[[path]].js'),m=await import('../lib/site-activity.mjs'),f=fixture([event('legacy')]);Object.assign(f.env,{ADMIN_PASSWORD:'fixture-strong-password',SESSION_SECRET:'fixture-signing-secret-32-characters-minimum'});
 const call=(path,body,headers={})=>onRequest({env:f.env,params:{path:path.split('/')},request:new Request('https://talkthetaste.com/api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.99','User-Agent':'Mozilla/5.0 Safari/605.1.15',...headers},...(body?{body:JSON.stringify(body)}:{})})});
 assert.equal((await call('analytics')).status,401);const login=await call('auth/login',{password:f.env.ADMIN_PASSWORD});assert.equal(login.status,200);const Cookie=login.headers.get('Set-Cookie').split(';')[0];assert.equal((await call('analytics/track',{type:'pageview',page:'/about'})).status,200);const rows=await(await call('analytics',undefined,{Cookie})).json();assert.equal(rows.length,2);assert.equal((await call('analytics/clear',{}, {Cookie})).status,200);assert.deepEqual(await(await call('analytics',undefined,{Cookie})).json(),[]);assert.equal(f.writes(),0);
});
