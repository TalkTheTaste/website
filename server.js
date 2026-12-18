'use strict';
const express = require('express');
const fs      = require('fs');
const path    = require('path');
const session = require('express-session');
const { Readable } = require('stream');
const crypto = require('node:crypto');
const security = require('./lib/security.cjs');
const publication=require('./js/publication.js');

const app  = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
// Explicit local previews bind to loopback and never relax deployed admin access.
const localPreview = process.env.LOCAL_PREVIEW === '1' && process.env.NODE_ENV !== 'production';
const localAdminPassword = localPreview && process.env.LOCAL_ADMIN_PASSWORD;
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const PUBLIC = path.join(ROOT, 'dist');
const memoryCache = new Map();

// ── Bootstrap data directory ─────────────────────────────────
if (!fs.existsSync(DATA)) fs.mkdirSync(DATA, { recursive: true });

const FILES = {
    projects: path.join(DATA, 'projects.json'),
    posts:    path.join(DATA, 'posts.json'),
    settings: path.join(DATA, 'settings.json'),
    leads:    path.join(DATA, 'leads.json'),
    analytics: path.join(DATA, 'analytics.json'),
    shortlinks: path.join(DATA, 'shortlinks.json'),
};

const DEFAULT_SETTINGS = {
    siteName:    'Talk The Taste',
    tagline:     "Dubai's Full-Service Creative Agency",
    email:       'hi@talkthetaste.com',
    phone:       '+971565390316',
    instagram:   'https://www.instagram.com/talkthetaste/',
    linkedin:    'https://www.linkedin.com/company/ttt-mm/',
    tiktok:      '#',
    web3formsKey: '',
};

// Init files if they don't exist
if (!fs.existsSync(FILES.projects)) fs.writeFileSync(FILES.projects, '[]');
if (!fs.existsSync(FILES.posts))    fs.writeFileSync(FILES.posts,    '[]');
if (!fs.existsSync(FILES.leads))    fs.writeFileSync(FILES.leads,    '[]');
if (!fs.existsSync(FILES.analytics)) fs.writeFileSync(FILES.analytics, '[]');
if (!fs.existsSync(FILES.shortlinks)) fs.writeFileSync(FILES.shortlinks, '[]');
if (!fs.existsSync(FILES.settings)) fs.writeFileSync(FILES.settings, JSON.stringify(DEFAULT_SETTINGS, null, 2));

// ── Helpers ──────────────────────────────────────────────────
function read(file)        { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return file === FILES.settings ? {} : []; } }
function write(file, data) { fs.writeFileSync(file, JSON.stringify(data, null, 2)); }

// ── Middleware ───────────────────────────────────────────────
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));
app.use(session({
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 60 * 60 * 1000 }, // 8 hours
}));

// Serve only the public build, never the repository or runtime data.
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && req.get('Origin') && req.get('Origin') !== `${req.protocol}://${req.get('host')}`) {
        return res.status(403).json({ error: 'Origin not allowed' });
    }
    next();
});
app.get('/sitemap.xml',(req,res)=>renderDetail(req,res,'./functions/sitemap.xml.js'));
app.get('/.well-known/security.txt',(req,res)=>res.type('text/plain').sendFile(path.join(PUBLIC,'.well-known/security.txt')));
app.use(express.static(PUBLIC, { index: 'index.html', maxAge: 0 }));
const attempts = new Map();
function rateLimit(bucket, limit, windowMs) {
    return (req, res, next) => {
        const now = Date.now();
        for (const [key, entry] of attempts) if (entry.expires <= now) attempts.delete(key);
        const key = `${bucket}:${req.ip}`;
        const entry = attempts.get(key) || { count: 0, expires: now + windowMs };
        entry.count++;
        attempts.set(key, entry);
        if (entry.count > limit) {
            res.set('Retry-After', String(Math.ceil((entry.expires - now) / 1000)));
            return res.status(429).json({ error: 'Too many requests. Please try again later.' });
        }
        next();
    };
}
app.use('/api/auth/login', rateLimit('login', 5, 15 * 60 * 1000));
app.use('/api/leads/submit', rateLimit('leads', 10, 15 * 60 * 1000));
app.use('/api/analytics/track', rateLimit('analytics', 120, 60 * 1000));

// Auth guard
const auth = (req, res, next) => req.session.admin ? next() : res.status(401).json({ error: 'Unauthorized' });

// ── AUTH ROUTES ──────────────────────────────────────────────
app.post('/api/auth/login', (req, res) => {
    if (!localAdminPassword && !security.adminConfigured(process.env)) return res.status(503).json({ error: 'Admin access requires ADMIN_PASSWORD (16+ characters) and SESSION_SECRET (32+ characters).' });
    const supplied = typeof req.body.password === 'string' ? req.body.password : '';
    const expected = localAdminPassword || process.env.ADMIN_PASSWORD;
    if (crypto.timingSafeEqual(crypto.createHash('sha256').update(supplied).digest(), crypto.createHash('sha256').update(expected).digest())) {
        req.session.regenerate(error => {
            if (error) return res.status(500).json({ error: 'Unable to start session' });
            req.session.admin = true;
            res.json({ ok: true });
        });
    } else res.status(401).json({ error: 'Invalid password' });
});

