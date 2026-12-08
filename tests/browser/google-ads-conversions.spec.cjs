const {test, expect} = require('@playwright/test');
const bookingFixture = require('./booking-fixture.cjs');
const destination = 'AW-18591564639/hHq6CLTA9r0dEN-Gk6FF';

test.beforeEach(async ({page}) => {
    // Never send fixture conversions to Google or create real leads/appointments.
    await page.route(/googletagmanager|google-analytics|connect\.facebook/, route => route.fulfill({contentType:'application/javascript', body:''}));
    await page.route('**/api/analytics/track', route => route.fulfill({json:{ok:true}}));
});
async function conversions(page) {
    return page.evaluate(() => Array.from(window.dataLayer || []).filter(args => args[0] === 'event' && args[1] === 'conversion').map(args => args[2]));
}
function checkConversion(event, prefix) {
    expect(event).toEqual({send_to:destination, value:1, currency:'AED', transaction_id:expect.stringMatching(new RegExp('^'+prefix+'[a-z0-9_-]+$', 'i'))});
}
async function bookingDetails(page) {
    await page.locator('#booking-name').fill('Ads Fixture');
    await page.locator('#booking-email').fill('ads-fixture@example.invalid');
    await page.locator('#booking-phone').fill('0529972923');
    await page.locator('[data-question="budget"]').selectOption('Not sure');
    await page.locator('#booking-consent').check();
}

test('contact conversion follows server acceptance, not page loads, validation errors or failed requests', async ({page}) => {
    let accepted = false;
    await page.route('**/api/leads/submit', route => route.fulfill({status:accepted?200:503, json:{ok:accepted}}));
    await page.goto('/contact#contactForm');
    expect(await conversions(page)).toEqual([]);
    await page.locator('#submitBtn').click();
    expect(await conversions(page)).toEqual([]);
    await page.locator('#fname').fill('Ads');
    await page.locator('#lname').fill('Fixture');
    await page.locator('#email').fill('ads-fixture@example.invalid');
    await page.locator('#phone').fill('0529972923');
    await page.locator('#message').fill('Testing the successful lead conversion locally.');
    await page.locator('#contactConsent').check();
    await page.locator('#submitBtn').click();
    await expect(page.locator('#contactStatus')).toContainText('could not be sent');
    expect(await conversions(page)).toEqual([]);
    accepted = true;
    await page.locator('#submitBtn').click();
    await expect(page.locator('#successMsg')).toBeVisible();
    const events = await conversions(page);
    expect(events).toHaveLength(1);
    checkConversion(events[0], 'lead-');
    await page.evaluate(id => window.TTTConversion.track('lead_submit', {conversionId:id}), events[0].transaction_id);
    expect(await conversions(page)).toHaveLength(1);
});

test('growth audit converts only once the saved request succeeds', async ({page}) => {
    await page.route('**/api/leads/submit', route => route.fulfill({json:{ok:true}}));
    await page.goto('/contact#free-audit');
    await page.locator('#auditName').fill('Ads Fixture');
    await page.locator('#auditPhone').fill('0529972923');
    await page.locator('#auditUrl').fill('@talkthetaste');
    await page.locator('#auditConsent').check();
    await page.locator('#auditForm button').click();
    await expect(page.locator('#auditSuccess')).toBeVisible();
    const events = await conversions(page);
    expect(events).toHaveLength(1);
    checkConversion(events[0], 'lead-');
});

test('a busy booking slot creates no conversion; a confirmed booking does', async ({page}) => {
    const {submissions} = await bookingFixture(page, {conflict:true});
    await page.goto('/book-consultation');
    expect(await conversions(page)).toEqual([]);
    await page.locator('.bk-slot').first().click();
    await bookingDetails(page);
    await page.locator('[data-booking-submit]').click();
    await expect(page.locator('[data-booking-error]')).toContainText('no longer available');
    expect(await conversions(page)).toEqual([]);
    await page.locator('.bk-slot').last().click();
    await page.locator('[data-booking-submit]').click();
    await expect(page.locator('[data-booking-success]')).toBeVisible();
    const events = await conversions(page);
    expect(events).toHaveLength(1);
    checkConversion(events[0], 'booking-');
    expect(events[0].transaction_id).toBe('booking-'+submissions[1].requestId);
});

test('uncertain booking waits for confirmation and repeated recovery does not count again', async ({page}) => {
    const {submissions, first} = await bookingFixture(page, {uncertain:true});
    await page.goto('/book-consultation');
    await page.locator('.bk-slot').first().click();
    await bookingDetails(page);
    await page.locator('[data-booking-submit]').click();
    await expect(page.locator('[data-booking-check]')).toBeVisible();
    expect(await conversions(page)).toEqual([]);
    const id = submissions[0].requestId;
    await page.route('**/api/booking/status?*', route => route.fulfill({json:{state:'confirmed', reference:id, start:first+'T09:00:00Z', timeZone:'Asia/Dubai'}}));
    await page.locator('[data-booking-check]').click();
    await expect(page.locator('[data-booking-success]')).toBeVisible();
    expect(await conversions(page)).toEqual([{send_to:destination, value:1, currency:'AED', transaction_id:'booking-'+id}]);
    await page.evaluate(id => sessionStorage.setItem('ttt_booking_attempt', id), id);
    await page.reload();
    await expect(page.locator('[data-booking-success]')).toBeVisible();
    expect(await conversions(page)).toEqual([]);
});

test('unrelated events, missing IDs and Do Not Track cannot create Ads conversions', async ({page}) => {
    await page.goto('/contact');
    await page.evaluate(() => {
        window.TTTConversion.track('consultation_cta_click', {conversionId:'click-only'});
        window.TTTConversion.track('lead_submit');
        window.TTTConversion.track('lead_submit', {conversionId:'not-an-id@example.invalid'});
        Object.defineProperty(navigator, 'doNotTrack', {value:'1', configurable:true});
        window.TTTConversion.track('consultation_booked', {conversionId:'booking-dnt'});
    });
    expect(await conversions(page)).toEqual([]);
});
