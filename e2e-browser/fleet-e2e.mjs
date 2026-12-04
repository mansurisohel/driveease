import { chromium } from 'playwright';
const BASE = 'http://localhost:5173', API = 'http://localhost:5000/api/v1';
const browser = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote'] });
const out = []; const check = (n, ok, x='') => { const l = `${ok ? 'PASS' : 'FAIL'}  ${n} ${x}`; out.push(l); console.log(l); };
const CAR = 'Browser Test Car ' + Date.now().toString().slice(-5);

// ── 1. Owner adds a car with a photo ──
const owner = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const pageErrors = []; owner.on('pageerror', e => pageErrors.push(e.message));
let created = null;
owner.on('response', async r => { if (r.url().endsWith('/admin/cars') && r.request().method() === 'POST') { created = { status: r.status(), body: await r.json().catch(()=>null) }; } });
await owner.goto(BASE + '/owner-login', { waitUntil: 'networkidle' });
await owner.fill('#o-email', 'owner@driveease.com');
await owner.locator('#o-pwd').fill('password123');
await owner.locator('button[type="submit"]').first().click();
await owner.waitForURL(u => new URL(u).pathname === '/owner', { timeout: 15000 }); await owner.waitForTimeout(1000);
await owner.goto(BASE + '/owner/add-car', { waitUntil: 'networkidle' });
await owner.fill('input[placeholder="e.g. Toyota"]', 'Tata');
await owner.fill('input[placeholder="e.g. Camry"]', CAR);
await owner.locator('select').nth(0).selectOption({ index: 1 });
await owner.locator('input[type="number"]').nth(0).fill('2025');
await owner.locator('input[placeholder="0"]').first().fill('3200');
await owner.locator('select').last().selectOption({ index: 1 });
await owner.locator('textarea').first().fill('Created by the browser test to verify photo upload and customer listing.');
await owner.locator('input[type="file"]').setInputFiles('/home/claude/pw/test-car.jpg');
await owner.waitForTimeout(800);
const previewOk = await owner.evaluate(() => [...document.querySelectorAll('img')].some(i => i.src.startsWith('data:image') && i.naturalWidth > 0));
check('photo preview appears before saving', previewOk);
await owner.locator('button[type="submit"]').click();
await owner.waitForTimeout(5000);
await owner.screenshot({ path: '/home/claude/pw/addcar-after-submit.png', fullPage: false });
const toastText = await owner.locator('[role=status], [class*=toast]').allInnerTexts().catch(()=>[]);
console.log('toasts:', JSON.stringify(toastText).slice(0,200));
check('owner add-car request succeeds (201)', created?.status === 201, JSON.stringify(created?.body?.message || created?.status));
const carId = created?.body?.data?.car?.id;
const photo = created?.body?.data?.car?.image || '';
check('photo saved as a server URL', /^http:\/\/localhost:5000\/uploads\/cars\/.+\.jpe?g$/.test(photo), photo);
if (!photo) { console.log('STOP: no car created'); await browser.close(); process.exit(0); }
const img = await fetch(photo); check('uploaded photo is served (200)', img.status === 200, String(img.status));

// ── 2. Customer sees the car + photo in listing and search ──
const cust = await browser.newPage({ viewport: { width: 1366, height: 900 } });
await cust.goto(BASE + '/login', { waitUntil: 'networkidle' });
await cust.fill('#login-email', 'customer02@driveease.test');
await cust.locator('input[type="password"]').first().fill('customer123');
await cust.locator('button[type="submit"]').first().click();
await cust.waitForTimeout(2000);
await cust.goto(BASE + '/cars?search=' + encodeURIComponent(CAR), { waitUntil: 'networkidle' });
await cust.waitForTimeout(1500);
const card = await cust.evaluate((name) => {
  const els = [...document.querySelectorAll('img')].filter(i => i.alt.includes(name));
  return els.map(i => ({ ok: i.complete && i.naturalWidth > 0, src: i.src.slice(0, 60) }));
}, CAR);
check('customer search finds the new car', card.length > 0, JSON.stringify(card).slice(0, 120));
check('customer sees the uploaded photo (not a broken image)', card.some(c => c.ok));
await cust.goto(BASE + '/cars', { waitUntil: 'networkidle' }); await cust.waitForTimeout(1200);
check('new car appears in the full car listing', await cust.getByText(CAR).count() > 0);

