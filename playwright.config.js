// @ts-check
const fs = require('fs');
const { defineConfig, chromium } = require('@playwright/test');

const hasBundledChromium = fs.existsSync(chromium.executablePath());
const browserChannel = process.env.PLAYWRIGHT_CHANNEL || (hasBundledChromium ? undefined : 'chrome');

module.exports = defineConfig({
    testDir: './tests',
    testMatch: /.*\.spec\.js/,
    timeout: 60 * 1000,
    maxFailures: 0,
    expect: { timeout: 5000 },
    outputDir: 'test-results',
    reporter: [
        ['list'],
        ['html', { outputFolder: 'test-report', open: 'never' }]
    ],
    use: {
        headless: true,
        viewport: { width: 1280, height: 720 },
        bypassCSP: true,
        ...(process.env.PLAYWRIGHT_PROXY ? { proxy: { server: process.env.PLAYWRIGHT_PROXY } } : {}),
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        launchOptions: {
            args: [
                '--disable-blink-features=AutomationControlled'
            ]
        },
        screenshot: 'off',
        video: 'off',
        actionTimeout: 5000
    },
    projects: [
        {
            name: 'chromium',
            use: {
                browserName: 'chromium',
                ...(browserChannel ? { channel: browserChannel } : {})
            }
        }
    ]
});
