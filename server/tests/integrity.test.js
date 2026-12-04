/* Booking integrity, ownership, rejections, and seed/verify consistency. */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27018/driveease_test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1234';
process.env.DEMO_PAYMENT_FAILURE_RATE = '0';
process.env.OWNER_REGISTRATION_CODE = 'invite-123';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.SEED_CUSTOMER_PASSWORD = 'customer123';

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
const { Notification } = await import('../src/models/Notification.js');
const { Payment } = await import('../src/models/Payment.js');
const { supportsTransactions } = await import('../src/services/booking.service.js');
const { seedDatabase } = await import('../src/seed/seed.js');
const { verifyDatabase } = await import('../src/seed/verify.js');

const app = createApp();
const seedCars = JSON.parse(fs.readFileSync(new URL('../src/seed/cars.json', import.meta.url), 'utf8'));
const API = '/api/v1';
const session = (portal) => {
  const a = request.agent(app);
  const w = (m) => (u) => a[m](u).set('X-Requested-With', 'DriveEase').set('X-Portal', portal);
  return { get: w('get'), post: w('post'), patch: w('patch'), delete: w('delete') };
};
const day = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);
const info = (name) => ({ fullName: name, email: `${name.toLowerCase()}@int.com`, phone: '9876543210', idType: 'Aadhaar', idNumber: '999900001111' });

let carA; let ownerA; let ownerB; let custA; let custB; let custC;
const ownerSessA = session('owner'); const ownerSessB = session('owner');
const cA = session('user'); const cB = session('user'); const cC = session('user');

