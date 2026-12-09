import {enrichConsultations} from './consultation-presentation.mjs';
import {initStore} from './booking-store.mjs';
import {sendWhatsApp} from './callmebot.mjs';
import {recordWhatsAppResult,whatsappReasons} from './whatsapp-diagnostics.mjs';
import {initMeetingStore} from './meeting-store.mjs';

export async function saveBookingContact(db, id, input, service, context, now, requested = {}, metadata = {}) {
  const details = {name: input.name, email: input.email, phone: input.phone, company: input.company,
    notes: input.notes, answers: input.answers.map(a => ({question: a.question, answer: a.answer || a.selectedOptions.join(', ')})),
    service, context, ...(metadata.assignedStaff?{assignedStaff:metadata.assignedStaff}:{}),...(metadata.source==='admin'?{source:'admin',authorizationBasis:'admin_arranged',authorizedAt:new Date(now).toISOString()}:{source:'website',consentAt:new Date(now).toISOString()}), ...(metadata.marketing?{marketing:metadata.marketing}:{}),...(metadata.marketingWithdrawalHash?{marketingWithdrawalHash:metadata.marketingWithdrawalHash}:{}),...(metadata.attribution?{attribution:metadata.attribution}:{}), requested};
  await db.prepare("INSERT OR IGNORE INTO booking_contacts (id,details,notification) VALUES (?,?,'pending')").bind(id, JSON.stringify(details)).run();
}

export async function notifyConfirmedBooking(db, id, env, options = {}) {
  // A database claim prevents repeated status checks and concurrent requests from sending twice.
  // Failed/ambiguous deliveries are recorded for the admin, never automatically retried.
  try {
    const row = await db.prepare("SELECT a.state,a.result,c.details,c.notification FROM booking_attempts a JOIN booking_contacts c ON c.id=a.id WHERE a.id=?").bind(id).first();
    if (!row || row.state !== 'confirmed' || !['pending', 'not_configured'].includes(row.notification)) return;
    if (!env.CALLMEBOT_PHONE || !env.CALLMEBOT_APIKEY) {
      await db.prepare("UPDATE booking_contacts SET notification='not_configured' WHERE id=? AND notification='pending'").bind(id).run();
      return;
    }
    const claim = await db.prepare("UPDATE booking_contacts SET notification='sending' WHERE id=? AND notification IN ('pending','not_configured')").bind(id).run();
    if (claim.meta.changes !== 1) return;
    const contact = JSON.parse(row.details), result = JSON.parse(row.result);
    const when = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Dubai', dateStyle: 'full', timeStyle: 'short'}).format(new Date(result.start));
    const text = [contact.meetingMode?'New Talk The Taste meeting created':'New Talk The Taste consultation booked', `${contact.service || 'Free Marketing Consultation'}`,
      contact.meetingMode&&`Meeting type: ${{now:'Meet now',custom:'Custom time',available:'Booking slot'}[contact.meetingMode]||contact.meetingMode}`,
      contact.meetingMode&&`Attendee invitation: ${contact.inviteAttendee?'Requested':'Not requested (link only)'}`,
      `When: ${when} (Dubai, UAE · UTC+4)`, `Name: ${contact.name}`, `Email: ${contact.email}`, `Phone: ${contact.phone}`,
      contact.company && `Company: ${contact.company}`, contact.context && `Interest: ${contact.context}`,
      ...contact.answers.filter(a => a.answer).map(a => `${a.question}: ${a.answer}`),
      contact.notes && `Notes: ${contact.notes.slice(0, 500)}`, `Reference: ${id}`].filter(Boolean).join('\n');
    const sent = await sendWhatsApp(env, text, options);
    await recordWhatsAppResult(db,id,sent);
    await db.prepare('UPDATE booking_contacts SET notification=? WHERE id=?').bind(sent.ok ? 'queued' : 'unconfirmed', id).run();
  } catch { console.error('booking_notification_unavailable'); }
}

