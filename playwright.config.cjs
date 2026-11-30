const { defineConfig } = require('@playwright/test');
const port=process.env.PLAYWRIGHT_TEST_PORT||'4399';
const browser=process.env.MEETING_BROWSER==='webkit'?{browserName:'webkit'}:{channel:process.env.PLAYWRIGHT_CHANNEL||'chrome'};
module.exports = defineConfig({
    testDir: './tests/browser', workers: 1, timeout: 45000, reporter: 'list',
    use: { baseURL: `http://127.0.0.1:${port}`, ...browser, headless: true, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
    webServer: { command: 'node tests/start-server.cjs', url: `http://127.0.0.1:${port}`, reuseExistingServer: false, timeout: 15000 },
});