app.post('/api/auth/logout', (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/auth/check', (req, res) => {
    res.json({ loggedIn: !!req.session.admin });
});

// ── SYNC (admin init - loads everything at once) ─────────────
app.get('/api/sync', auth, async (req, res) => {
    res.json({
        serverTime:new Date().toISOString(),
        projects: await websiteRecords(),
        posts:    read(FILES.posts),
        settings: security.publicSettings(read(FILES.settings)),
        authConfig: { passwordManagedExternally: true },
        leads:    read(FILES.leads),
        analytics: read(FILES.analytics),
        shortlinks: read(FILES.shortlinks),
    });
});

// ── PROJECTS ────────────────────────────────────────────────
// Booking endpoints share the Cloudflare handler and use SQLite for Node previews.
let bookingDB;
let cmsMedia;
function cmsEnvironment(){if(!bookingDB)bookingDB=require('./lib/booking-node-db.cjs')(path.join(DATA,'booking.sqlite'));if(!cmsMedia)cmsMedia=require('./lib/cms-node-media.cjs')(DATA);return {...process.env,BOOKING_DB:bookingDB,CMS_MEDIA:cmsMedia};}
app.post('/api/media',auth,express.raw({type:'image/*',limit:'20mb'}),async(req,res)=>{
 try{const {mediaUpload}=await import('./lib/cms-media.mjs');const response=await mediaUpload(new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`,{method:'POST',headers:{'Content-Type':req.get('Content-Type')||''},body:req.body}),cmsEnvironment());res.status(response.status).json(await response.json());}catch{res.status(503).json({error:'Media upload is temporarily unavailable.'});}
});
app.get('/api/storage',auth,async(req,res)=>{try{const {mediaStats}=await import('./lib/cms-media.mjs');res.json(await mediaStats(cmsEnvironment()));}catch{res.status(503).json({error:'Storage usage is temporarily unavailable.'});}});
app.all('/media/:key',async(req,res)=>{try{const {serveMedia}=await import('./lib/cms-media.mjs');const response=await serveMedia(new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`,{method:req.method,headers:req.headers}),cmsEnvironment(),req.params.key);response.headers.forEach((v,k)=>res.set(k,v));res.status(response.status).send(Buffer.from(await response.arrayBuffer()));}catch{res.status(503).send('Media is temporarily unavailable.');}});
async function saveCMS(req,res,kind){try{if(kind==='projects'){const {validateWebsites}=await import('./lib/websites.mjs');req.body=validateWebsites(req.body);}if(kind==='posts'){const {validateEditorialPosts}=await import('./lib/editorial-validation.mjs');validateEditorialPosts(req.body,read(FILES.posts));}const {offloadImages}=await import('./lib/cms-media.mjs');const data=await offloadImages(req.body,kind,cmsEnvironment());write(FILES[kind],data);res.json({ok:true,data});}catch(e){res.status(e.status||503).json({error:e.status?e.message:'Your content could not be saved. The editor has been kept open.'});}}
app.get(['/address', '/address/'], (req, res) => {
 res.set('Cache-Control', 'no-store');
 res.set('X-Robots-Tag', 'noindex, nofollow');
 res.redirect(302, 'https://maps.app.goo.gl/cTcp5f2nmafM7dwz8');
});
app.get('/meeting/:code',async(req,res)=>{
 try{if(!bookingDB)bookingDB=require('./lib/booking-node-db.cjs')(path.join(DATA,'booking.sqlite'));const {redirectMeeting}=await import('./lib/meeting-links.mjs');const response=await redirectMeeting(new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`),{...process.env,BOOKING_DB:bookingDB});res.status(response.status);response.headers.forEach((value,key)=>res.set(key,value));res.send(await response.text());}catch{res.status(503).type('text').send('Meeting links are temporarily unavailable.');}
});
app.all(['/api/notifications/whatsapp','/api/notifications/whatsapp/test'], auth, async(req,res)=>{
 try{
  if(!bookingDB)bookingDB=require('./lib/booking-node-db.cjs')(path.join(DATA,'booking.sqlite'));
  const {whatsappDiagnostics}=await import('./lib/whatsapp-diagnostics.mjs');
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(','):value);
  const response=await whatsappDiagnostics(new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:JSON.stringify(req.body)}:{})}),{...process.env,BOOKING_DB:bookingDB});
  res.status(response.status);response.headers.forEach((value,key)=>res.set(key,value));res.send(await response.text());
 }catch{res.status(503).json({message:'WhatsApp diagnostics are temporarily unavailable.'});}
});
app.all('/api/consultations/*', auth, async (req,res) => {
 try {
  if(!bookingDB)bookingDB=require('./lib/booking-node-db.cjs')(path.join(DATA,'booking.sqlite'));
  const {manageConsultation}=await import('./lib/booking-management.mjs');
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(','):value);
  const request=new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:JSON.stringify(req.body)}:{})});
  const response=await manageConsultation(request,{...process.env,BOOKING_DB:bookingDB});
  res.status(response.status);response.headers.forEach((value,key)=>res.set(key,value));res.send(await response.text());
 }catch {res.status(503).json({message:'Meeting management is temporarily unavailable.'});}
});
app.get('/api/consultations', auth, async (req, res) => {
 try {
  if(!bookingDB)bookingDB=require('./lib/booking-node-db.cjs')(path.join(DATA,'booking.sqlite'));
  const {listConsultations}=await import('./lib/booking-admin.mjs');
  if(process.env.MS_CLIENT_ID||process.env.BOOKINGS_CLIENT_ID){const {syncCalendar}=await import('./lib/booking-calendar.mjs');await syncCalendar({...process.env,BOOKING_DB:bookingDB});}
  res.json(await listConsultations(bookingDB,new URL(req.originalUrl,`${req.protocol}://${req.get('host')}`)));
 } catch { res.status(503).json({error:'Consultations are temporarily unavailable.'}); }
});
app.all('/api/advertising/*',auth,async(req,res)=>{
 try{const {consultationAdmin}=await import('./lib/consultation-admin.mjs');const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v)headers.set(k,Array.isArray(v)?v.join(','):v);const response=await consultationAdmin(new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:JSON.stringify(req.body)}:{})}),cmsEnvironment());res.status(response.status);response.headers.forEach((v,k)=>res.set(k,v));res.send(await response.text());}catch{res.status(503).json({error:'Consultation reporting unavailable.'});}
});
app.all(['/api/meta/status','/api/meta/test','/api/meta/retry'],auth,async(req,res)=>{
 try{
  const read=req.path==='/api/meta/status'&&req.method==='GET';
  const write=req.path!=='/api/meta/status'&&req.method==='POST';
  if(!read&&!write)return res.status(405).json({error:'Method not allowed'});
  const {metaDiagnostics,retryMetaDeliveries}=await import('./lib/meta-events.mjs');
  const request=new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`,{method:req.method,headers:{'Content-Type':'application/json'},...req.method==='POST'?{body:JSON.stringify(req.body)}:{}});
  const environment={...process.env,BOOKING_DB:bookingDB};
  const response=req.path==='/api/meta/retry'?await retryMetaDeliveries(environment,{manual:true}):await metaDiagnostics(request,environment);
  res.status(response.status);response.headers.forEach((value,key)=>res.set(key,value));res.send(await response.text());
 }catch{res.status(503).json({error:'Meta diagnostics are unavailable.'});}
});
app.all('/api/booking/*', async (req,res) => {
 try {
  if(!bookingDB)bookingDB=require('./lib/booking-node-db.cjs')(path.join(DATA,'booking.sqlite'));
  const {handleBooking}=await import('./lib/booking-api.mjs');
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(','):value);
  const request=new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:JSON.stringify(req.body)}:{})});
  const response=await handleBooking(request,{...process.env,BOOKING_DB:bookingDB},{ip:req.ip});
  res.status(response.status);response.headers.forEach((value,key)=>res.set(key,value));res.send(await response.text());
 }catch {res.status(503).json({code:'booking_unavailable',message:'Online scheduling is temporarily unavailable. Please contact our team.'});}
});

async function websiteRecords(){const {migrateWebsites}=await import('./lib/websites.mjs');const {DEFAULT_WEBSITES}=await import('./data/default-websites.js');return migrateWebsites(read(FILES.projects),DEFAULT_WEBSITES);}
app.get('/api/projects', async (req,res) => {const {publicWebsites}=await import('./lib/websites.mjs');res.json(publicWebsites(await websiteRecords()));});
app.post('/api/projects/save', auth, (req, res) => saveCMS(req,res,'projects'));

// ── POSTS ────────────────────────────────────────────────────
app.get('/api/posts',       (req, res) => res.json(publication.publicPosts(read(FILES.posts))));
app.get('/api/posts/preview',auth,async(req,res)=>{
 const post=read(FILES.posts).find(p=>p.slug===req.query.slug);if(!post)return res.status(404).send('Post not found');
 const {renderJournalArticle}=await import('./lib/journal-view.mjs');
 const html=await renderJournalArticle(fs.readFileSync(path.join(PUBLIC,'assets/pages/journal-shell.txt'),'utf8'),post,read(FILES.posts));
 res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}).send(html.replace(/(<meta name="robots" content=")[^"]*/,'$1noindex, nofollow'));
});
app.post('/api/posts/save', auth, (req, res) => saveCMS(req,res,'posts'));

// ── SETTINGS ─────────────────────────────────────────────────
app.get('/api/settings',       (req, res) => res.json(security.publicSettings(read(FILES.settings))));
app.post('/api/settings/save', auth, (req, res) => {
    const current = read(FILES.settings);
    write(FILES.settings, security.publicSettings({ ...current, ...security.publicSettings(req.body) }));
    res.json({ ok: true });
});

// ── LEADS ─────────────────────────────────────────────────────
app.get('/api/leads',       auth, (req, res) => res.json(read(FILES.leads)));
app.post('/api/leads/save', auth, (req, res) => { write(FILES.leads, req.body); res.json({ ok: true }); });

app.get('/api/analytics', auth, (req, res) => res.json(read(FILES.analytics)));
app.post('/api/analytics/clear', auth, (req, res) => { write(FILES.analytics, []); res.json({ ok: true }); });
app.get('/api/shortlinks', auth, (req, res) => res.json(read(FILES.shortlinks)));
app.post('/api/shortlinks/save', auth, (req, res) => {
    try {
        const links = validateShortlinks(req.body);
        write(FILES.shortlinks, links);
        res.json({ ok: true, shortlinks: links });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});
app.post('/api/analytics/track', async (req, res) => {
    const page = cleanPath(req.body.page || req.body.path || '');
    if (!page || page.startsWith('/admin') || page.startsWith('/api')) return res.json({ ok: true, skipped: true });
    const userAgent = String(req.get('User-Agent') || req.body.userAgent || '').slice(0, 300);
    if (isLikelyBot(userAgent)) return res.json({ ok: true, skipped: true });
    const now = new Date();
    const list = read(FILES.analytics);
    list.unshift({
        id: Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
        type: String(req.body.type || 'pageview').slice(0, 40),
        page,
        title: String(req.body.title || '').slice(0, 160),
        referrer: String(req.body.referrer || '').slice(0, 300),
        label: String(req.body.label || '').slice(0, 160),
        href: String(req.body.href || '').slice(0, 300),
        source: String(req.body.source || '').slice(0, 160),
        visitorId: simpleVisitorId(req.ip, now),
        sessionId: String(req.body.sessionId || '').slice(0, 80),
        country: '',
        city: '',
        region: '',
        colo: '',
        timezone: String(req.body.timezone || '').slice(0, 80),
        language: String(req.body.language || '').slice(0, 40),
        viewport: String(req.body.viewport || '').slice(0, 32),
        screen: String(req.body.screen || '').slice(0, 32),
        connection: String(req.body.connection || '').slice(0, 60),
        utmSource: String(req.body.utmSource || '').slice(0, 120),
        utmMedium: String(req.body.utmMedium || '').slice(0, 120),
        utmCampaign: String(req.body.utmCampaign || '').slice(0, 160),
        metrics: cleanMetrics(req.body.metrics),
        durationMs: cleanNumber(req.body.durationMs),
        scrollDepth: cleanNumber(req.body.scrollDepth),
        device: deviceType(userAgent),
        browser: browserName(userAgent),
        os: osName(userAgent),
        createdAt: now.toISOString(),
    });
    write(FILES.analytics, list.slice(0, 2500));
    res.json({ ok: true });
});

// Public: submit a new lead from contact form
app.post('/api/leads/submit', (req, res) => {
    const body = req.body;
    const phone = security.normalizePhone(body.phone || body.phoneRaw, body.countryCode);
    const fields = security.validateLead(body, phone);
    if (fields.length) return res.status(400).json({ ok: false, error: 'Validation failed', fields });
    const list = read(FILES.leads);
    const lead = Object.fromEntries(['fname', 'lname', 'email', 'countryCode', 'company', 'phoneRaw', 'service', 'budget', 'message', 'source', 'interest', 'package', 'page', 'consentText'].map(key => [key, security.cleanText(body[key])]));
    Object.assign(lead, {
        id: crypto.randomUUID(), phone, contactConsent: true, consentAt: new Date().toISOString(),
        status: 'new', date: new Date().toISOString().slice(0, 10), createdAt: Date.now(), read: false,
    });
    list.unshift(lead);
    write(FILES.leads, list);
    res.json({ ok: true, id: lead.id });
});

app.get(['/profile', '/profile/'], (req, res) => {
    res.type('application/pdf');
    res.set('Content-Disposition', 'inline; filename="TTTprofile.pdf"');
    res.sendFile(path.join(PUBLIC, 'TTTprofile.pdf'));
});

app.get('/work.html', (req, res) => res.redirect(301, '/work'));
app.get('/privacy-policy.html', (req, res) => res.redirect(301, '/privacy-policy'));
app.get(['/privacy-policy', '/privacy-policy/'], (req, res) => {
    res.type('html');
    res.sendFile(path.join(PUBLIC, 'privacy-policy.html'));
});
app.get('/terms-and-conditions.html', (req, res) => res.redirect(301, '/terms-and-conditions'));
app.get(['/terms-and-conditions', '/terms-and-conditions/'], (req, res) => {
    res.type('html');
    res.sendFile(path.join(PUBLIC, 'terms-and-conditions.html'));
});
app.get(['/work', '/work/'], (req, res) => renderDetail(req, res, './functions/work/index.js'));

// Public: live portfolio from Microsoft OneDrive
app.get('/api/portfolio', async (req, res) => {
    try {
        if (!isOneDriveConfigured(process.env)) {
            res.set('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=120');
            return res.json({
                source: 'default',
                configured: false,
                env: oneDriveEnvStatus(process.env),
                projects: [],
                message: 'OneDrive portfolio is not configured.',
            });
        }
        const cacheKey = 'portfolio_index:banner-20261123';
        const cached = readMemoryCache(cacheKey);
        if (cached) {
            res.set('Cache-Control', 'public, max-age=120, s-maxage=120, stale-while-revalidate=120');
            return res.json({ ...cached, cached: true });
        }
        const token = await graphAccessToken(process.env);
        const clientsPath = process.env.ONEDRIVE_CLIENTS_PATH || 'TalkTheTaste/Work Portfolio/Clients';
        const clientFolders = (await graphChildren(process.env, token, clientsPath))
            .filter(item => item.folder)
            .sort((a, b) => a.name.localeCompare(b.name));

        const projects = await Promise.all(clientFolders.map(async client => {
            const categoryFolders = await graphChildrenByPath(process.env, token, `${clientsPath}/${client.name}`, 50).catch(() => []);
            const photographyFolder = categoryFolders.find(item => item.folder && /^photography$/i.test(item.name));
            const videographyFolder = categoryFolders.find(item => item.folder && /^videography$/i.test(item.name));
            const imageCount = photographyFolder?.folder?.childCount || 0;
            const videoCount = videographyFolder?.folder?.childCount || 0;
            const banner = await findBannerMedia(process.env, token, categoryFolders).catch(() => null);
            const firstImage = !banner && photographyFolder ? await firstMediaFromFolder(process.env, token, photographyFolder.id, 'Photography') : null;
            const firstVideo = !banner && !firstImage && videographyFolder ? await firstMediaFromFolder(process.env, token, videographyFolder.id, 'Videography') : null;
            const hero = banner || firstImage || firstVideo || null;
            const tags = [imageCount ? 'Photography' : '', videoCount ? 'Videography' : ''].filter(Boolean);
            return {
                id: client.id,
                title: client.name,
                category: tags.length ? tags.join(' + ') : 'Client Work',
                tags,
                description: mediaCountText(imageCount, videoCount),
                fullDesc: '',
                image: hero ? hero.thumb : '',
                color1: '#0C0C0A',
                color2: '#BF8D2C',
                media: [],
                mediaCount: imageCount + videoCount,
                updatedAt: client.lastModifiedDateTime || '',
            };
        }));
        const payload = { source: 'onedrive', configured: true, projects: projects.filter(project => project.mediaCount) };
        writeMemoryCache(cacheKey, payload, 2 * 60 * 1000);
        res.set('Cache-Control', 'public, max-age=120, s-maxage=120, stale-while-revalidate=120');
        res.json(payload);
    } catch (error) {
        res.status(502).json({ error: error.message || 'Portfolio request failed' });
    }
});

app.get('/api/portfolio/client', async (req, res) => {
    try {
        if (!isOneDriveConfigured(process.env)) return res.status(503).json({ error: 'OneDrive portfolio is not configured' });
        const id = req.query.id;
        if (!id) return res.status(400).json({ error: 'Missing client id' });
        const cacheKey = `portfolio_client:${id}:v3`;
        const cached = readMemoryCache(cacheKey);
        if (cached) {
            res.set('Cache-Control', 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=120');
            return res.json({ ...cached, cached: true });
        }
        const token = await graphAccessToken(process.env);
        const client = await graphJson(`${graphDriveBase(process.env)}/items/${encodeURIComponent(id)}?$select=id,name,lastModifiedDateTime`, token);
        const children = await graphChildrenById(process.env, token, id, 50);
        const photographyFolder = children.find(item => item.folder && /^photography$/i.test(item.name));
        const videographyFolder = children.find(item => item.folder && /^videography$/i.test(item.name));
        const [banner, photography, videography] = await Promise.all([
            findBannerMedia(process.env, token, children).catch(() => null),
            photographyFolder ? graphChildrenById(process.env, token, photographyFolder.id, 120) : [],
            videographyFolder ? graphChildrenById(process.env, token, videographyFolder.id, 120) : [],
        ]);
        const images = photography.filter(isImageItem).map(item => mediaSummary(item, 'Photography'));
        const videos = videography.filter(isVideoItem).map(item => mediaSummary(item, 'Videography'));
        const tags = [images.length ? 'Photography' : '', videos.length ? 'Videography' : ''].filter(Boolean);
        const hero = banner || images[0] || videos[0] || null;
        const payload = {
            id: client.id,
            title: client.name,
            category: tags.length ? tags.join(' + ') : 'Client Work',
            tags,
            description: mediaCountText(images.length, videos.length),
            image: hero ? hero.thumb : '',
            media: [...images, ...videos],
            updatedAt: client.lastModifiedDateTime || '',
        };
        writeMemoryCache(cacheKey, payload, 30 * 60 * 1000);
        res.set('Cache-Control', 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=120');
        res.json(payload);
    } catch (error) {
        res.status(502).json({ error: error.message || 'Client portfolio request failed' });
    }
});

app.get('/api/portfolio/media', (req, res) => graphMediaRedirect(req, res, 'content'));
app.get('/api/portfolio/thumb', (req, res) => graphMediaRedirect(req, res, 'thumbnail'));

app.get('/onedrive/:slug', (req, res, next) => {
    const slug = normalizeShortlinkSlug(req.params.slug);
    const link = read(FILES.shortlinks).find(item => item.slug === slug && item.enabled !== false);
    if (!link) return next();
    res.set('Cache-Control', 'no-store');
    return res.redirect(302, link.target);
});

// Public, crawlable portfolio images and its image sitemap.
app.get('/portfolio-sitemap.xml', (req, res) => renderDetail(req, res, './functions/portfolio-sitemap.xml.js'));
app.get('/portfolio-images/:client/:id/:filename', async (req, res) => {
    try {
        const renderer = await import('./functions/portfolio-images/[client]/[id]/[filename].js');
        const request = new Request(`http://127.0.0.1:${PORT}${req.originalUrl}`, { method: req.method });
        const response = await renderer.onRequest({ request, params: req.params });
        res.status(response.status);
        response.headers.forEach((value, key) => res.set(key, value));
        if (req.method === 'HEAD') return res.end();
        res.send(Buffer.from(await response.arrayBuffer()));
    } catch { res.status(503).set('Cache-Control', 'no-store').send('Image temporarily unavailable'); }
});

