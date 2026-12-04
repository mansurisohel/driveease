import { chromium } from 'playwright';
const BASE = 'http://localhost:5173';
const browser = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote'] });
const out = [];
const check = (name, ok, extra='') => out.push(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`);

// 1. customer login
{
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const apiCalls = []; p.on('response', r => { if (r.url().includes('/api/v1/')) apiCalls.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await p.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await p.fill('#login-email', 'customer01@driveease.test');
  await p.locator('input[type="password"]').first().fill('customer123');
  await p.locator('button[type="submit"]').first().click();
  await p.waitForTimeout(2500);
  const me = apiCalls.find(c => c.includes('/auth/login'));
  check('customer login call succeeds', me?.startsWith('200'), me);
  await p.goto(BASE + '/my-bookings', { waitUntil: 'networkidle' }).catch(()=>{});
  await p.waitForTimeout(1500);
  const bk = apiCalls.find(c => c.includes('/bookings/me'));
  check('customer can load My Bookings', bk?.startsWith('200'), bk);
  await p.screenshot({ path: '/home/claude/pw/customer-bookings.png', fullPage: false });
  await p.close();
}

// 2. owner login + dashboard from real data
{
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const calls = []; p.on('response', r => { if (r.url().includes('/api/v1/')) calls.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await p.goto(BASE + '/owner-login', { waitUntil: 'networkidle' });
  await p.fill('#o-email', 'owner@driveease.com');
  await p.locator('input[type="password"]').first().fill('password123');
  await p.locator('button[type="submit"]').first().click();
  await p.waitForTimeout(3000);
  const login = calls.find(c => c.includes('/auth/login'));
  check('owner login call succeeds', login?.startsWith('200'), login);
  check('owner dashboard loads stats', calls.some(c => c.includes('/admin/dashboard') && c.startsWith('200')));
  await p.screenshot({ path: '/home/claude/pw/owner-dashboard.png' });
  await p.goto(BASE + '/owner/manage-admins', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);
  const addBtn = p.getByRole('button', { name: /add admin/i }).first();
  if (await addBtn.count()) {
    await addBtn.click(); await p.waitForTimeout(800);
    const pw = await p.locator('input[placeholder="Min. 6 characters"]').first().inputValue().catch(()=>'n/a');
    check('add-admin form does not pre-fill a password', pw === '', `value="${pw}"`);
    const labels = await p.locator('text=Manage Messages').count();
    check('new "Manage Messages" permission is offered', labels > 0);
    await p.screenshot({ path: '/home/claude/pw/owner-add-admin.png' });
  } else check('add-admin button found', false, 'button not located');
  await p.close();
}

// 3. admin without manage_contacts: contacts API refused in UI session
{
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const calls = []; p.on('response', r => { if (r.url().includes('/api/v1/')) calls.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await p.goto(BASE + '/owner-login', { waitUntil: 'networkidle' });
  await p.fill('#o-email', 'aarav@driveease.com');
  await p.locator('input[type="password"]').first().fill('admin123');
  await p.locator('button[type="submit"]').first().click();
  await p.waitForTimeout(3000);
  const lg = calls.find(c => c.includes('/auth/login'));
  check('admin (Aarav: bookings + cars, no messages) logs in', lg?.startsWith('200'), lg || '(no login call seen; see below)');
  const denied = await p.evaluate(async () => (await fetch('http://localhost:5000/api/v1/admin/contacts', { headers: { 'X-Requested-With': 'DriveEase', 'X-Portal': 'owner' }, credentials: 'include' })).status);
  check('Aarav without manage_contacts gets 403 from contacts API', denied === 403, `status=${denied}`);
  await p.close();
}
await browser.close();
console.log(out.join('\n'));
