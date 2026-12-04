/* End-to-end: the 16 real application flows from the brief, run in order against the real API. */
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
const { expireUnpaidHolds } = await import('../src/services/booking.service.js');

const app = createApp();
const cars = JSON.parse(fs.readFileSync(new URL('../src/seed/cars.json', import.meta.url), 'utf8'));
const API = '/api/v1';
const session = (portal) => {
  const a = request.agent(app);
  const w = (m) => (u) => a[m](u).set('X-Requested-With', 'DriveEase').set('X-Portal', portal);
  return { get: w('get'), post: w('post'), patch: w('patch'), delete: w('delete') };
};
const ist = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);

const ownerS = session('owner');
const custS = session('user');
const bookerS = session('owner');
let car; let bookingId; let contactId; let bookingCountBefore;

before(async () => {
  await connectDB();
  await mongoose.connection.dropDatabase();
  await Car.insertMany(cars);
  const fixtureOwner = await User.create({ name: 'Owner', email: 'owner@wf.com', password: 'ownerpass1', role: 'owner' });
  await Car.updateMany({}, { owner: fixtureOwner._id });
  car = await Car.findOne({ category: 'SUV' }) || await Car.findOne();
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

describe('the 16 workflows, in order', () => {
  test('1. customer registers and logs in', async () => {
    const r = await custS.post(`${API}/auth/register`).send({ firstName: 'Flow', lastName: 'Customer', email: 'flow@wf.com', password: 'secret123', phone: '9876543210' });
    assert.equal(r.status, 201);
    assert.equal((await custS.post(`${API}/auth/logout`)).status, 200);
    assert.equal((await custS.post(`${API}/auth/login`).send({ email: 'flow@wf.com', password: 'secret123' })).status, 200);
  });

  test('2–3. customer browses, searches and filters cars', async () => {
    const all = await custS.get(`${API}/cars`);
    assert.equal(all.status, 200);
    assert.equal(all.body.data.cars.length, 22);
    const searched = await custS.get(`${API}/cars?search=${encodeURIComponent(car.brand)}`);
    assert.ok(searched.body.data.cars.every((c) => `${c.brand} ${c.model}`.toLowerCase().includes(car.brand.toLowerCase()) || c.brand === car.brand));
    const cheap = await custS.get(`${API}/cars?maxPrice=3000&sortBy=price-asc`);
    assert.ok(cheap.body.data.cars.every((c) => c.pricePerDay <= 3000));
  });

  test('4. customer selects a car', async () => {
    const r = await custS.get(`${API}/cars/${car._id}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.data.car.id, car._id.toString());
  });

  test('5. customer creates a booking (server prices it)', async () => {
    bookingCountBefore = await Booking.countDocuments();
    const r = await custS.post(`${API}/bookings`).send({
      carId: car._id.toString(), bookingType: 'daily', pickupDate: ist(60), returnDate: ist(62),
      customerInfo: { fullName: 'Flow Customer', email: 'flow@wf.com', phone: '9876543210', idType: 'Aadhaar', idNumber: '111122223333' },
      pricePerDayFromClient: 1, total: 1,
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.data.booking.totalPrice, car.pricePerDay * 2 + Math.round(car.pricePerDay * 2 * 0.18) + 49);
    bookingId = r.body.data.booking.id;
  });

  test('6. customer completes demo payment', async () => {
    const r = await custS.post(`${API}/payments`).send({ bookingId, method: 'upi', upiId: 'flow@okaxis' });
    assert.equal(r.status, 201);
    assert.equal(r.body.data.booking.paymentStatus, 'paid');
    assert.equal(r.body.data.payment.isDemo, true);
  });

  test('7. owner receives the booking', async () => {
    await ownerS.post(`${API}/auth/login`).send({ email: 'owner@wf.com', password: 'ownerpass1' });
    const list = await ownerS.get(`${API}/admin/bookings`);
    assert.ok(list.body.data.bookings.some((b) => b.id === bookingId && b.status === 'pending' && b.paymentStatus === 'paid'));
  });

  test('8. owner confirms the booking', async () => {
    const r = await ownerS.patch(`${API}/admin/bookings/${bookingId}/approve`);
    assert.equal(r.body.data.booking.status, 'confirmed');
  });

  test('9. booking progresses through pickup and return', async () => {
    assert.equal((await custS.patch(`${API}/bookings/me/${bookingId}/pickup`)).body.data.booking.status, 'active');
    assert.equal((await custS.patch(`${API}/bookings/me/${bookingId}/return-request`).send({ condition: 'good', notes: '' })).status, 200);
    assert.equal((await ownerS.patch(`${API}/admin/bookings/${bookingId}/complete`).send({ notes: 'fine' })).body.data.booking.status, 'completed');
  });

  test('10. customer views booking history and payment history', async () => {
    const mine = await custS.get(`${API}/bookings/me`);
    assert.ok(mine.body.data.bookings.some((b) => b.id === bookingId && b.status === 'completed'));
    const pays = await custS.get(`${API}/payments/me`);
    assert.ok(pays.body.data.payments.some((p) => p.status === 'success'));
  });

  test('11. owner manages cars (update, availability)', async () => {
    const r = await ownerS.patch(`${API}/admin/cars/${car._id}`).send({ pricePerDay: car.pricePerDay });
    assert.equal(r.status, 200);
    assert.equal((await ownerS.patch(`${API}/admin/cars/${car._id}/availability`)).body.data.car.availability, false);
    assert.equal((await ownerS.patch(`${API}/admin/cars/${car._id}/availability`)).body.data.car.availability, true);
  });

  test('12. owner manages admin permissions', async () => {
    const mk = await ownerS.post(`${API}/admin/staff`).send({ name: 'Flow Admin', email: 'fadmin@wf.com', password: 'adminpass1', permissions: ['view_reports'] });
    assert.equal(mk.status, 201);
    const id = mk.body.data.admin.id;
    const up = await ownerS.patch(`${API}/admin/staff/${id}`).send({ permissions: ['view_reports', 'manage_bookings'] });
    assert.deepEqual(up.body.data.admin.permissions.sort(), ['manage_bookings', 'view_reports']);
  });

  test('13. admin performs only permitted actions', async () => {
    const adm = session('owner');
    await adm.post(`${API}/auth/login`).send({ email: 'fadmin@wf.com', password: 'adminpass1' });
    assert.equal((await adm.get(`${API}/admin/bookings`)).status, 200);
    assert.equal((await adm.get(`${API}/admin/dashboard`)).status, 200);
    assert.equal((await adm.get(`${API}/admin/contacts`)).status, 403);
    assert.equal((await adm.delete(`${API}/admin/cars/${car._id}`)).status, 403);
    assert.equal((await adm.get(`${API}/admin/staff`)).status, 403);
  });

  test('14. customer submits a contact message', async () => {
    const r = await session('user').post(`${API}/contacts`).send({ name: 'Flow Customer', email: 'flow@wf.com', subject: 'Question', message: 'Is airport pickup available?' });
    assert.equal(r.status, 201);
  });

  test('15. authorised staff manage the message', async () => {
    const adm = session('owner');
    await adm.post(`${API}/auth/login`).send({ email: 'fadmin@wf.com', password: 'adminpass1' });
    const denied = await adm.patch(`${API}/admin/contacts/000000000000000000000000`).send({ status: 'read' });
    assert.equal(denied.status, 403, 'admin without manage_contacts is refused');
    const owner = ownerS;
    const list = await owner.get(`${API}/admin/contacts`);
    contactId = list.body.data.messages.find((m) => m.subject === 'Question').id;
    assert.equal((await owner.patch(`${API}/admin/contacts/${contactId}`).send({ status: 'replied' })).body.data.message.status, 'replied');
    assert.equal((await owner.delete(`${API}/admin/contacts/${contactId}`)).status, 200);
  });

  test('16. dashboard statistics come from database records', async () => {
    const d = (await ownerS.get(`${API}/admin/dashboard`)).body.data;
    const revenue = (await Payment.aggregate([{ $match: { status: 'success' } }, { $group: { _id: null, t: { $sum: '$amount' } } }]))[0].t;
    assert.equal(d.totalRevenue, revenue);
    assert.equal(d.totalBookings, await Booking.countDocuments());
    assert.equal(d.completedBookings, await Booking.countDocuments({ status: 'completed' }));
    assert.ok(d.totalBookings > bookingCountBefore);
  });

  test('the background sweep leaves paid bookings alone', async () => {
    await expireUnpaidHolds();
    assert.equal((await Booking.findOne({ bookingId: bookingId })).status, 'completed');
  });
});
