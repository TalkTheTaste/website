// Durable website -> CRM delivery queue backed by D1 (SQLite in Node previews and tests).
//
// Guarantees
//  * An event is stored before anything is sent, so CRM downtime can never affect a booking.
//  * Delivery is at-least-once. The CRM treats a repeated booking id/event id as a duplicate.
//  * Events of one booking are delivered strictly in order (seq), so a cancellation can never
//    overtake the confirmation it refers to.
//  * A delivery is claimed with an expiring lease. If a Worker is terminated mid-send, the lease
//    lapses and any later run (cron, opportunistic drain, manual) picks the event up again.
//  * Temporary failures back off up to 6 hours between attempts for about three days.
//    Permanent rejections and exhausted events become `failed`, stay visible and can be re-queued.

export const MAX_ATTEMPTS = 20;
export const LEASE_MS = 120_000;
export const REQUEST_TIMEOUT_MS = 10_000;
const BACKOFF_BASE_MS = 30_000;
const BACKOFF_CAP_MS = 6 * 3_600_000;
const RETENTION_MS = 30 * 86_400_000;

/** Event type the CRM only understands from the version that ships consent withdrawal (ttt-portal commit 37fc891). */
export const WITHDRAWN_TYPE = 'booking.marketing_withdrawn';
/** A withdrawal is a privacy request: it is retried (with bounded back-off) until the CRM acknowledges it. It never becomes `failed` by running out of attempts. */
export const WITHDRAWAL_MAX_ATTEMPTS = 1_000_000;
/** A pending withdrawal is reported as needing attention once it has been tried this often or has waited this long. */
export const WITHDRAWAL_ATTENTION_ATTEMPTS = 5;
export const WITHDRAWAL_ATTENTION_MS = 6 * 3_600_000;
/** True only when the operator has confirmed the deployed CRM understands the withdrawal event. Off by default: nothing is sent to an unsupported CRM. */
export const withdrawalsEnabled = env => ['1', 'true', 'on', 'yes'].includes(String(env?.CRM_WITHDRAWAL_EVENTS || '').trim().toLowerCase());

const hex = buffer => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');

