const {test,expect}=require('@playwright/test'),fs=require('node:fs');
const AxeBuilder=require('@axe-core/playwright').default;
test.beforeEach(async({page})=>{
 await page.route(/googletagmanager|google-analytics|connect\.facebook/,r=>r.fulfill({contentType:'application/javascript',body:''}));
 await page.route('**/api/analytics/track',r=>r.fulfill({json:{ok:true}}));
 // No Microsoft requests during browser verification; the published galleries still render their original URLs.
 await page.route('**/portfolio-images/**',r=>r.fulfill({path:'assets/work/websites/website_'+require('node:crypto').createHash('sha256').update('https://britepixl.ae/').digest('hex').slice(0,12)+'.jpg',contentType:'image/jpeg'}));
});
test('photography leads All work while website stack/list controls stay independent at every width',async({page})=>{
 test.setTimeout(120000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 fs.mkdirSync('reports/work-focus-2026-12-10/screenshots',{recursive:true});
 for(const width of [320,390,768,1024,1440,2560]){
  await page.setViewportSize({width,height:1000});await page.goto('/work');
  await expect(page.locator('.wk-website[data-types="Website"]')).toHaveCount(6);
  expect(await page.locator('main').innerText()).not.toMatch(/On-Demand Delivery App|Social Growth Campaign|Full Brand Launch/);
  expect(await page.locator('.wk-website').first().getAttribute('href')).toBe('https://britepixl.ae/');
  const photoCount=await page.locator('[data-work-card]').count();expect(photoCount).toBeGreaterThan(0);await expect(page.locator('[data-work-card]').first()).toBeVisible();expect(await page.locator('[data-work-card]').first().getAttribute('href')).toMatch(/^\/work\//);await page.locator('[data-website-filter="Website"]').click();await expect(page.locator('[data-website-count]')).toHaveText('01 / 06');await expect(page.locator('[data-work-card]')).toHaveCount(photoCount);
  await page.locator('[data-work-view="list"]').click();await expect(page.locator('[data-website-deck]')).toHaveAttribute('data-view','list');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  if(width===1440||width===390){await page.screenshot({path:'reports/work-focus-2026-12-10/screenshots/work-list-'+width+'.png',fullPage:true});}
  await page.locator('[data-work-view="stack"]').click();await expect(page.locator('[data-website-deck]')).toHaveAttribute('data-view','stack');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  if(width===390){await page.locator('.wk-website-jump').click();await expect.poll(async()=>Math.abs((await page.locator('#websites').boundingBox()).y)).toBeLessThan(160);}
  if(width===1440||width===390){await page.waitForTimeout(600);await page.screenshot({path:'reports/work-focus-2026-12-10/screenshots/work-stack-'+width+'.png'});}
 }
 await page.setViewportSize({width:390,height:844});await page.goto('/work');await page.locator('[data-work-view="list"]').click();await page.reload();await expect(page.locator('[data-website-deck]')).toHaveAttribute('data-view','list');
 await page.locator('[data-website-filter="Collaboration"]').click();await expect(page.locator('[data-website-count]')).toHaveText(/websites/);await expect(page.locator('[data-website-card][data-types="Collaboration"]').first()).toBeVisible();await page.locator('[data-work-view="stack"]').click();const before=await page.locator('[data-website-card]:visible').getAttribute('href');await page.locator('[data-website-next]').click();expect(await page.locator('[data-website-card]:visible').getAttribute('href')).not.toBe(before);await page.locator('[data-work-filter="Videography"]').click();await expect(page.locator('[data-work-card]:visible').first()).toHaveAttribute('data-types',/Videography/);
 await page.locator('[data-work-filter="all"]').click();await page.evaluate(()=>scrollTo(0,700));await page.locator('.hamburger').click();await expect(page.locator('#mobileMenu')).toHaveAttribute('aria-hidden','false');await expect(page.locator('#mobileMenu a[href="/work"]')).toBeVisible();await page.keyboard.press('Escape');await expect(page.locator('#mobileMenu')).toHaveAttribute('aria-hidden','true');
 expect(errors).toEqual([]);
});
test('admin saves website URLs, honest credits and publication status through to Work',async({page})=>{
 await page.goto('/admin.html');await page.locator('#passInput').fill('browser-test-only-password');await page.locator('#loginBtn').click();await expect(page.locator('#app.visible')).toBeVisible();await page.locator('[data-view="projects"]').click();await expect(page.locator('#view-projects h3')).toHaveText('Website portfolio');
 await expect(page.locator('#projTable tr')).toHaveCount(66);
 await page.locator('#topbarNewBtn').click();await page.locator('#projTitle').fill('Website editor fixture');await page.locator('#projUrl').fill('https://portfolio-fixture.example/');await page.locator('#projRole').selectOption('collaboration');await page.locator('#projStatus').selectOption('published');await page.locator('#projDesc').fill('A contribution delivered with another agency.');
 const screenshot=fs.readdirSync('assets/work/websites').find(name=>name.endsWith('.jpg'));await page.locator('#projImgInput').setInputFiles('assets/work/websites/'+screenshot);await expect(page.locator('#projImgData')).not.toHaveValue('');
 await page.locator('#saveProjBtn').click();await expect(page.locator('#projOverlay')).not.toHaveClass(/open/);
 const row=page.locator('#projTable tr').filter({hasText:'Website editor fixture'});await expect(row).toContainText('Published');await expect(row).toContainText('Contribution / subcontract');
 const record=await page.evaluate(()=>TTT.getProjects().find(p=>p.title==='Website editor fixture'));
 expect(record.image).toMatch(/^\/media\//);expect((await page.request.get(record.image)).status()).toBe(200);
 const publicRecords=await(await page.request.get('/api/projects')).json();expect(publicRecords.find(p=>p.id===record.id)).toMatchObject({websiteUrl:'https://portfolio-fixture.example/',role:'collaboration'});
 const work=await(await page.request.get('/work')).text();expect(work).toContain('Website editor fixture');expect(work).toContain('Project contribution');
 await row.locator('[data-website-edit]').click();await page.locator('#projStatus').selectOption('draft');await page.locator('#saveProjBtn').click();await expect(page.locator('#projOverlay')).not.toHaveClass(/open/);
 expect((await(await page.request.get('/api/projects')).json()).some(p=>p.id===record.id)).toBe(false);
 const invalid=await page.request.post('/api/projects/save',{data:[{id:'unsafe',title:'Unsafe',websiteUrl:'javascript:alert(1)',status:'published'}]});expect(invalid.status()).toBe(400);
 await page.reload();await expect(page.locator('#app.visible')).toBeVisible();expect(await page.evaluate(id=>TTT.getProject(id).status,record.id)).toBe('draft');
});
test('GSAP enhances public pages while reduced motion and the portrait remain intact',async({page})=>{
 await page.setViewportSize({width:1440,height:960});await page.goto('/work');await page.waitForFunction(()=>window.ScrollTrigger?.getAll().length>0);expect(await page.evaluate(()=>gsap.version)).toBe('3.15.1');
 await page.emulateMedia({reducedMotion:'reduce'});await expect.poll(()=>page.evaluate(()=>ScrollTrigger.getAll().length)).toBe(0);
 await page.emulateMedia({reducedMotion:'no-preference'});await expect.poll(()=>page.evaluate(()=>ScrollTrigger.getAll().length)).toBeGreaterThan(0);
 await page.goto('/');await page.waitForFunction(()=>[...document.querySelectorAll('.hero-mask-img')].every(i=>i.complete&&i.naturalWidth));const scene=await page.locator('.hero-mask-scene').boundingBox();await page.mouse.move(Math.min(1350,scene.x+scene.width*.7),scene.y+scene.height*.35);await expect(page.locator('#hero')).toHaveClass(/hero-ready/);await page.mouse.move(10,90);await expect(page.locator('#hero')).not.toHaveClass(/hero-ready/);await expect(page.locator('.footer-credit')).toContainText('Designed & developed in-house by TalkTheTaste');
 expect(await page.locator('#hero').evaluate(el=>!!el.style.transform)).toBe(false);
});
test('public-page footers and navigation remain responsive',async({page})=>{
 test.setTimeout(120000);
 for(const url of ['/','/about','/services','/pricing','/blog','/contact','/book-consultation'])for(const width of [320,768,1440]){
  await page.setViewportSize({width,height:900});await page.goto(url);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),url+' '+width).toBe(true);await expect(page.locator('footer .footer-credit')).toHaveCount(1);
 }
 await page.goto('/work');await page.locator('[data-website-filter="Website"]').click();await page.emulateMedia({reducedMotion:'reduce'});expect((await new AxeBuilder({page}).include('#work-page').analyze()).violations).toEqual([]);
});
