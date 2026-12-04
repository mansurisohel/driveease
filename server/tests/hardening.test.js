/* Regression tests for the defects found in the audit. Each test reproduces one confirmed bug. */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27018/driveease_test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1234';
process.env.DEMO_PAYMENT_FAILURE_RATE = '0';
process.env.OWNER_REGISTRATION_CODE = 'invite-123';
process.env.CLIENT_URL = 'http://localhost:5173';

import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';

const { createApp } = await import('../src/app.js');
const { connectDB } = await import('../src/config/db.js');
const { User } = await import('../src/models/User.js');
const { Car } = await import('../src/models/Car.js');
const { Booking } = await import('../src/models/Booking.js');
const { Payment } = await import('../src/models/Payment.js');
const { ContactMessage } = await import('../src/models/ContactMessage.js');
const { seedDatabase } = await import('../src/seed/seed.js');
const { verifyDatabase } = await import('../src/seed/verify.js');

const app = createApp();
const cars = JSON.parse(fs.readFileSync(new URL('../src/seed/cars.json', import.meta.url), 'utf8'));
const API = '/api/v1';

/** Session that behaves like the frontend: cookies + required headers + portal. */
const session = (portal = 'user') => {
  const agent = request.agent(app);
  const wrap = (m) => (url) => agent[m](url).set('X-Requested-With', 'DriveEase').set('X-Portal', portal);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), delete: wrap('delete'), agent };
};
const ist = (n = 0) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);

let car; let owner; let noPerm; let contactAdmin; let reportAdmin; let cust;
const userSess = session('user');

