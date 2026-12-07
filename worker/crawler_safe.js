// Sandboxed screenshot tool for the SmishX live worker.
// Same launcher as the paper's crawler.js (crawlee.launchPuppeteer) plus:
//  - every request is checked: http/https only, allowed ports, host must resolve to public IPs (SSRF)
//  - downloads denied, popups closed, dialogs dismissed
//  - redirect, navigation-time and page-height caps
// Usage: node crawler_safe.js <url> <out.png>      exit 0 = ok, 1 = failed
import { launchPuppeteer } from 'crawlee';
import fs from 'fs/promises';
import dns from 'dns/promises';
import net from 'net';

const [, , url, outPath] = process.argv;
const NAV_TIMEOUT = Number(process.env.SHOT_NAV_TIMEOUT_MS || 30000);
const MAX_HEIGHT = Number(process.env.SHOT_MAX_HEIGHT || 10000);
const MAX_REDIRECTS = Number(process.env.SHOT_MAX_REDIRECTS || 5);
const MAX_BYTES = Number(process.env.SHOT_MAX_BYTES || 8 * 1024 * 1024);
const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);
const BLOCKED_NAMES = new Set(['localhost', 'metadata.google.internal', 'metadata', 'instance-data']);
const BLOCKED_SUFFIX = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp', '.intranet'];

function v4Public(ip) {
    const [a, b, c] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a === 198 && b === 51 && c === 100) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
}
function ipPublic(ip) {
    if (net.isIPv4(ip)) return v4Public(ip);
    const s = ip.toLowerCase();
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return v4Public(mapped[1]);
    if (s === '::' || s === '::1') return false;
    if (/^f[cd]/.test(s) || /^fe[89ab]/.test(s) || /^ff/.test(s)) return false;
    if (s.startsWith('2001:db8') || s.startsWith('64:ff9b') || s.startsWith('::ffff:')) return false;
    return true;
}
const hostCache = new Map();
async function hostPublic(host) {
    host = host.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
    if (BLOCKED_NAMES.has(host) || BLOCKED_SUFFIX.some((s) => host.endsWith(s))) return false;
    if (net.isIP(host)) return ipPublic(host);
    if (!hostCache.has(host)) {
        hostCache.set(host, dns.lookup(host, { all: true }).then(
            (r) => r.length > 0 && r.every((x) => ipPublic(x.address)), () => false));
    }
    return hostCache.get(host);
}

let blocked = false;
async function main() {
    let browser;
    try {
        const args = ['--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions',
            '--disable-background-networking', '--mute-audio', '--no-first-run',
            '--disable-features=Translate,MediaRouter'];
        if (process.env.CHROME_NO_SANDBOX === '1') args.push('--no-sandbox'); // container is the sandbox
        browser = await launchPuppeteer({
            launchOptions: { headless: true, args, executablePath: process.env.CHROME_PATH || undefined },
        });
        const page = await browser.newPage();
        // close any popup / extra tab a page tries to open
        browser.on('targetcreated', async (t) => {
            if (t.type() !== 'page') return;
            const p = await t.page().catch(() => null);
            if (p && p !== page) await p.close().catch(() => {});
        });
        await page.setViewport({ width: 1280, height: 800 });
        const cdp = await page.createCDPSession();
        await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
        page.on('dialog', (d) => d.dismiss().catch(() => {}));

        await page.setRequestInterception(true);
        page.on('request', async (req) => {
            try {
                const u = new URL(req.url());
                if (u.protocol === 'data:' || u.protocol === 'about:') return req.continue();
                if (!['http:', 'https:'].includes(u.protocol) || !ALLOWED_PORTS.has(u.port)
                    || u.username || u.password || !(await hostPublic(u.hostname))) {
                    blocked = true;
                    return req.abort('blockedbyclient');
                }
                if (req.isNavigationRequest() && req.redirectChain().length > MAX_REDIRECTS) {
                    return req.abort('failed');
                }
                return req.continue();
            } catch (e) {
                blocked = true;
                return req.abort('blockedbyclient').catch(() => {});
            }
        });

        await page.goto(url, { waitUntil: 'networkidle2', timeout: NAV_TIMEOUT });
        const height = await page.evaluate(() => Math.max(
            document.documentElement ? document.documentElement.scrollHeight : 0,
            document.body ? document.body.scrollHeight : 0));
        const shot = height > MAX_HEIGHT
            ? await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: MAX_HEIGHT }, captureBeyondViewport: true })
            : await page.screenshot({ fullPage: true });
        if (shot.length > MAX_BYTES) throw new Error('screenshot too large');
        await fs.writeFile(outPath, shot);
        console.log(`Screenshot saved (${shot.length} bytes)`);
    } catch (e) {
        console.error(`${blocked ? 'SSRF_BLOCKED ' : ''}Screenshot failed: ${e && e.message ? e.message : e}`);
        process.exitCode = 1;
    } finally {
        if (browser) await browser.close().catch(() => {});
    }
}
main().then(() => process.exit(process.exitCode || 0));