app.get('/journal-images/:slug', async (req, res) => {
 try { const renderer=await import('./functions/journal-images/[slug].js');
 const response=await renderer.onRequest({request:new Request(`http://127.0.0.1:${PORT}${req.originalUrl}`,{method:req.method}),params:req.params});
 res.status(response.status);response.headers.forEach((value,key)=>res.set(key,value));
 if(req.method==='HEAD')return res.end();res.send(Buffer.from(await response.arrayBuffer()));
 }catch {res.status(503).set('Cache-Control','no-store').send('Image temporarily unavailable');}
});
app.get('/favicon.ico', (req, res) => res.sendFile(path.join(PUBLIC, 'assets/logo.png')));
async function renderDetail(req, res, modulePath) {
    try {
        const renderer = await import(modulePath);
        const request = new Request(`http://127.0.0.1:${PORT}${req.originalUrl}`, { method: 'GET' });
        const env = { ...process.env, ASSETS: { fetch: async input => {
            const url = new URL(typeof input === 'string' ? input : input.url || input);
            const relative = url.pathname === '/404' ? '404.html' : url.pathname.replace(/^\//, '');
            const filename = path.resolve(PUBLIC, relative);
            if (!filename.startsWith(PUBLIC + path.sep) || !fs.existsSync(filename) || !fs.statSync(filename).isFile()) return new Response('Not found', { status: 404 });
            return new Response(fs.readFileSync(filename), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        } } };
        const response = await renderer.onRequestGet({ request, env });
        res.status(response.status);
        response.headers.forEach((value, key) => res.set(key, value));
        res.send(await response.text());
    } catch (error) {
        console.error('Detail page render failed:', error.message);
        res.status(500).sendFile(path.join(PUBLIC, '404.html'));
    }
}
app.get(['/blog', '/blog/'], (req, res) => renderDetail(req, res, './functions/blog/index.js'));
app.get('/blog/:slug', (req, res) => renderDetail(req, res, './functions/blog/[slug].js'));
app.get('/work/:slug', (req, res) => renderDetail(req, res, './functions/work/[slug].js'));
app.get('*', (req, res) => {
    // Only HTML routes from the public build are eligible for extensionless lookup.
    const relative = req.path.replace(/^\//, '').replace(/\/$/, '');
    const htmlPath = path.resolve(PUBLIC, `${relative}.html`);
    if (htmlPath.startsWith(PUBLIC + path.sep) && fs.existsSync(htmlPath) && fs.statSync(htmlPath).isFile()) res.sendFile(htmlPath);
    else res.status(404).sendFile(path.join(PUBLIC, '404.html'));
});

app.listen(PORT, localPreview ? '127.0.0.1' : undefined, () => console.log(`TTT running → http://localhost:${PORT}`));

function normalizeShortlinkSlug(value) {
    return String(value || '').trim().toLowerCase();
}

function validateShortlinks(value) {
    if (!Array.isArray(value) || value.length > 500) throw new Error('Invalid short links');
    const seen = new Set();
    return value.map(item => {
        const slug = normalizeShortlinkSlug(item.slug);
        if (!/^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/.test(slug)) throw new Error(`Invalid endpoint: ${slug || 'empty'}`);
        if (seen.has(slug)) throw new Error(`Endpoint already exists: ${slug}`);
        seen.add(slug);
        let target;
        try { target = new URL(String(item.target || '').trim()); } catch { throw new Error(`Invalid destination for ${slug}`); }
        if (target.protocol !== 'https:') throw new Error('Destination must use https://');
        if (target.hostname === 'talkthetaste.com' && target.pathname.startsWith('/onedrive/')) throw new Error('A short link cannot redirect to another short link');
        return {
            slug,
            target: target.href,
            enabled: item.enabled !== false,
            createdAt: Number(item.createdAt) || Date.now(),
            updatedAt: Number(item.updatedAt) || Date.now(),
        };
    });
}

function isOneDriveConfigured(env) {
    const status = oneDriveEnvStatus(env);
    return Object.values(status).every(Boolean);
}

function oneDriveEnvStatus(env) {
    return {
        MS_TENANT_ID: Boolean(env.MS_TENANT_ID),
        MS_CLIENT_ID: Boolean(env.MS_CLIENT_ID),
        MS_CLIENT_SECRET: Boolean(env.MS_CLIENT_SECRET),
        ONEDRIVE_USER: Boolean(env.ONEDRIVE_USER),
    };
}

async function graphAccessToken(env) {
    const body = new URLSearchParams({
        client_id: env.MS_CLIENT_ID,
        client_secret: env.MS_CLIENT_SECRET,
        scope: 'https://graph.microsoft.com/.default',
        grant_type: 'client_credentials',
    });
    const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env.MS_TENANT_ID)}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error_description || 'Microsoft Graph token request failed');
    return data.access_token;
}