/** HMAC-SHA256 over `${timestamp}.${body}`, hex encoded. This is exactly what the CRM verifies. */
export async function signBody(secret, timestamp, body) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${body}`)));
}

/** Returns the CRM endpoint settings, or null when the connection has not been configured. */
import {resourceProblem} from './environment.mjs';
export function crmConfig(env = {}) {
  const url = String(env.CRM_BOOKING_WEBHOOK_URL || '').trim();
  const secret = String(env.CRM_BOOKING_WEBHOOK_SECRET || '').trim();
  if (!url || secret.length < 16) return null;
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) return null;
  return {url: parsed.href, secret};
}

/** Delay before the next attempt. `attempts` is the number of attempts already made. */
export function backoffMs(attempts, retryAfterMs = 0, random = Math.random) {
  const exponential = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
  const jittered = Math.round(exponential * (0.85 + random() * 0.3));
  return Math.min(BACKOFF_CAP_MS, Math.max(jittered, retryAfterMs));
}

function classify(status, retryAfter) {
  if (status >= 200 && status < 300) return {ok: true};
  const retryAfterMs = Number.isFinite(retryAfter) ? Math.max(0, retryAfter) * 1000 : 0;
  if (status === 408 || status === 425 || status === 429 || status >= 500) return {retry: true, error: `crm_http_${status}`, retryAfterMs};
  // A wrong secret, a rotated address or a redirect is fixed by someone later; keep trying slowly rather than losing the event.
  if ([301, 302, 303, 307, 308, 401, 403, 404].includes(status)) return {retry: true, error: status === 401 || status === 403 ? 'crm_rejected_credentials' : `crm_http_${status}`, retryAfterMs: Math.max(retryAfterMs, 3_600_000)};
  // Any other 4xx means the CRM understood the event and refused it. Retrying cannot help.
  return {retry: false, error: `crm_http_${status}`};
}

/** Sends one stored event. Never throws; reports what happened. */
export async function sendEvent(row, config, {fetch: request = globalThis.fetch, now = Date.now} = {}) {
  const started = now();
  const timestamp = String(Math.floor(started / 1000));
  try {
    const signature = await signBody(config.secret, timestamp, row.payload);
    const response = await request(config.url, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        'X-TTT-Timestamp': timestamp,
        'X-TTT-Signature': 'sha256=' + signature,
        'X-TTT-Event-Id': row.id,
        'Idempotency-Key': row.id,
        'User-Agent': 'TalkTheTaste-Website/1.0'
      },
      body: row.payload,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    const status = response.status;
    const verdict = classify(status, Number(response.headers?.get?.('retry-after')));
    if (verdict.ok) {
      let answer;try { answer=await response.json(); } catch {}
      if(answer?.received!==true)return {status,retry:true,error:'crm_unacknowledged',retryAfterMs:600000,ms:now()-started};
      const reference=value=>typeof value==='string'&&/^[a-z0-9_-]{1,120}$/i.test(value)?value:null;
      return {status,...verdict,leadReference:reference(answer.lead),appointmentReference:reference(answer.appointment),ms:now()-started};
    }
    try { await response.body?.cancel(); } catch {}
    return {status,...verdict,ms:now()-started};
  } catch (error) {
    const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    // Only the error class is kept. The address contains a secret token and must never be logged or stored.
    return {status: null, retry: true, error: timeout ? 'crm_timeout' : 'crm_network_error', ms: now() - started};
  }
}

/**
 * Queues an event once. Re-requesting the same (booking, dedupeKey) returns the existing event.
 * `fields` is merged into the body; type, bookingId, eventId and occurredAt are managed here.
 */
export async function enqueueEvent(db, {bookingId, type, dedupeKey, eventId, fields = {}, now = Date.now(), exactAt = null, maxAttempts = MAX_ATTEMPTS}) {
  const lookup = () => db.prepare('SELECT id,seq,status FROM crm_outbox WHERE booking_id = ? AND dedupe_key = ?').bind(bookingId, dedupeKey).first();
  for (let round = 0; round < 8; round++) {
    const existing = await lookup();
    if (existing) return {id: existing.id, seq: existing.seq, created: false};
    const last = await db.prepare('SELECT COALESCE(MAX(seq),0) AS seq, COALESCE(MAX(occurred_at),0) AS occurred FROM crm_outbox WHERE booking_id = ?').bind(bookingId).first();
    const seq = last.seq + 1;
    // Strictly increasing so the CRM never mistakes a later event for an older one.
    // `exactAt` is for events whose time is a fact that must not move (a consent withdrawal): the CRM compares it with when each booking was confirmed.
    const occurredAt = Number.isFinite(exactAt) ? exactAt : Math.max(now, last.occurred + 1);
    const payload = JSON.stringify({type, bookingId, eventId, occurredAt: new Date(occurredAt).toISOString(), ...fields});
    const result = await db.prepare('INSERT OR IGNORE INTO crm_outbox (id,booking_id,seq,type,dedupe_key,payload,occurred_at,status,attempts,max_attempts,next_attempt_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,\'pending\',0,?,?,?,?)')
      .bind(eventId, bookingId, seq, type, dedupeKey, payload, occurredAt, maxAttempts, now, now, now).run();
    if (result.meta.changes === 1) return {id: eventId, seq, created: true};
    // Lost a race for this seq (or for the same event). The next loop either finds the event or takes the next seq.
  }
  throw new Error('crm_enqueue_contended');
}

const dueWhere = `((o.status = 'pending' AND o.next_attempt_at <= ?) OR (o.status = 'sending' AND o.lease_until < ?))
  AND NOT EXISTS (SELECT 1 FROM crm_outbox p WHERE p.booking_id = o.booking_id AND p.seq < o.seq AND p.status <> 'delivered' AND p.type <> '${WITHDRAWN_TYPE}'
    AND (p.status <> 'failed' OR o.type <> '${WITHDRAWN_TYPE}'))
  AND (o.type <> '${WITHDRAWN_TYPE}' OR ?)`;

async function claim(db, id, owner, now) {
  const result = await db.prepare(`UPDATE crm_outbox SET status='sending', lease_owner=?, lease_until=?, attempts=attempts+1, last_attempt_at=?, updated_at=?
    WHERE id=? AND ((status='pending' AND next_attempt_at<=?) OR (status='sending' AND lease_until<?))`).bind(owner, now + LEASE_MS, now, now, id, now, now).run();
  return result.meta.changes === 1;
}

async function log(db, row, outcome, outcomeInfo, started) {
  try {
    await db.prepare('INSERT INTO crm_outbox_attempts (outbox_id,attempt,started_at,duration_ms,outcome,http_status,error) VALUES (?,?,?,?,?,?,?)')
      .bind(row.id, row.attempts, started, outcomeInfo.ms ?? null, outcome, outcomeInfo.status ?? null, outcomeInfo.error ?? null).run();
  } catch { /* history is best effort */ }
}

/**
 * Delivers everything that is due. Safe to run from several places at once: each event is claimed
 * atomically, so overlapping runs never send the same event twice at the same time.
 */
export async function processOutbox(db, env, {fetch: request = globalThis.fetch, now = Date.now, limit = 25, budgetMs = 20_000, random = Math.random} = {}) {
  const config = crmConfig(env);
  const summary = {configured: Boolean(config), claimed: 0, delivered: 0, retrying: 0, failed: 0, skipped: 0};
  if (!config) return summary;
  // Deployment identity: a staging database only ever talks to its own CRM, and staging code never works on another database's outbox.
  const wrong = await resourceProblem(env, 'crmHost', new URL(config.url).hostname);
  if (wrong) { console.error('crm_environment_refused', wrong); return {...summary, paused: wrong}; }
  const owner = crypto.randomUUID();
  const withdrawals = withdrawalsEnabled(env) ? 1 : 0; // a held withdrawal stays queued (and keeps later events of that booking behind it) until the flag is on
  const startedClock = Date.now();
  while (summary.claimed < limit && Date.now() - startedClock < budgetMs) {
    const at = now();
    const {results} = await db.prepare(`SELECT o.id FROM crm_outbox o WHERE ${dueWhere} ORDER BY o.next_attempt_at, o.seq LIMIT 10`).bind(at, at, withdrawals).all();
    if (!results.length) break;
    let progressed = false;
    for (const {id} of results) {
      if (summary.claimed >= limit) break;
      const claimedAt = now();
      if (!await claim(db, id, owner, claimedAt)) { summary.skipped++; continue; }
      progressed = true;
      summary.claimed++;
      const row = await db.prepare('SELECT * FROM crm_outbox WHERE id = ?').bind(id).first();
      let outcome = await sendEvent(row, config, {fetch: request, now});
      // An older CRM answers an event type it does not know with a permanent-looking 4xx. A withdrawal must never be dropped for that: keep it, slowly, and keep it visible.
      if (row.type === WITHDRAWN_TYPE && !outcome.ok && !outcome.retry) outcome = {...outcome, retry: true, error: 'crm_withdrawal_refused_' + outcome.status, retryAfterMs: 3_600_000};
      const finishedAt = now();
      let update;
      if (outcome.ok) {
        update = db.prepare("UPDATE crm_outbox SET status='delivered', delivered_at=?, last_status=?, last_error=NULL, lease_owner=NULL, lease_until=NULL, updated_at=? WHERE id=? AND lease_owner=? AND status='sending'").bind(finishedAt, outcome.status, finishedAt, id, owner);
        summary.delivered++;
      } else if (!outcome.retry || (row.type !== WITHDRAWN_TYPE && row.attempts >= row.max_attempts)) {
        update = db.prepare("UPDATE crm_outbox SET status='failed', failed_at=?, last_status=?, last_error=?, lease_owner=NULL, lease_until=NULL, updated_at=? WHERE id=? AND lease_owner=? AND status='sending'").bind(finishedAt, outcome.status, outcome.error, finishedAt, id, owner);
        summary.failed++;
      } else {
        update = db.prepare("UPDATE crm_outbox SET status='pending', next_attempt_at=?, last_status=?, last_error=?, lease_owner=NULL, lease_until=NULL, updated_at=? WHERE id=? AND lease_owner=? AND status='sending'").bind(finishedAt + backoffMs(row.attempts, outcome.retryAfterMs || 0, random), outcome.status, outcome.error, finishedAt, id, owner);
        summary.retrying++;
      }
      // If this update is lost (lease expired and another run took over) the event is simply sent again; the CRM deduplicates.
      const saved=await update.run();
      if(saved.meta.changes&&outcome.ok&&(outcome.leadReference||outcome.appointmentReference))await db.prepare("INSERT INTO booking_crm_receipts (booking_id,lead_reference,appointment_reference,last_received) VALUES (?,?,?,?) ON CONFLICT(booking_id) DO UPDATE SET lead_reference=COALESCE(excluded.lead_reference,booking_crm_receipts.lead_reference),appointment_reference=COALESCE(excluded.appointment_reference,booking_crm_receipts.appointment_reference),last_received=excluded.last_received").bind(row.booking_id,outcome.leadReference,outcome.appointmentReference,finishedAt).run();
      await log(db, row, outcome.ok ? 'delivered' : outcome.retry ? 'retry' : 'rejected', outcome, claimedAt);
    }
    if (!progressed) break;
  }
  return summary;
}

/**
 * State of consent withdrawals, for the administrator. `state`:
 *  ok               nothing waiting
 *  held             recorded on the website, not sent: the CRM_WITHDRAWAL_EVENTS flag is off (or the booking is not in the outbox yet)
 *  delivering       queued and being retried
 *  needs_attention  a queued withdrawal has been tried repeatedly or has waited for hours: the CRM refuses it (an older CRM answers 4xx), is unreachable, or rejects the credentials
 */
async function withdrawalSummary(db, env, now) {
  const flag = withdrawalsEnabled(env);
  const rows = (await db.prepare("SELECT status, attempts, created_at, last_error, last_status, last_attempt_at FROM crm_outbox WHERE type = ?").bind(WITHDRAWN_TYPE).all()).results;
  let awaitingQueue = 0;
  try {
    awaitingQueue = (await db.prepare("SELECT COUNT(*) AS n FROM booking_contacts c WHERE json_extract(c.details,'$.marketingWithdrawnAt') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM crm_outbox o WHERE o.booking_id = c.id AND o.type = ?)").bind(WITHDRAWN_TYPE).first()).n;
  } catch { /* booking_contacts is created by the booking store; ignore if absent */ }
  const open = rows.filter(r => r.status !== 'delivered');
  const stuck = flag ? open.filter(r => r.status === 'failed' || r.attempts >= WITHDRAWAL_ATTENTION_ATTEMPTS || now - r.created_at > WITHDRAWAL_ATTENTION_MS) : [];
  const last = open.filter(r => r.last_error).sort((a, b) => (b.last_attempt_at || 0) - (a.last_attempt_at || 0))[0];
  const oldest = open.reduce((min, r) => Math.min(min, r.created_at), Infinity);
  return {
    flag: flag ? 'on' : 'off',
    state: stuck.length ? 'needs_attention' : !flag && (open.length || awaitingQueue) ? 'held' : open.length || awaitingQueue ? 'delivering' : 'ok',
    pending: open.filter(r => r.status !== 'failed').length, delivered: rows.length - open.length, failed: open.filter(r => r.status === 'failed').length,
    needsAttention: stuck.length, awaitingQueue, oldestPendingAgeSeconds: Number.isFinite(oldest) ? Math.max(0, Math.round((now - oldest) / 1000)) : 0,
    refusedByCrm: open.filter(r => /^crm_withdrawal_refused_/.test(r.last_error || '')).length,
    lastError: last?.last_error || null, lastStatus: last?.last_status ?? null
  };
}

/** Operational view. Contains no names, emails, phone numbers or payloads. */
export async function outboxSummary(db, env, now = Date.now()) {
  const counts = Object.fromEntries((await db.prepare('SELECT status, COUNT(*) AS n FROM crm_outbox GROUP BY status').all()).results.map(r => [r.status, r.n]));
  const oldest = await db.prepare("SELECT MIN(created_at) AS at FROM crm_outbox WHERE status <> 'delivered'").first();
  const row = r => ({id: r.id, bookingId: r.booking_id, seq: r.seq, type: r.type, status: r.status, attempts: r.attempts, maxAttempts: r.max_attempts,
    needsAttention: r.type === WITHDRAWN_TYPE && r.status !== 'delivered' && (r.status === 'failed' || r.attempts >= WITHDRAWAL_ATTENTION_ATTEMPTS || now - r.created_at > WITHDRAWAL_ATTENTION_MS) && withdrawalsEnabled(env) || undefined,
    nextAttemptAt: r.status === 'pending' ? new Date(r.next_attempt_at).toISOString() : null, lastAttemptAt: r.last_attempt_at ? new Date(r.last_attempt_at).toISOString() : null,
    lastStatus: r.last_status, lastError: r.last_error, createdAt: new Date(r.created_at).toISOString(), failedAt: r.failed_at ? new Date(r.failed_at).toISOString() : null});
  const attention = (await db.prepare("SELECT * FROM crm_outbox WHERE status IN ('failed','pending','sending') AND (status='failed' OR attempts>0 OR next_attempt_at<?) ORDER BY (status='failed') DESC, created_at LIMIT 50").bind(now - 60_000).all()).results.map(row);
  const withdrawals = await withdrawalSummary(db, env, now);
  return {configured: Boolean(crmConfig(env)), withdrawals, counts: {pending: 0, sending: 0, delivered: 0, failed: 0, ...counts}, oldestUndeliveredAgeSeconds: oldest?.at ? Math.max(0, Math.round((now - oldest.at) / 1000)) : 0, attention};
}

/** Puts failed events (all, or one id) back in the queue. Returns how many were re-queued. */
export async function requeueFailed(db, {id, now = Date.now()} = {}) {
  const sql = "UPDATE crm_outbox SET status='pending', attempts=0, next_attempt_at=?, failed_at=NULL, last_error=NULL, lease_owner=NULL, lease_until=NULL, updated_at=? WHERE status='failed'" + (id ? ' AND id=?' : '');
  const result = await db.prepare(sql).bind(...(id ? [now, now, id] : [now, now])).run();
  return result.meta.changes;
}

/** Removes personal data from old delivered events and trims the attempt history. */
export async function pruneOutbox(db, now = Date.now()) {
  // Only acknowledged events lose their payload. A withdrawal carries no personal data and is kept as the proof of delivery; an unacknowledged one is never touched.
  await db.prepare(`UPDATE crm_outbox SET payload='{}' WHERE status='delivered' AND type <> '${WITHDRAWN_TYPE}' AND delivered_at < ? AND payload <> '{}'`).bind(now - RETENTION_MS).run();
  // Delivery diagnostics of a withdrawal that has not been acknowledged yet are kept for as long as it is open.
  await db.prepare(`DELETE FROM crm_outbox_attempts WHERE started_at < ? AND outbox_id NOT IN (SELECT id FROM crm_outbox WHERE type = '${WITHDRAWN_TYPE}' AND status <> 'delivered')`).bind(now - RETENTION_MS).run();
}

/** Delivery state per booking reference, for the admin consultations list. Never throws. A consent withdrawal is reported separately (`withdrawal`) so it never changes the state of the booking's own events. */
export async function crmStatusByBooking(db, ids, now = Date.now()) {
  if (!ids.length) return {};
  try {
    const marks = ids.map(() => '?').join(',');
    const rows = (await db.prepare(`SELECT booking_id, type, status, last_error, attempts, created_at FROM crm_outbox WHERE booking_id IN (${marks})`).bind(...ids).all()).results;
    const out = {};
    for (const r of rows) {
      const current = out[r.booking_id] ||= {state: 'delivered', events: 0, error: null};
      if (r.type === WITHDRAWN_TYPE) {
        const state = r.status === 'delivered' ? 'delivered' : r.status === 'failed' || r.attempts >= WITHDRAWAL_ATTENTION_ATTEMPTS || now - r.created_at > WITHDRAWAL_ATTENTION_MS ? 'needs_attention' : 'pending';
        current.withdrawal = {state, error: r.status === 'delivered' ? null : r.last_error};
        continue;
      }
      current.events++;
      const rank = {delivered: 0, pending: 1, sending: 1, failed: 2};
      const next = r.status === 'sending' ? 'pending' : r.status;
      if (rank[next] > rank[current.state]) current.state = next;
      if (r.status === 'failed' || (r.last_error && !current.error)) current.error = r.last_error;
    }
    return out;
  } catch { return {}; }
}
