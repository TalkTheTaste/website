const {test,expect}=require('@playwright/test');
const fixture=require('./booking-fixture.cjs');
test.use({baseURL:'https://talkthetaste.com'});
const local='http://127.0.0.1:'+(process.env.PLAYWRIGHT_TEST_PORT||4399);
test.beforeEach(async({page})=>{
 // Production-host simulation: assets come from the isolated local test server.
 // No fixture events or submissions may reach Meta or the real website.
 await page.route('https://talkthetaste.com/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/api/analytics/track')return route.fulfill({json:{ok:true}});
  return route.fulfill({response:await route.fetch({url:local+url.pathname+url.search})});
 });
 await page.route(/connect\.facebook\.net|facebook\.com\/tr/,route=>route.fulfill({contentType:'application/javascript',body:''}));
 await page.route(/googletagmanager|google-analytics|fonts\.googleapis|fonts\.gstatic/,route=>route.abort());
});
const calls=page=>page.evaluate(()=>Array.from(window.fbq?.queue||[],args=>Array.from(args)));
test('Pixel is absent before opt-in, sends exactly one PageView after consent and never initialises twice',async({page})=>{
 let downloads=0;page.on('request',r=>{if(r.url().includes('/fbevents.js'))downloads++;});
 await page.goto('/');await expect(page.locator('#tttMetaConsent')).toBeVisible();expect(await page.evaluate(()=>typeof fbq)).toBe('undefined');expect(downloads).toBe(0);
 await page.locator('[data-meta-allow]').click();await expect(page.locator('#tttMetaConsent')).toBeHidden();
 let events=await calls(page);expect(events.filter(c=>c[0]==='init').map(c=>c[1])).toEqual(['4512104002403990']);
 const views=events.filter(c=>c[0]==='track'&&c[1]==='PageView');expect(views).toHaveLength(1);expect(views[0][3].eventID).toMatch(/^pageview-/);expect(downloads).toBe(1);
 await page.addScriptTag({url:'/js/meta.js'});events=await calls(page);expect(events.filter(c=>c[0]==='init')).toHaveLength(1);expect(events.filter(c=>c[1]==='PageView')).toHaveLength(1);
 await page.locator('.ttt-meta-preferences').click();await page.locator('[data-meta-decline]').click();expect(await page.evaluate(()=>TTTMeta.allowed())).toBe(false);expect((await calls(page)).filter(c=>c[0]==='consent').at(-1)[1]).toBe('revoke');
 await page.reload();expect(await page.evaluate(()=>typeof fbq)).toBe('undefined');
});
test('DNT/GPC and a declined choice prevent Pixel loading and marketing context',async({page})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'globalPrivacyControl',{value:true,configurable:true}));
 await page.goto('/book-consultation');expect(await page.evaluate(()=>typeof fbq)).toBe('undefined');expect(await page.evaluate(()=>TTTMeta.bookingContext().marketingConsent)).toBe(false);await expect(page.locator('#tttMetaConsent')).toBeHidden();
});
test('native booking sends no Schedule on a click or pending result, then uses the server event ID after confirmation',async({page})=>{
 const {submissions,first}=await fixture(page,{uncertain:true});
 await page.goto('/book-consultation');await page.locator('[data-meta-allow]').click();
 await page.locator('.bk-slot').first().click();await page.locator('#booking-name').fill('Meta Fixture');await page.locator('#booking-email').fill('meta-fixture@example.invalid');await page.locator('#booking-phone').fill('0529972923');await page.locator('[data-question="budget"]').selectOption('Not sure');await page.locator('#booking-consent').check();
 expect((await calls(page)).filter(c=>c[1]==='Schedule')).toHaveLength(0);
 await page.locator('[data-booking-submit]').click();await expect(page.locator('[data-booking-check]')).toBeVisible();expect((await calls(page)).filter(c=>c[1]==='Schedule')).toHaveLength(0);
 expect(submissions[0].meta).toMatchObject({marketingConsent:true,consentVersion:'1'});
 const reference=submissions[0].requestId,eventID='schedule-'+reference;
 await page.route('**/api/booking/status?*',route=>route.fulfill({json:{state:'confirmed',reference,start:first+'T09:00:00Z',end:first+'T09:30:00Z',timeZone:'Asia/Dubai',metaEventId:eventID}}));
 await page.locator('[data-booking-check]').click();await expect(page.locator('[data-booking-success]')).toBeVisible();
 const schedules=(await calls(page)).filter(c=>c[0]==='track'&&c[1]==='Schedule');expect(schedules).toEqual([['track','Schedule',{value:1,currency:'AED'},{eventID}]]);
 await page.evaluate(metaEventId=>TTTMeta.schedule({metaEventId}),eventID);expect((await calls(page)).filter(c=>c[1]==='Schedule')).toHaveLength(1);
 await page.evaluate(id=>sessionStorage.setItem('ttt_booking_attempt',id),reference);await page.reload();await expect(page.locator('[data-booking-success]')).toBeVisible();expect((await calls(page)).filter(c=>c[1]==='Schedule')).toHaveLength(0);
});
test('booking without marketing opt-in still works and cannot emit Schedule',async({page})=>{
 const {submissions}=await fixture(page);await page.goto('/book-consultation');await page.locator('[data-meta-decline]').click();
 await page.locator('.bk-slot').first().click();await page.locator('#booking-name').fill('Private Fixture');await page.locator('#booking-email').fill('private-fixture@example.invalid');await page.locator('#booking-phone').fill('0529972923');await page.locator('[data-question="budget"]').selectOption('Not sure');await page.locator('#booking-consent').check();await page.locator('[data-booking-submit]').click();await expect(page.locator('[data-booking-success]')).toBeVisible();
 expect(submissions[0].meta.marketingConsent).toBe(false);expect(await page.evaluate(()=>typeof fbq)).toBe('undefined');
});
test('mobile consent banner hides for the menu and stays clear of the booking shortcut',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto('/');await expect(page.locator('#tttMetaConsent')).toBeVisible();const consent=await page.locator('#tttMetaConsent').boundingBox(),whatsapp=await page.locator('.whatsapp-float').boundingBox();expect(consent.y+consent.height).toBeLessThan(whatsapp.y);
 await page.locator('.hamburger').click();await expect(page.locator('#tttMetaConsent')).toBeHidden();await page.keyboard.press('Escape');await expect(page.locator('#tttMetaConsent')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