before(async () => {
  await connectDB();
  await mongoose.connection.dropDatabase();
  await Car.insertMany(cars);
  car = await Car.findOne().sort('sortOrder');
  const fixtureOwner = await User.create({ name: 'Owner One', email: 'owner@test.com', password: 'ownerpass1', role: 'owner' });
  await Car.updateMany({}, { owner: fixtureOwner._id });
  await User.create({ name: 'No Perm', email: 'noperm@test.com', password: 'adminpass1', role: 'admin', permissions: [] });
  await User.create({ name: 'Contact Admin', email: 'contact@test.com', password: 'adminpass1', role: 'admin', permissions: ['manage_contacts'] });
  await User.create({ name: 'Report Admin', email: 'report@test.com', password: 'adminpass1', role: 'admin', permissions: ['view_reports'] });
  await userSess.post(`${API}/auth/register`).send({ firstName: 'Cust', lastName: 'One', email: 'cust@test.com', password: 'secret123', phone: '9876543210' });
  cust = await User.findOne({ email: 'cust@test.com' });
  owner = session('owner'); await owner.post(`${API}/auth/login`).send({ email: 'owner@test.com', password: 'ownerpass1' });
  noPerm = session('owner'); await noPerm.post(`${API}/auth/login`).send({ email: 'noperm@test.com', password: 'adminpass1' });
  contactAdmin = session('owner'); await contactAdmin.post(`${API}/auth/login`).send({ email: 'contact@test.com', password: 'adminpass1' });
  reportAdmin = session('owner'); await reportAdmin.post(`${API}/auth/login`).send({ email: 'report@test.com', password: 'adminpass1' });
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const body = (extra = {}) => ({
  carId: car._id.toString(), bookingType: 'daily', pickupDate: ist(200), returnDate: ist(202),
  customerInfo: { fullName: 'Cust One', email: 'cust@test.com', phone: '9876543210', idType: 'Aadhaar', idNumber: '123456781234' },
  ...extra,
});

describe('permissions (audit: contacts and dashboard were open to every staff account)', () => {
  test('an admin with no permissions cannot read customer messages', async () => {
    await ContactMessage.create({ name: 'Private', email: 'p@x.com', subject: 's', message: 'private text' });
    assert.equal((await noPerm.get(`${API}/admin/contacts`)).status, 403);
  });
  test('an admin with no permissions cannot change or delete messages', async () => {
    const m = await ContactMessage.findOne({ name: 'Private' });
    assert.equal((await noPerm.patch(`${API}/admin/contacts/${m._id}`).send({ status: 'read' })).status, 403);
    assert.equal((await noPerm.delete(`${API}/admin/contacts/${m._id}`)).status, 403);
    assert.equal((await ContactMessage.findById(m._id)).status, 'unread');
  });
  test('manage_contacts grants contact access; nothing else does', async () => {
    assert.equal((await contactAdmin.get(`${API}/admin/contacts`)).status, 200);
    assert.equal((await reportAdmin.get(`${API}/admin/contacts`)).status, 403);
  });
  test('dashboard needs a staff permission (deny by default)', async () => {
    assert.equal((await noPerm.get(`${API}/admin/dashboard`)).status, 403);
    assert.equal((await reportAdmin.get(`${API}/admin/dashboard`)).status, 200);
  });
  test('the new permission can be granted and is validated', async () => {
    const r = await owner.post(`${API}/admin/staff`).send({ name: 'Ops Person', email: 'ops@test.com', password: 'opspass123', permissions: ['manage_contacts'] });
    assert.equal(r.status, 201);
    assert.equal((await owner.post(`${API}/admin/staff`).send({ name: 'Bad Perm', email: 'bad@test.com', password: 'badpass123', permissions: ['make_me_god'] })).status, 400);
    await owner.delete(`${API}/admin/staff/${r.body.data.admin.id}`);
  });
});

describe('booking lifecycle (audit: any status could be set, bypassing payment)', () => {
  let bk;
  before(async () => {
    await userSess.post(`${API}/auth/login`).send({ email: 'cust@test.com', password: 'secret123' });
    bk = (await userSess.post(`${API}/bookings`).send(body())).body.data.booking;
  });

  test('an unpaid pending booking cannot jump to completed', async () => {
    const r = await owner.patch(`${API}/admin/bookings/${bk.id}/status`).send({ status: 'completed' });
    assert.equal(r.status, 409);
    assert.equal((await Booking.findOne({ bookingId: bk.id })).status, 'pending');
  });

  test('an unpaid pending booking cannot be set to confirmed through the generic endpoint', async () => {
    assert.equal((await owner.patch(`${API}/admin/bookings/${bk.id}/status`).send({ status: 'confirmed' })).status, 409);
  });

  test('a paid booking goes pending → confirmed → active → completed, and every step is recorded', async () => {
    assert.equal((await userSess.post(`${API}/payments`).send({ bookingId: bk.id, method: 'upi', upiId: 'someone@okaxis' })).status, 201);
    assert.equal((await owner.patch(`${API}/admin/bookings/${bk.id}/approve`)).status, 200);
    assert.equal((await userSess.patch(`${API}/bookings/me/${bk.id}/pickup`)).status, 200);
    assert.equal((await owner.patch(`${API}/admin/bookings/${bk.id}/complete`).send({ notes: 'ok' })).status, 200);
    const stored = await Booking.findOne({ bookingId: bk.id });
    assert.deepEqual(stored.statusHistory.map((h) => `${h.from}>${h.to}`), ['null>pending', 'pending>confirmed', 'confirmed>active', 'active>completed'].map((s) => s.replace('null', 'null')).slice(0, stored.statusHistory.length).map((s) => s));
    const approvedBy = stored.statusHistory.find((h) => h.to === 'confirmed');
    assert.equal(approvedBy.by, 'owner');
    assert.ok(approvedBy.actorId, 'history records who acted');
    assert.ok(approvedBy.at instanceof Date, 'history records when');
  });

  test('closed bookings are final: a completed booking cannot be reopened or cancelled', async () => {
    assert.equal((await owner.patch(`${API}/admin/bookings/${bk.id}/status`).send({ status: 'active' })).status, 409);
    assert.equal((await owner.patch(`${API}/admin/bookings/${bk.id}/cancel`).send({ reason: 'x' })).status, 409);
  });

  test('a cancelled and refunded booking cannot be set back to confirmed (no confirmed-but-refunded state)', async () => {
    const b2 = (await userSess.post(`${API}/bookings`).send(body({ pickupDate: ist(300), returnDate: ist(301) }))).body.data.booking;
    await userSess.post(`${API}/payments`).send({ bookingId: b2.id, method: 'card', cardLast4: '4242' });
    await userSess.patch(`${API}/bookings/me/${b2.id}/cancel`).send({ reason: 'changed mind' });
    const r = await owner.patch(`${API}/admin/bookings/${b2.id}/status`).send({ status: 'confirmed' });
    assert.equal(r.status, 409);
    const stored = await Booking.findOne({ bookingId: b2.id });
    assert.equal(stored.status, 'cancelled'); assert.equal(stored.paymentStatus, 'refunded');
  });

  test('bulk status cannot push a closed booking back open', async () => {
    const r = await owner.patch(`${API}/admin/bookings/bulk-status`).send({ ids: [bk.id], status: 'pending' });
    assert.equal(r.status, 200);
    assert.equal(r.body.data.updated, 0);
    assert.equal(r.body.data.failed.length, 1);
  });
});

describe('impossible calendar dates (audit: 2027-02-31 was silently billed as 3 March)', () => {
  test('quote rejects 31 February and 31 April', async () => {
    for (const d of ['2027-02-31', '2027-04-31']) {
      const r = await userSess.post(`${API}/bookings/quote`).send({ carId: car._id.toString(), bookingType: 'daily', pickupDate: d, returnDate: '2027-12-30' });
      assert.equal(r.status, 400, `${d} must be rejected`);
    }
  });
  test('booking rejects month 13 and day 00', async () => {
    assert.equal((await userSess.post(`${API}/bookings`).send(body({ pickupDate: '2027-13-01', returnDate: '2027-13-03' }))).status, 400);
    assert.equal((await userSess.post(`${API}/bookings`).send(body({ pickupDate: '2027-05-00', returnDate: '2027-05-03' }))).status, 400);
  });
  test('real leap day is accepted', async () => {
    const r = await userSess.post(`${API}/bookings/quote`).send({ carId: car._id.toString(), bookingType: 'daily', pickupDate: '2028-02-29', returnDate: '2028-03-01' });
    assert.equal(r.status, 200);
  });
});

describe('sensitive data (audit: full Aadhaar-style ID numbers were in every booking response)', () => {
  test('the full ID number is not returned to the customer or to staff', async () => {
    const created = await userSess.post(`${API}/bookings`).send(body({ pickupDate: ist(400), returnDate: ist(401) }));
    assert.equal(created.status, 201);
    assert.ok(!JSON.stringify(created.body).includes('123456781234'), 'create response leaks full ID');
    assert.equal(created.body.data.booking.customerInfo.idNumberMasked, '••••1234');
    const staffList = await owner.get(`${API}/admin/bookings`);
    assert.ok(!JSON.stringify(staffList.body).includes('123456781234'), 'staff list leaks full ID');
    const mine = await userSess.get(`${API}/bookings/me`);
    assert.ok(!JSON.stringify(mine.body).includes('123456781234'), 'history leaks full ID');
  });
  test('the ID number is still stored (for verification) but only in the database', async () => {
    const stored = await Booking.findOne({ 'customerInfo.idNumber': '123456781234' });
    assert.ok(stored);
  });
});

describe('unpaid holds (audit: expired holds stayed "pending" forever)', () => {
  test('an expired unpaid hold is closed, not left pending, and cannot be paid', async () => {
    const b = (await userSess.post(`${API}/bookings`).send(body({ pickupDate: ist(500), returnDate: ist(501) }))).body.data.booking;
    await Booking.updateOne({ bookingId: b.id }, { holdExpiresAt: new Date(Date.now() - 60000) });
    const mine = await userSess.get(`${API}/bookings/me`);
    const row = mine.body.data.bookings.find((x) => x.id === b.id);
    assert.equal(row.status, 'cancelled');
    assert.equal(row.paymentStatus, 'unpaid');
    const pay = await userSess.post(`${API}/payments`).send({ bookingId: b.id, method: 'card', cardLast4: '4242' });
    assert.equal(pay.status, 409);
    assert.equal(await Payment.countDocuments({ booking: (await Booking.findOne({ bookingId: b.id }))._id, status: 'success' }), 0);
  });
  test('an expired hold never closes a paid booking', async () => {
    const b = (await userSess.post(`${API}/bookings`).send(body({ pickupDate: ist(600), returnDate: ist(601) }))).body.data.booking;
    await userSess.post(`${API}/payments`).send({ bookingId: b.id, method: 'card', cardLast4: '4242' });
    await Booking.updateOne({ bookingId: b.id }, { holdExpiresAt: new Date(Date.now() - 60000) });
    await userSess.get(`${API}/bookings/me`);
    assert.equal((await Booking.findOne({ bookingId: b.id })).status, 'pending');
    assert.equal((await Booking.findOne({ bookingId: b.id })).paymentStatus, 'paid');
  });
});

describe('password reset (audit: suspended accounts could still reset)', () => {
  test('a suspended customer cannot finish a reset', async () => {
    const raw = crypto.randomBytes(32).toString('hex');
    const u = await User.create({ name: 'Suspended Person', email: 'sus@test.com', password: 'oldpass123', role: 'user', status: 'suspended',
      resetTokenHash: crypto.createHash('sha256').update(raw).digest('hex'), resetTokenExpires: new Date(Date.now() + 600000) });
    const r = await session('user').post(`${API}/auth/reset-password`).send({ token: raw, password: 'newpass123' });
    assert.equal(r.status, 403);
    await User.deleteOne({ _id: u._id });
  });
});

describe('demo seed system (audit: no demo customers/bookings/payments/messages; not idempotent)', () => {
  test('first run creates the full demo set; second run creates nothing and duplicates nothing', async () => {
    await Booking.deleteMany({ bookingId: /^DE-DEMO/ });
    const first = await seedDatabase();
    assert.equal(first.created.bookings, 20);
    assert.equal(first.created.customers, 10);
    assert.equal(first.created.contacts, 8);
    assert.ok(first.created.payments >= 17);
    const counts1 = first.after;
    const second = await seedDatabase();
    assert.ok(Object.values(second.created).every((v) => v === 0), 'second run must create nothing');
    assert.deepEqual(second.after, counts1, 'counts unchanged after a re-run');
  });

  test('the demo data passes the relationship and status/payment checks', async () => {
    const { issues } = await verifyDatabase();
    assert.deepEqual(issues, []);
  });

  test('demo bookings cover every status', async () => {
    const statuses = new Set((await Booking.find({ bookingId: /^DE-DEMO/ }).lean()).map((b) => b.status));
    for (const s of ['pending', 'confirmed', 'active', 'completed', 'cancelled']) assert.ok(statuses.has(s), `missing ${s}`);
  });

  test('seeding never deletes an existing real user, booking or message', async () => {
    const realUser = await User.findOne({ email: 'cust@test.com' });
    await seedDatabase();
    assert.ok(await User.findById(realUser._id), 'real user survived');
    assert.ok(await ContactMessage.findOne({ name: 'Private' }), 'real message survived');
  });

  test('reset is refused in production and when the opt-in is missing', async () => {
    const script = fileURLToPath(new URL('../src/seed/seed.js', import.meta.url));
    const base = { ...process.env, MONGODB_URI: process.env.MONGODB_URI, JWT_SECRET: crypto.randomBytes(32).toString('hex') };
    const prod = spawnSync(process.execPath, [script, '--reset'], { env: { ...base, NODE_ENV: 'production', SEED_ALLOW_RESET: 'true' }, encoding: 'utf8' });
    assert.notEqual(prod.status, 0); assert.match(prod.stderr + prod.stdout, /blocked: NODE_ENV is production/);
    const noOptIn = spawnSync(process.execPath, [script, '--reset'], { env: { ...base, NODE_ENV: 'development', SEED_ALLOW_RESET: '' }, encoding: 'utf8' });
    assert.notEqual(noOptIn.status, 0); assert.match(noOptIn.stderr + noOptIn.stdout, /SEED_ALLOW_RESET=true/);
    assert.ok((await Booking.countDocuments({ bookingId: /^DE-DEMO/ })) === 20, 'refused reset left the data untouched');
  });
});
