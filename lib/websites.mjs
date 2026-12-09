export const DEMO_PROJECT_IDS = new Set(['mnplq1qa_r8kbpuf','mnplq1qa_tmzomjg','mnplq1qa_h6qf44m']);
const demoTitles = new Set(['On-Demand Delivery App','Social Growth Campaign - F&B Brand','Full Brand Launch - Dubai Restaurant Group']);
export function removeDemoProjects(items) {
  return Array.isArray(items) ? items.filter(item => item && !DEMO_PROJECT_IDS.has(item.id) && !demoTitles.has(item.title)) : [];
}
export function migrateWebsites(items, defaults) {
  const clean = removeDemoProjects(items);
  if (!Array.isArray(items)) return defaults;
  if (clean.length === items.length) return clean;
  const existing = new Set(clean.map(item => item.id));
  return [...defaults.filter(item => !existing.has(item.id)), ...clean];
}
export function websiteURL(value) {
  const text = String(value || '').trim();
  if (!text || text.length > 2048) return '';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : 'https://' + text);
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) return '';
    return url.href;
  } catch { return ''; }
}
export function publicWebsites(items) {
  return removeDemoProjects(items).filter(item => item.status === 'published' && websiteURL(item.websiteUrl)).map(item => ({
    id: String(item.id || ''), title: String(item.title || '').slice(0,160),
    websiteUrl: websiteURL(item.websiteUrl), description: String(item.description || '').slice(0,600),
    image: String(item.image || ''), role: item.role === 'collaboration' ? 'collaboration' : 'development',
    category: String(item.category || 'Web Design'), tags: Array.isArray(item.tags) ? item.tags.slice(0,12) : [],
    featured: Boolean(item.featured), status: 'published',
  }));
}
export function validateWebsites(items) {
  if (!Array.isArray(items) || items.length > 500) throw Object.assign(new Error('Invalid website collection'), {status:400});
  const ids = new Set();
  return removeDemoProjects(items).map(item => {
    if (typeof item.id !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(item.id) || ids.has(item.id)) throw Object.assign(new Error('Every website needs a unique ID.'), {status:400});
    ids.add(item.id);
    const url = websiteURL(item.websiteUrl);
    if ((item.websiteUrl && !url) || (item.status === 'published' && !url)) throw Object.assign(new Error('Enter a valid https:// website URL before publishing.'), {status:400});
    if (!String(item.title || '').trim()) throw Object.assign(new Error('Website name is required.'), {status:400});
    return {...item, websiteUrl:url, role:item.role === 'collaboration' ? 'collaboration' : 'development', status:item.status === 'published' && url ? 'published' : 'draft'};
  });
}
