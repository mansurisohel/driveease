process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27018/driveease_test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1234';
process.env.DEMO_PAYMENT_FAILURE_RATE = '0';
process.env.OWNER_REGISTRATION_CODE = 'invite-123';
process.env.CLIENT_URL = 'http://localhost:5173';

import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';

const { createApp } = await import('../src/app.js');
const { connectDB } = await import('../src/config/db.js');
const { User } = await import('../src/models/User.js');
const { Car } = await import('../src/models/Car.js');
const { Booking } = await import('../src/models/Booking.js');
const { Payment } = await import('../src/models/Payment.js');

const app = createApp();
const cars = JSON.parse(fs.readFileSync(new URL('../src/seed/cars.json', import.meta.url), 'utf8'));

/** supertest agent that behaves like the frontend: cookies + required headers + portal. */
const client = (portal = 'user') => {
  const agent = request.agent(app);
  const wrap = (m) => (url, ...a) => agent[m](url).set('X-Requested-With', 'DriveEase').set('X-Portal', portal);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), delete: wrap('delete') };
};
const day = (n) => new Date(Date.now() + (5.5 * 3600000) + n * 86400000).toISOString().slice(0, 10);
const API = '/api/v1';

let carA; let carB; let carC;
before(async () => {
  await connectDB();
  await mongoose.connection.dropDatabase();
  await Car.insertMany(cars);
  const fixtureOwner = await User.create({ name: 'Owner One', email: 'owner@test.com', password: 'ownerpass1', role: 'owner' });
  await Car.updateMany({}, { owner: fixtureOwner._id });
  await User.create({ name: 'Bookings Admin', email: 'bk@test.com', password: 'adminpass1', role: 'admin', permissions: ['manage_bookings'] });
  await User.create({ name: 'Reports Admin', email: 'rep@test.com', password: 'adminpass1', role: 'admin', permissions: ['view_reports'] });
  [carA, carB, carC] = await Car.find().sort('sortOrder').limit(3);
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const reg = (c, email, extra = {}) => c.post(`${API}/auth/register`).send({ firstName: 'Test', lastName: 'User', email, password: 'secret123', phone: '9876543210', ...extra });

describe('auth', () => {
  test('register → me → logout → me(401); password stored hashed', async () => {
    const c = client();
    const r = await reg(c, 'a@test.com');
    assert.equal(r.status, 201);
    assert.equal(r.body.data.user.role, 'user');
    assert.ok(!('password' in r.body.data.user));
    assert.match(r.headers['set-cookie'].join(';'), /de_user_token=.*HttpOnly/i);
    const stored = await User.findOne({ email: 'a@test.com' }).select('+password');
    assert.ok(stored.password.startsWith('$2'), 'bcrypt hash');
    assert.equal((await c.get(`${API}/auth/me`)).body.data.user.email, 'a@test.com');
    assert.equal((await c.post(`${API}/auth/logout`)).status, 200);
    assert.equal((await c.get(`${API}/auth/me`)).status, 401);
  });
  test('duplicate email → 409; weak password / bad email → 400', async () => {
    const c = client();
    assert.equal((await reg(c, 'A@test.com')).status, 409);
    assert.equal((await reg(c, 'b@test.com', { password: 'short' })).status, 400);
    assert.equal((await reg(c, 'not-an-email')).status, 400);
  });
  test('login ok / wrong password / unknown email give generic 401', async () => {
    const c = client();
    assert.equal((await c.post(`${API}/auth/login`).send({ email: 'a@test.com', password: 'secret123' })).status, 200);
    const bad = await c.post(`${API}/auth/login`).send({ email: 'a@test.com', password: 'nope-nope1' });
    const none = await c.post(`${API}/auth/login`).send({ email: 'ghost@test.com', password: 'nope-nope1' });
    assert.equal(bad.status, 401); assert.equal(none.status, 401);
    assert.equal(bad.body.message, none.body.message);
  });
  test('portals are separated: customer cannot log in on owner portal and vice-versa', async () => {
    assert.equal((await client('owner').post(`${API}/auth/login`).send({ email: 'a@test.com', password: 'secret123' })).status, 401);
    assert.equal((await client('user').post(`${API}/auth/login`).send({ email: 'owner@test.com', password: 'ownerpass1' })).status, 401);
    assert.equal((await client('owner').post(`${API}/auth/login`).send({ email: 'owner@test.com', password: 'ownerpass1' })).status, 200);
  });
  test('owner self-registration needs the invite code', async () => {
    const c = client('owner');
    const body = { firstName: 'N', lastName: 'O', email: 'newowner@test.com', password: 'ownerpass1' };
    assert.equal((await c.post(`${API}/auth/owner/register`).send(body)).status, 403);
    assert.equal((await c.post(`${API}/auth/owner/register`).send({ ...body, registrationCode: 'wrong' })).status, 403);
    assert.equal((await c.post(`${API}/auth/owner/register`).send({ ...body, registrationCode: 'invite-123' })).status, 201);
  });
  test('CSRF: state-changing request without the client header is rejected; CORS blocks other origins', async () => {
    const r = await request(app).post(`${API}/auth/login`).send({ email: 'a@test.com', password: 'secret123' });
    assert.equal(r.status, 403);
    const pre = await request(app).options(`${API}/auth/login`).set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    assert.ok(!pre.headers['access-control-allow-origin']);
  });
  test('changing password invalidates older sessions', async () => {
    const c1 = client(); const c2 = client();
    await reg(c1, 'pw@test.com');
    await c2.post(`${API}/auth/login`).send({ email: 'pw@test.com', password: 'secret123' });
    await new Promise((r) => setTimeout(r, 1100));
    assert.equal((await c1.post(`${API}/users/me/password`).send({ currentPassword: 'secret123', newPassword: 'newsecret123' })).status, 200);
    assert.equal((await c1.get(`${API}/auth/me`)).status, 200);
    assert.equal((await c2.get(`${API}/auth/me`)).status, 401);
  });
  test('NoSQL operator injection in login is neutralised', async () => {
    const r = await client().post(`${API}/auth/login`).send({ email: { $gt: '' }, password: { $gt: '' } });
    assert.equal(r.status, 400);
  });
});

describe('cars', () => {
  test('list, search, category filter, price range, sort, details, meta', async () => {
    const c = client();
    const all = await c.get(`${API}/cars`);
    assert.equal(all.body.data.cars.length, 22);
    assert.ok(all.body.data.cars[0].image.startsWith('/cars/'));
    assert.equal((await c.get(`${API}/cars?search=bmw`)).body.data.cars.every((x) => x.brand === 'BMW'), true);
    const sedans = (await c.get(`${API}/cars?category=sedan`)).body.data.cars;
    assert.ok(sedans.length > 0 && sedans.every((x) => x.category === 'Sedan'));
    const asc = (await c.get(`${API}/cars?sortBy=price-asc`)).body.data.cars.map((x) => x.pricePerDay);
    assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
    const ranged = (await c.get(`${API}/cars?minPrice=3000&maxPrice=5000`)).body.data.cars;
    assert.ok(ranged.every((x) => x.pricePerDay >= 3000 && x.pricePerDay <= 5000));
    assert.equal((await c.get(`${API}/cars/${carA.id}`)).body.data.car.model, carA.model);
    assert.equal((await c.get(`${API}/cars/000000000000000000000000`)).status, 404);
    assert.ok((await c.get(`${API}/cars/meta`)).body.data.categories.length > 3);
  });
  test('regex in search is escaped (no ReDoS / injection)', async () => {
    const r = await client().get(`${API}/cars?search=${encodeURIComponent('(a+)+$')}`);
    assert.equal(r.status, 200); assert.equal(r.body.data.cars.length, 0);
  });
});

describe('bookings + payments', () => {
  let u1; let u2; let bk;
  before(async () => { u1 = client(); u2 = client(); await reg(u1, 'u1@test.com'); await reg(u2, 'u2@test.com'); });
  const body = (car, extra = {}) => ({ carId: car.id, bookingType: 'daily', pickupDate: day(10), returnDate: day(13), ...extra });

  test('requires login', async () => assert.equal((await client().post(`${API}/bookings`).send(body(carA))).status, 401));

  test('server computes price (ignores client-sent totals): 3 days + 18% GST + ₹49 − FIRSTDRIVE 15%', async () => {
    const r = await u1.post(`${API}/bookings`).send({ ...body(carA, { couponCode: 'FIRSTDRIVE' }), totalPrice: 1, pricing: { total: 1 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const base = 3 * carA.pricePerDay;
    const expected = base + Math.round(base * 0.18) + 49 - Math.round(base * 0.15);
    assert.equal(r.body.data.booking.totalPrice, expected);
    assert.equal(r.body.data.booking.status, 'pending');
    assert.equal(r.body.data.booking.paymentStatus, 'unpaid');
    assert.match(r.body.data.booking.id, /^DE-\d{8}-[A-Z0-9]{5}$/);
    bk = r.body.data.booking;
  });
  test('hourly pricing + 2-hour minimum', async () => {
    const h = { carId: carB.id, bookingType: 'hourly', pickupDate: day(20), pickupTime: '10:00', hours: 3 };
    const q = await u1.post(`${API}/bookings/quote`).send(h);
    const perHour = carB.pricePerHour || Math.round(carB.pricePerDay / 8);
    assert.equal(q.body.data.pricing.baseFare, 3 * perHour);
    assert.equal((await u1.post(`${API}/bookings/quote`).send({ ...h, hours: 1 })).status, 400);
  });
  test('rejects past dates, return<=pickup, invalid coupon, unknown car', async () => {
    assert.equal((await u1.post(`${API}/bookings`).send(body(carC, { pickupDate: '2020-01-01', returnDate: '2020-01-03' }))).status, 400);
    assert.equal((await u1.post(`${API}/bookings`).send(body(carC, { returnDate: day(10) }))).status, 400);
    assert.equal((await u1.post(`${API}/bookings`).send(body(carC, { couponCode: 'FAKE99' }))).status, 400);
    assert.equal((await u1.post(`${API}/bookings`).send(body({ id: '000000000000000000000000' }))).status, 404);
  });
  test('conflict prevention: overlapping dates → 409, adjacent dates OK', async () => {
    assert.equal((await u2.post(`${API}/bookings`).send(body(carA, { pickupDate: day(12), returnDate: day(15) }))).status, 409);
    assert.equal((await u2.post(`${API}/bookings`).send(body(carA, { pickupDate: day(10), returnDate: day(13) }))).status, 409);
    assert.equal((await u2.post(`${API}/bookings`).send(body(carA, { pickupDate: day(13), returnDate: day(15) }))).status, 201);
  });
  test('simultaneous identical requests: exactly one wins', async () => {
    const results = await Promise.all([1, 2, 3, 4].map((i) => (i % 2 ? u1 : u2).post(`${API}/bookings`).send(body(carC, { pickupDate: day(30), returnDate: day(32) }))));
    assert.equal(results.filter((r) => r.status === 201).length, 1, results.map((r) => r.status).join(','));
  });
  test('FIRSTDRIVE is refused for a user who already has a booking', async () => {
    assert.equal((await u1.post(`${API}/bookings`).send(body(carB, { pickupDate: day(40), returnDate: day(41), couponCode: 'FIRSTDRIVE' }))).status, 400);
    assert.equal((await u1.post(`${API}/bookings`).send(body(carB, { pickupDate: day(40), returnDate: day(41), couponCode: 'SAVE5' }))).status, 201);
  });
  test('an expired UNPAID hold stops blocking the car', async () => {
    const dates = { pickupDate: day(60), returnDate: day(62) };
    const first = await u1.post(`${API}/bookings`).send(body(carB, dates));
    assert.equal((await u2.post(`${API}/bookings`).send(body(carB, dates))).status, 409);
    await Booking.updateOne({ bookingId: first.body.data.booking.id }, { holdExpiresAt: new Date(Date.now() - 1000) });
    assert.equal((await u2.post(`${API}/bookings`).send(body(carB, dates))).status, 201);
  });

  test('payment: only owner of booking; no card data accepted/stored; success marks paid', async () => {
    assert.equal((await u2.post(`${API}/payments`).send({ bookingId: bk.id, method: 'upi', upiId: 'bob@okaxis' })).status, 404);
    const r = await u1.post(`${API}/payments`).send({ bookingId: bk.id, method: 'card', cardBrand: 'visa', cardLast4: '4242', cardNumber: '4242424242424242', cvv: '123' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.payment.status, 'success');
    assert.equal(r.body.data.payment.isDemo, true);
    assert.match(r.body.data.payment.transactionRef, /^DEMO-TXN-/);
    assert.equal(r.body.data.payment.methodHint, 'VISA ••••4242');
    assert.equal(r.body.data.booking.paymentStatus, 'paid');
    const raw = JSON.stringify(await Payment.find().lean());
    assert.ok(!raw.includes('4242424242424242') && !raw.includes('"cvv"'));
  });
  test('duplicate payment is blocked (sequential AND concurrent) — exactly one success per booking', async () => {
    assert.equal((await u1.post(`${API}/payments`).send({ bookingId: bk.id, method: 'upi', upiId: 'x@okaxis' })).status, 409);
    const b2 = (await u1.post(`${API}/bookings`).send(body(carC, { pickupDate: day(80), returnDate: day(81) }))).body.data.booking;
    const rs = await Promise.all([1, 2, 3].map(() => u1.post(`${API}/payments`).send({ bookingId: b2.id, method: 'netbank', bank: 'HDFC Bank' })));
    assert.equal(rs.filter((r) => r.status === 201).length, 1, rs.map((r) => r.status).join(','));
    assert.equal(await Payment.countDocuments({ booking: (await Booking.findOne({ bookingId: b2.id }))._id, status: 'success' }), 1);
  });
  test('idempotency key returns the original payment instead of charging twice', async () => {
    const b = (await u2.post(`${API}/bookings`).send(body(carC, { pickupDate: day(90), returnDate: day(91) }))).body.data.booking;
    const hdr = (c) => c.post(`${API}/payments`).set('Idempotency-Key', 'key-abc-123').send({ bookingId: b.id, method: 'wallet', wallet: 'Paytm' });
    const a = await hdr(u2); const again = await hdr(u2);
    assert.equal(a.status, 201); assert.equal(again.status, 200);
    assert.equal(a.body.data.payment.transactionRef, again.body.data.payment.transactionRef);
  });
  test('failed demo payment: recorded as failed, booking stays unpaid and can be retried', async () => {
    const b = (await u2.post(`${API}/bookings`).send(body(carC, { pickupDate: day(100), returnDate: day(101) }))).body.data.booking;
    const f = await u2.post(`${API}/payments`).send({ bookingId: b.id, method: 'upi', upiId: 'bob@okaxis', simulate: 'failure' });
    assert.equal(f.status, 402); assert.equal(f.body.data.payment.status, 'failed');
    assert.equal((await Booking.findOne({ bookingId: b.id })).paymentStatus, 'unpaid');
    assert.equal((await u2.post(`${API}/payments`).send({ bookingId: b.id, method: 'upi', upiId: 'bob@okaxis', simulate: 'success' })).status, 201);
  });
  test('payment history lists only my payments; booking history only my bookings', async () => {
    const mine = (await u1.get(`${API}/payments/me`)).body.data.payments;
    assert.ok(mine.length >= 2); assert.ok(mine.every((p) => p.userId === mine[0].userId));
    const list = (await u1.get(`${API}/bookings/me`)).body.data.bookings;
    assert.ok(list.every((b) => b.userId === list[0].userId));
    assert.equal((await u2.get(`${API}/bookings/me/${bk.id}`)).status, 404);
  });

  describe('lifecycle + cancellation', () => {
    const owner = client('owner'); const bkAdmin = client('owner'); const repAdmin = client('owner');
    before(async () => {
      await owner.post(`${API}/auth/login`).send({ email: 'owner@test.com', password: 'ownerpass1' });
      await bkAdmin.post(`${API}/auth/login`).send({ email: 'bk@test.com', password: 'adminpass1' });
      await repAdmin.post(`${API}/auth/login`).send({ email: 'rep@test.com', password: 'adminpass1' });
    });
    test('approve → pickup → return request → complete', async () => {
      assert.equal((await u1.patch(`${API}/admin/bookings/${bk.id}/approve`)).status, 403); // signed-in customer is forbidden
      assert.equal((await owner.patch(`${API}/admin/bookings/${bk.id}/approve`)).body.data.booking.status, 'confirmed');
      assert.equal((await u1.patch(`${API}/bookings/me/${bk.id}/pickup`)).body.data.booking.status, 'active');
      assert.equal((await u1.patch(`${API}/bookings/me/${bk.id}/return-request`).send({ condition: 'good', notes: 'ok' })).body.data.booking.returnRequested, true);
      const done = await bkAdmin.patch(`${API}/admin/bookings/${bk.id}/complete`).send({ notes: 'all good' });
      assert.equal(done.body.data.booking.status, 'completed');
    });
    test('cannot approve an unpaid booking; user cancel of a paid booking refunds the demo payment', async () => {
      const b = (await u1.post(`${API}/bookings`).send(body(carA, { pickupDate: day(120), returnDate: day(121) }))).body.data.booking;
      assert.equal((await owner.patch(`${API}/admin/bookings/${b.id}/approve`)).status, 409);
      await u1.post(`${API}/payments`).send({ bookingId: b.id, method: 'card', cardLast4: '1111' });
      const c = await u1.patch(`${API}/bookings/me/${b.id}/cancel`).send({ reason: 'plans changed' });
      assert.equal(c.body.data.booking.status, 'cancelled'); assert.equal(c.body.data.booking.paymentStatus, 'refunded');
      assert.equal((await Payment.findOne({ booking: (await Booking.findOne({ bookingId: b.id }))._id })).status, 'refunded');
      // freed dates can be booked again
      assert.equal((await u2.post(`${API}/bookings`).send(body(carA, { pickupDate: day(120), returnDate: day(121) }))).status, 201);
      assert.equal((await u1.patch(`${API}/bookings/me/${b.id}/cancel`)).status, 409); // already cancelled
    });
    test('a customer cannot cancel/modify someone else’s booking', async () => {
      assert.equal((await u2.patch(`${API}/bookings/me/${bk.id}/cancel`)).status, 404);
    });
    test('admin permissions are enforced on the backend', async () => {
      assert.equal((await repAdmin.get(`${API}/admin/bookings`)).status, 403);            // view_reports only
      assert.equal((await bkAdmin.get(`${API}/admin/bookings`)).status, 200);             // manage_bookings
      assert.equal((await bkAdmin.get(`${API}/admin/users`)).status, 403);
      assert.equal((await repAdmin.get(`${API}/admin/payments`)).status, 200);
      assert.equal((await bkAdmin.delete(`${API}/admin/cars/${carA.id}`)).status, 403);
      assert.equal((await bkAdmin.get(`${API}/admin/staff`)).status, 403);               // owner-only
      assert.equal((await owner.get(`${API}/admin/staff`)).status, 200);
      assert.equal((await u1.get(`${API}/admin/bookings`)).status, 403);
      assert.equal((await client().get(`${API}/admin/bookings`)).status, 401); // anonymous
    });
    test('dashboard stats are real (revenue from successful demo payments)', async () => {
      const d = (await owner.get(`${API}/admin/dashboard`)).body.data;
      const rev = (await Payment.aggregate([{ $match: { status: 'success' } }, { $group: { _id: null, t: { $sum: '$amount' } } }]))[0].t;
      assert.equal(d.totalRevenue, rev); assert.equal(d.totalCars, 22); assert.ok(d.totalUsers >= 3);
    });
    test('owner can create/suspend/reset/remove staff admins; suspended admin cannot log in', async () => {
      const mk = await owner.post(`${API}/admin/staff`).send({ name: 'New Admin', email: 'new@test.com', password: 'newadmin123', permissions: ['manage_cars'] });
      assert.equal(mk.status, 201);
      const id = mk.body.data.admin.id;
      assert.equal((await client('owner').post(`${API}/auth/login`).send({ email: 'new@test.com', password: 'newadmin123' })).status, 200);
      await owner.patch(`${API}/admin/staff/${id}`).send({ status: 'suspended' });
      assert.equal((await client('owner').post(`${API}/auth/login`).send({ email: 'new@test.com', password: 'newadmin123' })).status, 403);
      assert.equal((await owner.post(`${API}/admin/staff/${id}/reset-password`).send({ newPassword: 'resetpass99' })).status, 200);
      assert.equal((await owner.delete(`${API}/admin/staff/${id}`)).status, 200);
    });
    test('car admin: validation, image required, cannot delete car with open bookings', async () => {
      const mgr = client('owner');
      await mgr.post(`${API}/auth/login`).send({ email: 'owner@test.com', password: 'ownerpass1' });
      assert.equal((await mgr.post(`${API}/admin/cars`).field('brand', 'X')).status, 400);            // validation
      const valid = { brand: 'Tata', model: 'Punch', year: 2024, category: 'SUV', seatingCapacity: 5, fuelType: 'Petrol', transmission: 'Manual', pricePerDay: 3000, location: 'Surat' };
      const r = await mgr.post(`${API}/admin/cars`).field(valid);
      assert.equal(r.status, 400); assert.match(r.body.message, /image is required/i);                 // image required
      const withImg = await mgr.post(`${API}/admin/cars`).field(valid).attach('image', Buffer.from('x'), { filename: 'a.gif', contentType: 'image/gif' });
      assert.equal(withImg.status, 400); assert.match(withImg.body.message, /JPG, PNG or WebP/);       // type check
      const open = await Booking.findOne({ status: { $in: ['pending', 'confirmed', 'active'] } });
      assert.equal((await mgr.delete(`${API}/admin/cars/${open.car}`)).status, 409);
    });
    test('toggle availability blocks new bookings', async () => {
      assert.equal((await owner.patch(`${API}/admin/cars/${carB.id}/availability`)).body.data.car.availability, false);
      assert.equal((await u1.post(`${API}/bookings`).send(body(carB, { pickupDate: day(200), returnDate: day(201) }))).status, 409);
    });
  });
});

describe('contacts', () => {
  test('public submit (validated) → staff list/mark read/delete; customers cannot read', async () => {
    const pub = client();
    assert.equal((await pub.post(`${API}/contacts`).send({ name: 'A', email: 'bad', subject: 's', message: 'hi' })).status, 400);
    assert.equal((await pub.post(`${API}/contacts`).send({ name: 'Ann', email: 'ann@x.com', subject: 'Question', message: 'Hello there team' })).status, 201);
    const owner = client('owner'); await owner.post(`${API}/auth/login`).send({ email: 'owner@test.com', password: 'ownerpass1' });
    const l = (await owner.get(`${API}/admin/contacts`)).body.data;
    assert.equal(l.unreadCount, 1);
    assert.equal((await owner.patch(`${API}/admin/contacts/${l.messages[0].id}`).send({ status: 'read' })).body.data.message.status, 'read');
    assert.equal((await owner.delete(`${API}/admin/contacts/${l.messages[0].id}`)).status, 200);
    assert.equal((await pub.get(`${API}/admin/contacts`)).status, 401);
  });
});

describe('persistence', () => {
  test('data survives a "server restart" (new app instance, same DB)', async () => {
    const before = await Booking.countDocuments();
    const fresh = request.agent(createApp());
    const r = await fresh.post(`${API}/auth/login`).set('X-Requested-With', 'DriveEase').send({ email: 'u1@test.com', password: 'secret123' });
    assert.equal(r.status, 200);
    const list = await fresh.get(`${API}/bookings/me`).set('X-Requested-With', 'DriveEase');
    assert.ok(list.body.data.bookings.length >= 3);
    assert.equal(await Booking.countDocuments(), before);
  });
});