async function graphChildren(env, token, folderPath) {
    return graphChildrenByPath(env, token, folderPath, 200);
}

async function graphChildrenByPath(env, token, folderPath, top = 200) {
    const encodedPath = folderPath.split('/').map(encodeURIComponent).join('/');
    return graphCollection(`${graphDriveBase(env)}/root:/${encodedPath}:/children?$top=${top}&select=id,name,file,folder,image,video,size,lastModifiedDateTime`, token, top);
}

async function graphChildrenById(env, token, id, top = 200) {
    return graphCollection(`${graphDriveBase(env)}/items/${encodeURIComponent(id)}/children?$top=${top}&select=id,name,file,folder,image,video,size,lastModifiedDateTime`, token, top);
}

async function graphCollection(url, token, maxItems = 200) {
    const items = [];
    let next = url;
    while (next && items.length < maxItems) {
        const data = await graphJson(next, token);
        items.push(...(data.value || []));
        next = data['@odata.nextLink'];
    }
    return items.slice(0, maxItems);
}

async function graphJson(url, token) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error?.message || `Microsoft Graph request failed: ${response.status}`);
    return data;
}

function graphDriveBase(env) {
    return `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env.ONEDRIVE_USER)}/drive`;
}

async function graphMediaRedirect(req, res, mode) {
    try {
        if (!isOneDriveConfigured(process.env)) return res.status(503).json({ error: 'OneDrive portfolio is not configured' });
        const id = req.query.id;
        if (!id) return res.status(400).json({ error: 'Missing media id' });
        const token = await graphAccessToken(process.env);
        const endpoint = mode === 'thumbnail'
            ? `${graphDriveBase(process.env)}/items/${encodeURIComponent(id)}/thumbnails/0/large/content`
            : `${graphDriveBase(process.env)}/items/${encodeURIComponent(id)}/content`;
        const response = await fetch(endpoint, {
            headers: { Authorization: `Bearer ${token}` },
            redirect: 'manual',
        });
        const location = response.headers.get('Location');
        if (location) {
            res.set('Cache-Control', 'public, max-age=1800');
            return res.redirect(302, location);
        }
        if (!response.ok) return res.status(response.status).json({ error: `Microsoft Graph media request failed: ${response.status}` });
        res.set('Cache-Control', 'public, max-age=1800');
        res.set('Content-Type', response.headers.get('Content-Type') || 'application/octet-stream');
        return Readable.fromWeb(response.body).pipe(res);
    } catch (error) {
        return res.status(502).json({ error: error.message || 'Media request failed' });
    }
}