export async function listConsultations(db, url, now = Date.now()) {
  if (!db) return {available: false, items: [], total: 0, nextOffset: null};
  await initMeetingStore(db);
  const {where,args,order,offset}=consultationSelection(url,now);
  const total = await db.prepare(`SELECT count(*) AS total FROM booking_attempts a LEFT JOIN booking_contacts c ON c.id=a.id WHERE ${where}`).bind(...args).first();
  const upcoming = await db.prepare("SELECT count(*) AS total FROM booking_attempts WHERE state='confirmed' AND COALESCE(json_extract(result,'$.end'),json_extract(result,'$.start')) >= ?").bind(new Date(now).toISOString()).first();
  const rows = await db.prepare(`SELECT a.id,a.state,a.result,a.created,c.details,c.notification,n.reason,n.status AS provider_status,l.details AS meeting_link FROM booking_attempts a LEFT JOIN booking_contacts c ON c.id=a.id LEFT JOIN booking_notification_diagnostics n ON n.id=a.id LEFT JOIN booking_links l ON l.id=a.id WHERE ${where} ORDER BY ${order} LIMIT 51 OFFSET ?`).bind(...args, offset).all();
  const items = await Promise.all(rows.results.slice(0, 50).map(async row => {
    const result = JSON.parse(row.result || '{}'), contact = JSON.parse(row.details || '{}');
    const link=JSON.parse(row.meeting_link||'{}');
    const changes=link.appointmentId?await db.prepare("SELECT kind,previous_start,start,created,origin FROM booking_history WHERE appointment_id=? AND kind IN ('rescheduled','cancelled','created') ORDER BY created DESC LIMIT 20").bind(link.appointmentId).all():{results:[]};
    const alert=link.appointmentId?await db.prepare("SELECT h.notification,n.reason,n.status FROM booking_history h LEFT JOIN booking_notification_diagnostics n ON n.id='event:'||h.id WHERE h.appointment_id=? AND h.notification!='suppressed' ORDER BY h.created DESC LIMIT 1").bind(link.appointmentId).first():null;
    const duplicates=contact.email&&contact.inviteAttendee!==false?await db.prepare("SELECT COUNT(DISTINCT json_extract(l.details,'$.appointmentId')) AS count FROM booking_attempts a JOIN booking_contacts c ON c.id=a.id JOIN booking_links l ON l.id=a.id WHERE a.state='confirmed' AND lower(json_extract(c.details,'$.email'))=lower(?) AND COALESCE(json_extract(a.result,'$.end'),json_extract(a.result,'$.start')) >= ?").bind(contact.email,new Date(now).toISOString()).first():null;
    return {reference: row.id, state: row.state, createdAt: new Date(row.created).toISOString(),confirmedAt:result.confirmedAt||(result.metaConfirmedAt?new Date(result.metaConfirmedAt*1000).toISOString():null),
      start: result.start || contact.requested?.start || null, end: result.end || contact.requested?.end || null, timeZone: result.timeZone || contact.requested?.timeZone || 'Asia/Dubai',
      contact,source:contact.source||'website',possibleDuplicate:Number(duplicates?.count||0)>1,history:changes.results.map(c=>({kind:c.kind,previousStart:c.previous_start,start:c.start,origin:c.origin,detectedAt:new Date(c.created).toISOString()})),notification:alert?.notification||row.notification||'legacy',notificationDetail:(alert?.reason||row.reason)?{reason:alert?.reason||row.reason,status:alert?.status||row.provider_status,description:whatsappReasons[alert?.reason||row.reason]||'Delivery is unconfirmed.'}:null};
  }));
  const synced=await db.prepare('SELECT last_success,last_error FROM booking_sync_state ORDER BY last_started DESC LIMIT 1').first();
  return {available: true, items:await enrichConsultations(db,items), total: total.total, upcoming: upcoming.total, nextOffset: rows.results.length > 50 ? offset + 50 : null,sync:{lastSuccess:synced?.last_success?new Date(synced.last_success).toISOString():null,error:synced?.last_error||null}};
}

export function consultationSelection(url,now=Date.now()){
  const filter = url.searchParams.get('filter') || 'upcoming';
  const offset = Math.max(0, Math.min(100000, Math.floor(Number(url.searchParams.get('offset')) || 0)));
  const search = String(url.searchParams.get('search') || '').trim().slice(0, 160);
  let where = '1=1';
  const args = [];
  if (filter === 'upcoming') { where = "a.state='confirmed' AND COALESCE(json_extract(a.result,'$.end'),json_extract(a.result,'$.start')) >= ?"; args.push(new Date(now).toISOString()); }
  if (filter === 'attention') where = "a.state IN ('pending','uncertain')";
  if (search) { where += " AND (instr(lower(COALESCE(c.details,'')),lower(?))>0 OR instr(lower(a.id),lower(?))>0)"; args.push(search, search); }
  const requestedState=url.searchParams.get('status');
  if(['confirmed','cancelled','pending','uncertain','rejected'].includes(requestedState)){where+=' AND a.state=?';args.push(requestedState);}
  if(requestedState==='rescheduled')where+=" AND EXISTS (SELECT 1 FROM booking_links sl JOIN booking_history sh ON sh.appointment_id=json_extract(sl.details,'$.appointmentId') WHERE sl.id=a.id AND sh.kind='rescheduled')";
  if(['attended','no_show'].includes(requestedState)){where+=" AND (CASE WHEN json_extract(c.details,'$.crmSnapshot.appointmentStatus') IN ('ATTENDED','NO_SHOW') THEN lower(json_extract(c.details,'$.crmSnapshot.appointmentStatus')) ELSE json_extract(c.details,'$.workflow.attendance') END)=?";args.push(requestedState);}
  if(['qualified','unqualified'].includes(requestedState)){where+=" AND (CASE WHEN json_extract(c.details,'$.crmSnapshot.stage')='NOT_QUALIFIED' THEN 'unqualified' ELSE json_extract(c.details,'$.workflow.qualification') END)=?";args.push(requestedState);}
  for(const [param,operator] of [['since','>='],['until','<']]){const value=url.searchParams.get(param);if(value&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))){where+=' AND a.created'+operator+'?';args.push(Date.parse(value+'T00:00:00+04:00')+(param==='until'?86400000:0));}}
  const order={created_desc:'a.created DESC,a.id',created_asc:'a.created ASC,a.id',meeting_asc:"COALESCE(json_extract(a.result,'$.start'),json_extract(c.details,'$.requested.start')) ASC,a.id",meeting_desc:"COALESCE(json_extract(a.result,'$.start'),json_extract(c.details,'$.requested.start')) DESC,a.id"}[url.searchParams.get('sort')]||'a.created DESC,a.id';
  return {where,args,order,offset};
}
