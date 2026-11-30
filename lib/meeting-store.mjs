import {initStore} from './booking-store.mjs';
import security from './security.cjs';
import {graphTime} from './booking-time.mjs';
export function operationMatches(kind,expected,a){
 if(kind==='reschedule')return graphTime(a.startDateTime||a.start)===Date.parse(expected.start)&&graphTime(a.endDateTime||a.end)===Date.parse(expected.end);
 const c=(a.customers||[]).find(c=>c.customerId===expected.customerId);
 const answers=values=>JSON.stringify((values||[]).map(q=>[q.questionId,q.answer||'',q.selectedOptions||[]]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 return Boolean(c&&c.name===expected.name&&String(c.emailAddress).toLowerCase()===expected.email.toLowerCase()&&security.normalizePhone(c.phone)===expected.phone&&String(c.notes||'')===expected.customerNotes&&answers(c.customQuestionAnswers)===answers(expected.answers));
}
const initialized=new WeakMap();
export async function initMeetingStore(db){
 if(initialized.has(db))return initialized.get(db);
 const ready=initialize(db);initialized.set(db,ready);
 try{await ready;}catch(error){initialized.delete(db);throw error;}
}
async function initialize(db){
 await initStore(db);
 await db.exec(`CREATE TABLE IF NOT EXISTS booking_calendar (appointment_id TEXT PRIMARY KEY,snapshot TEXT NOT NULL,fingerprint TEXT NOT NULL,state TEXT NOT NULL,last_seen INTEGER NOT NULL,missing_since INTEGER);
CREATE TABLE IF NOT EXISTS booking_history (id TEXT PRIMARY KEY,appointment_id TEXT NOT NULL,kind TEXT NOT NULL,previous_start TEXT,previous_end TEXT,start TEXT,end TEXT,origin TEXT NOT NULL,details TEXT NOT NULL,created INTEGER NOT NULL,notification TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS booking_history_appointment ON booking_history(appointment_id,created);
CREATE TABLE IF NOT EXISTS booking_sync_state (id TEXT PRIMARY KEY,last_started INTEGER,last_success INTEGER,last_error TEXT);
CREATE TABLE IF NOT EXISTS booking_meeting_urls (token TEXT PRIMARY KEY,appointment_id TEXT NOT NULL,target TEXT NOT NULL,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS booking_meeting_url_appointment ON booking_meeting_urls(appointment_id);
CREATE TABLE IF NOT EXISTS booking_admin_operations (id TEXT PRIMARY KEY,reference TEXT NOT NULL,kind TEXT NOT NULL,fingerprint TEXT NOT NULL,state TEXT NOT NULL,result TEXT,created INTEGER NOT NULL);`);
}
export const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
export async function stableReference(value){const h=(await digest(value)).slice(0,32).split('');h[12]='4';h[16]='8';return [h.slice(0,8).join(''),h.slice(8,12).join(''),h.slice(12,16).join(''),h.slice(16,20).join(''),h.slice(20).join('')].join('-');}
