import {initMeetingStore} from "./meeting-store.mjs";
const schema=`CREATE TABLE IF NOT EXISTS crm_outbox (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('booking.confirmed','booking.rescheduled','booking.cancelled','booking.marketing_withdrawn')),
  dedupe_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','delivered','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 20,
  next_attempt_at INTEGER NOT NULL,
  lease_owner TEXT,
  lease_until INTEGER,
  last_attempt_at INTEGER,
  last_status INTEGER,
  last_error TEXT,
  delivered_at INTEGER,
  failed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- Events of one booking are numbered so they are delivered strictly in order.
CREATE UNIQUE INDEX IF NOT EXISTS crm_outbox_booking_seq ON crm_outbox (booking_id, seq);
-- The same logical event can be queued only once, however often it is requested.
CREATE UNIQUE INDEX IF NOT EXISTS crm_outbox_booking_dedupe ON crm_outbox (booking_id, dedupe_key);
CREATE INDEX IF NOT EXISTS crm_outbox_due ON crm_outbox (status, next_attempt_at);

-- Short delivery history for troubleshooting. Never holds payloads or contact details.
CREATE TABLE IF NOT EXISTS crm_outbox_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  outbox_id TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  duration_ms INTEGER,
  outcome TEXT NOT NULL,
  http_status INTEGER,
  error TEXT
);
CREATE INDEX IF NOT EXISTS crm_outbox_attempts_outbox ON crm_outbox_attempts (outbox_id, id);

CREATE TABLE IF NOT EXISTS booking_crm_receipts (booking_id TEXT PRIMARY KEY,lead_reference TEXT,appointment_reference TEXT,last_received INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS attribution_visits (session_id TEXT PRIMARY KEY,first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL,details TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS attribution_visits_date ON attribution_visits(first_seen);
CREATE INDEX IF NOT EXISTS booking_attempts_created_state ON booking_attempts(created,state);
CREATE TABLE IF NOT EXISTS advertising_report_cache (id TEXT PRIMARY KEY,details TEXT NOT NULL,updated INTEGER NOT NULL);
`;
const ready=new WeakMap();
export async function initConsultationStore(db){
 if(!db)throw Error("Booking storage unavailable");
 if(ready.has(db))return ready.get(db);
 const task=(async()=>{await initMeetingStore(db);for(const statement of schema.replace(/--[^\n]*/g,'').split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();})();
 ready.set(db,task);try{await task;}catch(error){ready.delete(db);throw error;}
}
