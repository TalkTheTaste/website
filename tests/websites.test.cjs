const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('demo migration preserves real entries, never restores a deliberately empty collection',async()=>{
 const {migrateWebsites}=await import('../lib/websites.mjs');
 const real={id:'real',title:'Actual website',websiteUrl:'https://actual.example/'},defaults=[{id:'imported',title:'Imported website'}];
 assert.deepEqual(migrateWebsites([],defaults),[]);
 assert.deepEqual(migrateWebsites([real,{id:'old',title:'On-Demand Delivery App'}],defaults),[...defaults,real]);
 assert.deepEqual(migrateWebsites([real],defaults),[real]);
});
test('only published HTTPS websites become public and collaboration credit survives',async()=>{
 const {publicWebsites,validateWebsites,websiteURL}=await import('../lib/websites.mjs');
 const p={id:'site',title:'Client',websiteUrl:'https://client.example/',status:'published',role:'collaboration'};
 assert.equal(publicWebsites([p,{...p,id:'draft',status:'draft'},{...p,id:'unsafe',websiteUrl:'javascript:alert(1)'}]).length,1);
 assert.equal(publicWebsites([p])[0].role,'collaboration');
 for(const url of ['javascript:alert(1)','http://client.example/','https://user:pass@client.example/'])assert.equal(websiteURL(url),'');
 assert.throws(()=>validateWebsites([{...p,websiteUrl:''}]),/valid https/);
 assert.throws(()=>validateWebsites([p,p]),/unique ID/);
});
test('user import contains unique real URLs, no made-up cases and private collaboration drafts',async()=>{
 const {DEFAULT_WEBSITES}=await import('../data/default-websites.js');
 assert.equal(DEFAULT_WEBSITES.length,66);
 assert.equal(new Set(DEFAULT_WEBSITES.map(p=>p.websiteUrl)).size,66);
 assert.ok(DEFAULT_WEBSITES.filter(p=>/mdxpreview\.xyz|\.webflow\.io|\.framer\.website|\.studiovoila\.com/.test(p.websiteUrl)).every(p=>p.status==='draft'));
 assert.equal(DEFAULT_WEBSITES.filter(p=>p.status==='published'&&p.role==='development').length,6);
 assert.deepEqual(JSON.parse(fs.readFileSync('data/projects.json')),DEFAULT_WEBSITES);
});
test('real websites and their role render in indexable HTML without claiming complete authorship',async()=>{
 const {renderWorkIndex}=await import('../lib/work-view.mjs');
 const template=fs.readFileSync('assets/pages/work-shell.txt','utf8');
 const p={id:'site',title:'A < B',websiteUrl:'https://client.example/',status:'published',role:'collaboration',image:'javascript:bad()'};
 const html=renderWorkIndex(template,[],[p,{...p,id:'private',title:'Private draft',status:'draft'}]);
 assert.ok(html.includes('href="https://client.example/" target="_blank" rel="noopener noreferrer"'));
 assert.ok(html.includes('Project contribution'));assert.ok(html.includes('A &lt; B'));assert.ok(!html.includes('Private draft'));assert.ok(!html.includes('src="javascript:'));
 for(const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g))assert.doesNotThrow(()=>JSON.parse(m[1]));
 assert.ok(html.includes('data-website-list'));assert.ok(!html.includes('data-work-view='));const list=html.match(/<ul class="wk-website-list"[\s\S]*?<\/ul>/)[0];assert.ok(!/<img|<picture/.test(list));
});