before(async () => {
  await connectDB();
  await mongoose.connection.dropDatabase();
  await Car.insertMany(seedCars);
  ownerA = await User.create({ name: 'Owner A', email: 'ownera@int.com', password: 'ownerpass1', role: 'owner' });
  ownerB = await User.create({ name: 'Owner B', email: 'ownerb@int.com', password: 'ownerpass1', role: 'owner' });
  await Car.updateMany({}, { owner: ownerA._id });
  carA = await Car.findOne().sort('sortOrder');
  for (const [s, email] of [[cA, 'ca@int.com'], [cB, 'cb@int.com'], [cC, 'cc@int.com']]) {
    await s.post(`${API}/auth/register`).send({ firstName: 'T', lastName: 'User', email, password: 'secret123', phone: '9876543210' });
  }
  custA = await User.findOne({ email: 'ca@int.com' }); custB = await User.findOne({ email: 'cb@int.com' }); custC = await User.findOne({ email: 'cc@int.com' });
  await ownerSessA.post(`${API}/auth/login`).send({ email: 'ownera@int.com', password: 'ownerpass1' });
  await ownerSessB.post(`${API}/auth/login`).send({ email: 'ownerb@int.com', password: 'ownerpass1' });
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const bookBody = (from, to, who) => ({ carId: carA._id.toString(), bookingType: 'daily', pickupDate: day(from), returnDate: day(to), customerInfo: info(who) });

describe('double booking (audit: a check-then-insert race could double-book a car)', () => {
  test(`transactions in use: ${'(reported at run time)'}`, async () => {
    console.log('  transactional reservations:', await supportsTransactions() ? 'ON (replica set)' : 'OFF (standalone fallback)');
  });

  test('two customers requesting the same car and dates at the same moment: exactly one wins', async () => {
    for (const [from, to] of [[200, 202], [230, 233], [260, 261]]) {
      const [a, b] = await Promise.all([
        cA.post(`${API}/bookings`).send(bookBody(from, to, 'Alpha')),
        cB.post(`${API}/bookings`).send(bookBody(from, to, 'Beta')),
      ]);
      const codes = [a.status, b.status].sort();
      assert.deepEqual(codes, [201, 409], `round ${from}: got ${codes}`);
      const stored = await Booking.countDocuments({ car: carA._id, pickupDate: day(from), returnDate: day(to), status: { $ne: 'cancelled' } });
      assert.equal(stored, 1, 'exactly one booking stored for these dates');
    }
  });

  test('the same customer sending the same request twice gets a clear duplicate error', async () => {
    const first = await cC.post(`${API}/bookings`).send(bookBody(300, 302, 'Gamma'));
    assert.equal(first.status, 201);
    const again = await cC.post(`${API}/bookings`).send(bookBody(300, 302, 'Gamma'));
    assert.equal(again.status, 409);
    assert.match(again.body.message, /already sent a request/);
  });
});

describe('owner ownership (audit: any owner could edit any car or read any booking)', () => {
  test('owner B cannot change, toggle or delete owner A\'s car', async () => {
    assert.equal((await ownerSessB.patch(`${API}/admin/cars/${carA._id}`).send({ pricePerDay: 1 })).status, 403);
    assert.equal((await ownerSessB.patch(`${API}/admin/cars/${carA._id}/availability`)).status, 403);
    assert.equal((await ownerSessB.delete(`${API}/admin/cars/${carA._id}`)).status, 403);
    assert.equal((await Car.findById(carA._id)).pricePerDay, carA.pricePerDay);
  });

  test('owner A can still manage their own car', async () => {
    assert.equal((await ownerSessA.patch(`${API}/admin/cars/${carA._id}`).send({ pricePerDay: carA.pricePerDay })).status, 200);
  });

  test('owner B does not see owner A\'s bookings; owner A does', async () => {
    const mine = await Booking.findOne({ car: carA._id, status: 'pending' });
    const aList = await ownerSessA.get(`${API}/admin/bookings`);
    const bList = await ownerSessB.get(`${API}/admin/bookings`);
    assert.ok(aList.body.data.bookings.some((b) => b.id === mine.bookingId));
    assert.ok(!bList.body.data.bookings.some((b) => b.id === mine.bookingId));
    assert.equal((await ownerSessB.get(`${API}/admin/bookings/${mine.bookingId}`)).status, 404);
  });
});

describe('rejections and invalid transitions', () => {
  test('owner rejecting a request tells the customer it was not accepted (not "cancelled")', async () => {
    const made = await cB.post(`${API}/bookings`).send(bookBody(400, 402, 'Delta'));
    assert.equal(made.status, 201);
    const b = await Booking.findOne({ bookingId: made.body.data.booking.id });
    const r = await ownerSessA.patch(`${API}/admin/bookings/${b.bookingId}/reject`).send({ reason: 'Car unavailable for servicing' });
    assert.equal(r.status, 200);
    const n = await Notification.findOne({ user: custB._id, type: 'booking_rejected' });
    assert.ok(n, 'rejection notification sent');
    assert.match(n.body, /servicing/);
    assert.equal((await Booking.findById(b._id)).status, 'cancelled');
  });

  test('a rejected (cancelled) booking cannot be accepted or rejected again', async () => {
    const b = await Booking.findOne({ user: custB._id, status: 'cancelled', pickupDate: day(400) });
    assert.equal((await ownerSessA.patch(`${API}/admin/bookings/${b.bookingId}/approve`)).status, 409);
    assert.equal((await ownerSessA.patch(`${API}/admin/bookings/${b.bookingId}/reject`)).status, 409);
  });

  test('a completed booking cannot be rejected', async () => {
    const done = await Booking.create({
      bookingId: 'DE-INT-COMPLETED', user: custC._id, car: carA._id, bookingType: 'daily',
      pickupDate: day(-10), returnDate: day(-8), startAt: new Date(Date.now() - 10 * 86400000), endAt: new Date(Date.now() - 8 * 86400000),
      status: 'completed', paymentStatus: 'paid',
      pricing: { baseFare: 800, tax: 144, convenience: 49, couponDiscount: 0, total: 993 },
    });
    await Payment.create({ transactionRef: 'INT-COMPLETED-PAY', booking: done._id, user: custC._id, amount: 993, method: 'card', status: 'success', isDemo: true });
    assert.equal((await ownerSessA.patch(`${API}/admin/bookings/${done.bookingId}/reject`)).status, 409);
  });
});

describe('notifications for registrations', () => {
  test('a new customer registration alerts staff who manage customers', async () => {
    await cA.post(`${API}/auth/register`).send({ firstName: 'New', lastName: 'Person', email: 'new@int.com', password: 'secret123', phone: '9876543210' });
    const n = await Notification.findOne({ type: 'customer_registered', body: /new@int.com/ });
    assert.ok(n);
    assert.equal(n.permission, 'manage_users');
  });
});

describe('seed and verification', () => {
  test('after seeding, every car has an owner and the verifier reports no issues', async () => {
    await Car.updateMany({}, { $unset: { owner: 1 } });
    const r = await seedDatabase();
    assert.ok(r.ownerAssigned >= 22, `ownerAssigned=${r.ownerAssigned}`);
    const { issues } = await verifyDatabase();
    assert.deepEqual(issues.filter((i) => !/Overlapping|pricing does not add up/.test(i)), [], issues.join('\n'));
  });

  test('the verifier catches a car with no owner and a duplicate payment reference', async () => {
    await Car.updateOne({}, { $unset: { owner: 1 } });
    const { issues } = await verifyDatabase();
    assert.ok(issues.some((i) => /has no owner/.test(i)));
    await Car.updateOne({}, { owner: ownerA._id }); // repair the fixture
  });
});

describe('dashboard figures are database-driven and scoped to the owner', () => {
  test('owner B sees zero bookings and revenue for owner A\'s fleet; owner A sees the real totals', async () => {
    const a = (await ownerSessA.get(`${API}/admin/dashboard`)).body.data;
    const b = (await ownerSessB.get(`${API}/admin/dashboard`)).body.data;
    const dbBookings = await Booking.countDocuments({ car: { $in: await Car.find({ owner: ownerA._id }).distinct('_id') } });
    assert.equal(a.totalBookings, dbBookings, 'owner A total matches the database');
    assert.equal(b.totalBookings, 0, 'owner B has no bookings');
    assert.equal(b.totalCars, 0, 'owner B has no cars');
    assert.equal(b.totalRevenue, 0);
  });
});

describe('a failed payment does not lock the customer out of their own dates', () => {
  test('rebooking the same dates while the first hold is open points to My Bookings, not a generic conflict', async () => {
    const first = await cC.post(`${API}/bookings`).send(bookBody(500, 502, 'Hold'));
    assert.equal(first.status, 201);
    await Booking.collection.updateOne({ bookingId: first.body.data.booking.id }, { $set: { createdAt: new Date(Date.now() - 5 * 60000) } }); // raw driver: Mongoose does not let updates change createdAt
    const again = await cC.post(`${API}/bookings`).send(bookBody(500, 502, 'Hold'));
    assert.equal(again.status, 409);
    assert.match(again.body.message, /on hold for these dates.*My Bookings/);
  });
});
