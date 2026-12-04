import { chromium } from 'playwright';
const BASE = 'http://localhost:5173';
const widths = [320, 375, 430, 768, 1024, 1366, 1920];
const pages = ['/', '/cars', '/about', '/contact', '/login'];
const browser = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote'] });
const report = [];
for (const path of pages) {
  for (const w of widths) {
    const page = await browser.newPage({ viewport: { width: w, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(BASE + path, { waitUntil: 'networkidle', timeout: 30000 });
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      report.push({ path, w, overflowPx: Math.max(0, m.sw - m.cw), jsErrors: errors.length, firstErr: errors[0]?.slice(0, 120) });
    } catch (e) { report.push({ path, w, error: e.message.slice(0, 120) }); }
    await page.close();
  }
}
console.table(report);
await browser.close();
