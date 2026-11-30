import { launchPuppeteer } from 'crawlee';
import fs from 'fs/promises';
import path from 'path';

async function captureScreenshot(url, screenshot_path) {
    let browser;
    let failed = false;
    try {
        // create output directory
        // await fs.mkdir(output_path, { recursive: true });

        // start Puppeteer
        // Chrome refuses to run as root (e.g. Kaggle/Colab) without --no-sandbox
        const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
        browser = await launchPuppeteer(isRoot ? { launchOptions: { args: ['--no-sandbox'] } } : undefined);
        const page = await browser.newPage();
        // Never save files a (phishing) page tries to download
        try {
            const cdp = await page.createCDPSession();
            await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' });
        } catch (e) { /* older Chrome: ignore */ }

        // access the URL
        await page.goto(url, { waitUntil: 'networkidle2' });

        try {
            // take a screenshot of the page
            const screenshotBuffer = await page.screenshot({ fullPage: true });
            
            // save the screenshot to a file
            await fs.writeFile(screenshot_path, screenshotBuffer);
            console.log(`Screenshot saved to ${screenshot_path}`);
        } catch (error) {
            console.error(`Error taking screenshot: ${error}`);
            failed = true;
        }

    } catch (error) {
        console.error(`Error launching Puppeteer: ${error}`);
        failed = true;
    } finally {
        // Always close Chrome, including on errors; otherwise orphaned Chrome
        // processes pile up and exhaust memory in long batch runs.
        if (browser) await browser.close().catch(() => {});
    }
    if (failed) process.exit(1);
}

// get the URL and output path from the command line arguments
captureScreenshot(process.argv[2], process.argv[3]);