function isImageItem(item) {
    return item.file && (item.image || /^image\//i.test(item.file.mimeType || ''));
}

function isVideoItem(item) {
    return item.file && (item.video || /^video\//i.test(item.file.mimeType || ''));
}

function mediaSummary(item, type) {
    return {
        id: item.id,
        name: item.name,
        type,
        mimeType: item.file?.mimeType || '',
        size: item.size || 0,
        updatedAt: item.lastModifiedDateTime || '',
        url: `/api/portfolio/media?id=${encodeURIComponent(item.id)}`,
        thumb: `/api/portfolio/thumb?id=${encodeURIComponent(item.id)}`,
    };
}

async function findBannerMedia(env, token, children) {
    const bannerFile = children.find(item => item.file && bannerName(item.name) && (isImageItem(item) || isVideoItem(item)));
    if (bannerFile) return mediaSummary(bannerFile, isVideoItem(bannerFile) ? 'Videography' : 'Photography');
    const bannerFolder = children.find(item => item.folder && bannerName(item.name));
    if (!bannerFolder) return null;
    const files = await graphChildrenById(env, token, bannerFolder.id, 20);
    const item = files.find(file => isImageItem(file) || isVideoItem(file));
    return item ? mediaSummary(item, isVideoItem(item) ? 'Videography' : 'Photography') : null;
}

async function firstMediaFromFolder(env, token, folderId, type) {
    const items = await graphChildrenById(env, token, folderId, 12);
    const item = items.find(file => type === 'Photography' ? isImageItem(file) : isVideoItem(file));
    return item ? mediaSummary(item, type) : null;
}

function bannerName(name) {
    return String(name || '').replace(/\.[^.]+$/, '').toLowerCase() === 'banner';
}

function mediaCountText(imageCount, videoCount) {
    const parts = [];
    if (imageCount) parts.push(`${imageCount} photo${imageCount === 1 ? '' : 's'}`);
    if (videoCount) parts.push(`${videoCount} video${videoCount === 1 ? '' : 's'}`);
    return parts.length ? parts.join(' and ') : 'Client portfolio media';
}

function readMemoryCache(key) {
    const entry = memoryCache.get(key);
    if (!entry || Date.now() > entry.expiresAt) {
        memoryCache.delete(key);
        return null;
    }
    return entry.value;
}

function writeMemoryCache(key, value, ttlMs) {
    memoryCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function cleanPath(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    try {
        const url = text.startsWith('http') ? new URL(text) : new URL(text, 'https://talkthetaste.com');
        return `${url.pathname}${url.search}`.slice(0, 300);
    } catch {
        return text.startsWith('/') ? text.slice(0, 300) : `/${text}`.slice(0, 300);
    }
}

function simpleVisitorId(ip, now) {
    const day = now.toISOString().slice(0, 10);
    let hash = 0;
    const value = `${day}:${ip || ''}`;
    for (let i = 0; i < value.length; i += 1) {
        hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0;
    }
    return Math.abs(hash).toString(36).padStart(8, '0').slice(0, 12);
}

function cleanMetrics(value) {
    const metrics = value && typeof value === 'object' ? value : {};
    return {
        loadMs: cleanNumber(metrics.loadMs),
        domMs: cleanNumber(metrics.domMs),
        ttfbMs: cleanNumber(metrics.ttfbMs),
        transferSize: cleanNumber(metrics.transferSize),
        encodedBodySize: cleanNumber(metrics.encodedBodySize),
    };
}

function cleanNumber(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) return 0;
    return Math.round(number);
}

function isLikelyBot(userAgent) {
    return /bot|crawler|spider|preview|facebookexternalhit|whatsapp|slackbot|discordbot|linkedinbot|twitterbot|telegrambot/i.test(userAgent || '');
}

function deviceType(userAgent) {
    if (/ipad|tablet/i.test(userAgent)) return 'Tablet';
    if (/mobi|iphone|android/i.test(userAgent)) return 'Mobile';
    return 'Desktop';
}

function browserName(userAgent) {
    if (/edg\//i.test(userAgent)) return 'Edge';
    if (/chrome|crios/i.test(userAgent) && !/edg\//i.test(userAgent)) return 'Chrome';
    if (/safari/i.test(userAgent) && !/chrome|crios|android/i.test(userAgent)) return 'Safari';
    if (/firefox|fxios/i.test(userAgent)) return 'Firefox';
    return 'Other';
}

function osName(userAgent) {
    if (/iphone|ipad|ios/i.test(userAgent)) return 'iOS';
    if (/android/i.test(userAgent)) return 'Android';
    if (/mac os x|macintosh/i.test(userAgent)) return 'macOS';
    if (/windows/i.test(userAgent)) return 'Windows';
    if (/linux/i.test(userAgent)) return 'Linux';
    return 'Other';
}
