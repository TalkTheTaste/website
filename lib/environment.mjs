// Deployment identity: keeps staging and production apart even if secrets, bindings or builds get mixed up.
//
// The database carries its own identity. Staging's D1 database has one row in `deployment_identity` saying "I am staging" and listing the ONLY
// external resources staging may talk to: Microsoft Bookings business, CRM host(s), Meta Dataset id(s) and Meta host(s). Every component checks the row
// before it touches the outside world:
//   * declared environment = DEPLOY_ENV ("staging", or unset/"production" = production). Anything else is refused.
//   * staging code needs a matching identity row: pointed at the production database (no row) it refuses to run.
//   * production code pointed at the staging database (row says staging) refuses to run. So a production cron Worker can never process the
//     staging outbox and a staging Worker can never process the production outbox.
//   * with an identity row present, a Microsoft business, CRM host, Meta Dataset or Meta host that is not on its list is refused. An empty list allows nothing.
// A production database without an identity row behaves exactly as before (unchanged production behaviour). An unreadable row never blocks production
// (a booking must not fail because of a transient read) but always blocks staging.
const cache = new WeakMap();
const TTL_MS = 30_000;
const LISTS = {business: 'businesses', crmHost: 'crmHosts', metaHost: 'metaHosts', metaDataset: 'metaDatasets'};

export const declaredEnvironment = env => {
  const value = String(env?.DEPLOY_ENV || '').trim().toLowerCase();
  return !value || value === 'production' ? 'production' : value === 'staging' ? 'staging' : 'invalid';
};

export const forgetIdentity = db => { if (db) cache.delete(db); };

async function identity(db) {
  if (!db) return {state: 'none'};
  const hit = cache.get(db);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  let value;
  try {
    const row = await db.prepare('SELECT env, allowed FROM deployment_identity WHERE id = 1').first();
    if (!row) value = {state: 'none'};
    else { const allowed = JSON.parse(row.allowed || '{}'); value = {state: 'present', env: row.env, allowed}; }
  } catch (error) {
    value = /no such table/i.test(String(error.message)) ? {state: 'none'} : {state: 'unreadable'};
  }
  cache.set(db, {at: Date.now(), value});
  return value;
}

/** null when this deployment may use this database, otherwise a short reason. */
export async function environmentProblem(env) {
  const declared = declaredEnvironment(env);
  if (declared === 'invalid') return 'invalid_deploy_env';
  const id = await identity(env?.BOOKING_DB);
  if (id.state === 'none') return declared === 'staging' ? 'staging_identity_missing' : null;
  if (id.state === 'unreadable') return declared === 'staging' ? 'staging_identity_unreadable' : null;
  return id.env === declared ? null : 'environment_mismatch';
}

/** null when `value` of `kind` (business | crmHost | metaHost | metaDataset) may be used with this database. */
export async function resourceProblem(env, kind, value) {
  const bad = await environmentProblem(env);
  if (bad) return bad;
  const id = await identity(env?.BOOKING_DB);
  if (id.state !== 'present') return null;
  const list = Array.isArray(id.allowed?.[LISTS[kind]]) ? id.allowed[LISTS[kind]] : [];
  const norm = text => String(text ?? '').trim().toLowerCase();
  return list.map(norm).includes(norm(value)) ? null : `${kind}_not_allowed_in_${id.env}`;
}

/** Meta: environment, the dataset and every host this deployment would report for must all be on the identity's lists. */
export async function metaProblem(env, config) {
  const bad = await environmentProblem(env);
  if (bad) return bad;
  const dataset = await resourceProblem(env, 'metaDataset', config.datasetId);
  if (dataset) return dataset;
  for (const host of config.allowedHosts) { const problem = await resourceProblem(env, 'metaHost', host); if (problem) return problem; }
  return null;
}