// ── 3. Owner notification bell: car_added appears; clicking opens the car editor ──
await owner.goto(BASE + '/owner', { waitUntil: 'networkidle' }); await owner.waitForTimeout(1200);
const bell = owner.locator('button[aria-label^="Notifications"]').first();
check('owner bell shows an unread count', (await bell.getAttribute('aria-label')).includes('unread'), await bell.getAttribute('aria-label'));
await bell.click(); await owner.waitForTimeout(600);
await owner.screenshot({ path: '/home/claude/pw/owner-bell.png' });
const row = owner.locator('[role=dialog] button', { hasText: 'Car added' }).first();
check('bell lists "Car added"', await row.count() > 0);
await row.click(); await owner.waitForTimeout(2000);
check('clicking it opens Manage Fleet with that car in the editor', owner.url().includes(`/owner/manage-cars?car=${carId}`) && await owner.getByText(/^Edit /).count() > 0, owner.url());

// ── 4. Owner profile dropdown ──
await owner.goto(BASE + '/owner/analytics', { waitUntil: 'networkidle' }).catch(()=>{});
await owner.locator('button[aria-haspopup="menu"]').first().click(); await owner.waitForTimeout(400);
await owner.screenshot({ path: '/home/claude/pw/owner-profile.png' });
check('owner profile dropdown shows details + links', await owner.getByRole('menuitem', { name: /Logout/ }).count() > 0 && await owner.getByText('DriveEase', { exact: true }).count() > 0);

// ── 5. Customer: booking notification → My Bookings payment panel ──
const bk = await cust.evaluate(async () => {
  const cars = await (await fetch('http://localhost:5000/api/v1/cars?limit=1')).json();
  const car = cars.data.cars[0];
  const d = (n) => new Date(Date.now() + 5.5*3600000 + n*86400000).toISOString().slice(0,10);
  const h = { 'Content-Type': 'application/json', 'X-Requested-With': 'DriveEase', 'X-Portal': 'user' };
  const b = await (await fetch('http://localhost:5000/api/v1/bookings', { method:'POST', headers:h, credentials:'include', body: JSON.stringify({ carId: car.id, bookingType:'daily', pickupDate: d(150), returnDate: d(151), customerInfo:{fullName:'Customer Two', email:'customer02@driveease.test', phone:'9820011002', idType:'Aadhaar', idNumber:'123412341234'} }) })).json();
  const p = await (await fetch('http://localhost:5000/api/v1/payments', { method:'POST', headers:h, credentials:'include', body: JSON.stringify({ bookingId: b.data.booking.id, method:'upi', upiId:'customer02@okaxis' }) })).json();
  return { id: b.data.booking.id, pay: p.success };
});
check('customer books and pays through the API', bk.pay === true, bk.id);
await cust.goto(BASE + '/my-bookings', { waitUntil: 'networkidle' }); await cust.waitForTimeout(800);
const cbell = cust.locator('button[aria-label^="Notifications"]').first();
await cbell.click(); await cust.waitForTimeout(500);
await cust.screenshot({ path: '/home/claude/pw/customer-bell.png' });
const payRow = cust.locator('[role=dialog] button', { hasText: 'Payment successful' }).first();
check('customer bell shows "Payment successful"', await payRow.count() > 0);
await payRow.click(); await cust.waitForTimeout(2000);
check('opens My Bookings on that booking', cust.url().includes(`booking=${bk.id}`), cust.url());
check('payment panel shows Paid (demo) and a transaction ID', await cust.getByText('Paid (demo)').count() > 0 && await cust.getByText(/DEMO-TXN-/).count() > 0);
await cust.screenshot({ path: '/home/claude/pw/customer-payment.png' });

console.log(out.join('\n'));
console.log('page errors (owner):', pageErrors.length ? pageErrors.slice(0,3) : 'none');
await browser.close();
