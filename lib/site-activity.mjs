// Frequent counters and analytics belong in the existing D1 binding, not CMS KV.
// Historical KV analytics stay intact and are merged only for authenticated reads.
const states = new WeakMap();
const MAX_EVENTS = 2500;
const unavailable = () => Object.assign(new Error('Activity storage is temporarily unavailable. Please try again.'), {status:503});
function stateFor(db) {
    if (!db) throw unavailable();
    if (!states.has(db)) states.set(db, {ready:null, nextCleanup:0, limits:new Map()});
    return states.get(db);
}
export async function initSiteActivity(db) {
    const state = stateFor(db);
    state.ready ||= db.exec([
        'CREATE TABLE IF NOT EXISTS site_analytics (id TEXT PRIMARY KEY, created INTEGER NOT NULL, details TEXT NOT NULL);',
        'CREATE INDEX IF NOT EXISTS site_analytics_created ON site_analytics(created DESC,id DESC);',
        'CREATE TABLE IF NOT EXISTS site_activity_state (id TEXT PRIMARY KEY, value INTEGER NOT NULL);',
        'CREATE TABLE IF NOT EXISTS site_request_limits (id TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);',
        'CREATE INDEX IF NOT EXISTS site_request_limits_expires ON site_request_limits(expires);',
        'CREATE TABLE IF NOT EXISTS site_json_cache (id TEXT PRIMARY KEY, expires INTEGER NOT NULL, details TEXT NOT NULL);',
        'CREATE INDEX IF NOT EXISTS site_json_cache_expires ON site_json_cache(expires);'
    ].join('\n')).catch(() => {state.ready=null; throw unavailable();});
    await state.ready;
    return state;
}
async function maintain(db, now) {
    const state = stateFor(db);
    if (now < state.nextCleanup) return;
    state.nextCleanup = now + 3600000;
    try {
        // One global cleanup per hour, even when many isolates start together.
        const claim = await db.prepare("INSERT INTO site_activity_state(id,value) VALUES ('cleanup',?) ON CONFLICT(id) DO UPDATE SET value=excluded.value WHERE site_activity_state.value<=? RETURNING value").bind(now,now-3600000).first();
        if (!claim) return;
        await db.batch([
            db.prepare('DELETE FROM site_request_limits WHERE expires<?').bind(now),
            db.prepare('DELETE FROM site_json_cache WHERE expires<?').bind(now),
            db.prepare('DELETE FROM site_analytics WHERE id IN (SELECT id FROM site_analytics ORDER BY created DESC,id DESC LIMIT -1 OFFSET ?)').bind(MAX_EVENTS)
        ]);
    } catch { console.error('site_activity_cleanup_unavailable'); }
}
export async function appendSiteAnalytics(env, event, now=Date.now()) {
    const db=env.BOOKING_DB;await initSiteActivity(db);
    try {await db.prepare('INSERT OR IGNORE INTO site_analytics(id,created,details) VALUES (?,?,?)').bind(event.id,now,JSON.stringify(event)).run();}
    catch {throw unavailable();}
    await maintain(db,now);
}
export async function readSiteAnalytics(env) {
    if (!env.BOOKING_DB) return await env.TTT_DATA?.get('analytics','json') || [];
    const db=env.BOOKING_DB;await initSiteActivity(db);
    const [recent,hidden]=await Promise.all([
        db.prepare('SELECT details FROM site_analytics ORDER BY created DESC,id DESC LIMIT ?').bind(MAX_EVENTS).all(),
        db.prepare("SELECT value FROM site_activity_state WHERE id='legacy-hidden'").first()
    ]);
    let legacy=[];
    if (!hidden?.value) try {legacy=await env.TTT_DATA?.get('analytics','json') || [];} catch {console.error('legacy_analytics_read_unavailable');}
    const merged=new Map();
    for(const event of [...(Array.isArray(legacy)?legacy:[]),...recent.results.map(row=>JSON.parse(row.details))]) if(event?.id)merged.set(event.id,event);
    return [...merged.values()].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||String(b.id).localeCompare(String(a.id))).slice(0,MAX_EVENTS);
}
export async function clearSiteAnalytics(env) {
    const db=env.BOOKING_DB;await initSiteActivity(db);
    await db.batch([
        db.prepare('DELETE FROM site_analytics'),
        db.prepare("INSERT INTO site_activity_state(id,value) VALUES ('legacy-hidden',1) ON CONFLICT(id) DO UPDATE SET value=1")
    ]);
}
export async function enforceSiteLimit(request,env,bucket,limit,seconds,now=Date.now()) {
    const db=env.BOOKING_DB,state=await initSiteActivity(db);
    for(const [key,value] of state.limits) if(value.expires<=now) state.limits.delete(key);
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(request.headers.get('CF-Connecting-IP')||'local'));
    const client=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
    const window=Math.floor(now/(seconds*1000)),expires=(window+1)*seconds*1000,key='rate:'+bucket+':'+client+':'+window;
    const reject=()=>Object.assign(new Error('Too many requests. Please try again later.'),{status:429,retryAfter:Math.max(1,Math.ceil((expires-now)/1000))});
    if((state.limits.get(key)?.count||0)>=limit)throw reject();
    try {
        // Carry the unexpired pre-release KV count into D1 once. Never write it back.
        const previous=await db.prepare('SELECT count FROM site_request_limits WHERE id=?').bind(key).first();
        let legacy=0;
        if(!previous)try{legacy=Number(await env.TTT_DATA?.get(key,'json'))||0;}catch{console.error('legacy_rate_count_unavailable');}
        const row=await db.prepare('INSERT INTO site_request_limits(id,count,expires) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET count=site_request_limits.count+1 WHERE site_request_limits.count<? RETURNING count').bind(key,Math.min(Math.max(0,legacy),limit)+1,expires,limit).first();
        const count=row?.count||limit;state.limits.set(key,{count,expires});
        if(!row||row.count>limit)throw reject();
    }catch(error){if(error.status===429)throw error;throw unavailable();}
    await maintain(db,now);
}
export async function readSiteCache(env,key,now=Date.now()) {
    const db=env.BOOKING_DB;await initSiteActivity(db);
    const row=await db.prepare('SELECT details FROM site_json_cache WHERE id=? AND expires>?').bind(key,now).first();
    return row?JSON.parse(row.details):null;
}
export async function writeSiteCache(env,key,value,ttl,now=Date.now()) {
    const db=env.BOOKING_DB;await initSiteActivity(db);
    await db.prepare('INSERT INTO site_json_cache(id,expires,details) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET expires=excluded.expires,details=excluded.details').bind(key,now+ttl*1000,JSON.stringify(value)).run();
    await maintain(db,now);
}
