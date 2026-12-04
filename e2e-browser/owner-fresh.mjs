import { chromium } from 'playwright';
const BASE='http://localhost:5173';
const b = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote'] });
// owner keeps the bookings page open
const own = await b.newPage({ viewport: { width: 1366, height: 900 } });
await own.goto(BASE+'/owner-login',{waitUntil:'networkidle'});
await own.fill('#o-email','owner@driveease.com'); await own.locator('#o-pwd').fill('password123');
await own.locator('button[type="submit"]').first().click();
await own.waitForURL(u=>new URL(u).pathname==='/owner',{timeout:15000}); await own.waitForTimeout(800);
await own.goto(BASE+'/owner/manage-bookings',{waitUntil:'networkidle'}); await own.waitForTimeout(1000);
// customer books through the API in another browser
const cust = await b.newPage();
await cust.goto(BASE+'/login',{waitUntil:'networkidle'});
await cust.fill('#login-email','customer04@driveease.test'); await cust.locator('input[type="password"]').first().fill('customer123');
await cust.locator('button[type="submit"]').first().click(); await cust.waitForTimeout(1500);
const id = await cust.evaluate(async () => {
  const h={'Content-Type':'application/json','X-Requested-With':'DriveEase','X-Portal':'user'};
  const cars=(await (await fetch('http://localhost:5000/api/v1/cars?limit=50')).json()).data.cars;
  const car=cars.find(c=>c.availability) ; const off = 400 + Math.floor(Math.random()*300);
  const d=(n)=>new Date(Date.now()+5.5*3600000+n*86400000).toISOString().slice(0,10);
  const r=await (await fetch('http://localhost:5000/api/v1/bookings',{method:'POST',headers:h,credentials:'include',body:JSON.stringify({carId:car.id,bookingType:'daily',pickupDate:d(off),returnDate:d(off+1),customerInfo:{fullName:'Fresh Test',email:'customer04@driveease.test',phone:'9820011004',idType:'Aadhaar',idNumber:'222233334444'}})})).json();
  return r.success ? r.data.booking.id : 'ERR:'+r.message;
});
console.log('created booking', id);
let seen=false; const t0=Date.now();
while (Date.now()-t0 < 40000) { await own.waitForTimeout(2000); if (await own.getByText(id).count()>0) { seen=true; break; } }
console.log(seen ? `PASS owner saw ${id} without reloading after ${Math.round((Date.now()-t0)/1000)}s` : `FAIL owner did not see ${id} within 40s`);
await own.screenshot({path:'/home/claude/pw/owner-fresh.png'});
await b.close();
