import { chromium } from 'playwright';
const BASE='http://localhost:5173';
const b = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote'] });
const rows=[];
async function measure(p, label){
  const m = await p.evaluate(() => { const el=document.documentElement; const wide=[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect(); return r.right>window.innerWidth+1 && r.width>0 && getComputedStyle(e).position!=='fixed'}).slice(0,3).map(e=>(e.className||e.tagName).toString().slice(0,50)); return {sw:el.scrollWidth,cw:el.clientWidth,wide}; });
  rows.push(`${m.sw>m.cw?'OVERFLOW':'ok      '} ${label} scroll=${m.sw} client=${m.cw}${m.wide.length? ' wide:'+m.wide.join(' | '):''}`);
}
// public forms
{ const c = await b.newContext({ viewport:{width:375,height:812} }); const p = await c.newPage();
  for (const path of ['/login','/register','/contact','/forgot-password','/owner-login','/owner-register']) {
    await p.goto(BASE+path,{waitUntil:'networkidle'}).catch(()=>{}); await p.waitForTimeout(400); await measure(p, 'public '+path);
    if (path==='/login') await p.screenshot({path:'/home/claude/pw/m-login.png', fullPage:false});
    if (path==='/contact') await p.screenshot({path:'/home/claude/pw/m-contact.png', fullPage:false});
  }
  await c.close(); }
// customer
{ const c = await b.newContext({ viewport:{width:375,height:812} }); const p = await c.newPage();
  await p.goto(BASE+'/login',{waitUntil:'networkidle'}); await p.fill('#login-email','customer02@driveease.test'); await p.locator('input[type="password"]').first().fill('customer123'); await p.locator('button[type="submit"]').first().click(); await p.waitForTimeout(1500);
  for (const path of ['/my-bookings','/manage-account']) { await p.goto(BASE+path,{waitUntil:'networkidle'}); await p.waitForTimeout(500); await measure(p,'customer '+path); }
  await p.goto(BASE+'/my-bookings',{waitUntil:'networkidle'}); await p.waitForTimeout(500);
  await p.locator('button[aria-label^="Notifications"]:visible').first().click(); await p.waitForTimeout(400);
  await p.screenshot({path:'/home/claude/pw/m-customer-bell.png'});
  await c.close(); }
// owner
{ const c = await b.newContext({ viewport:{width:375,height:812} }); const p = await c.newPage();
  await p.goto(BASE+'/owner-login',{waitUntil:'networkidle'}); await p.fill('#o-email','owner@driveease.com'); await p.locator('#o-pwd').fill('password123'); await p.locator('button[type="submit"]').first().click();
  await p.waitForURL(u=>new URL(u).pathname==='/owner',{timeout:15000}).catch(()=>{}); await p.waitForTimeout(800);
  for (const path of ['/owner','/owner/add-car','/owner/manage-cars','/owner/manage-bookings','/owner/manage-admins','/owner/analytics']) { await p.goto(BASE+path,{waitUntil:'networkidle'}); await p.waitForTimeout(500); await measure(p,'owner '+path); }
  await p.goto(BASE+'/owner',{waitUntil:'networkidle'}); await p.waitForTimeout(500);
  await p.locator('button[aria-label^="Notifications"]:visible').first().click(); await p.waitForTimeout(400);
  await p.screenshot({path:'/home/claude/pw/m-owner-bell.png'});
  await c.close(); }
console.log(rows.join('\n')); await b.close();
