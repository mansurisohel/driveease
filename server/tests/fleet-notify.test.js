/* Car photos (upload → stored → shown to customers) and notifications (who sees what). */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27018/driveease_test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1234';
process.env.DEMO_PAYMENT_FAILURE_RATE = '0';
process.env.OWNER_REGISTRATION_CODE = 'invite-123';
process.env.CLIENT_URL = 'http://localhost:5173';

import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';

const { createApp } = await import('../src/app.js');
const { connectDB } = await import('../src/config/db.js');
const { User } = await import('../src/models/User.js');
const { Car } = await import('../src/models/Car.js');
const { Booking } = await import('../src/models/Booking.js');
const { UPLOAD_DIR } = await import('../src/services/image.service.js');

const app = createApp();
const seedCars = JSON.parse(fs.readFileSync(new URL('../src/seed/cars.json', import.meta.url), 'utf8'));
const API = '/api/v1';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
const ist = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);
const session = (portal) => {
  const a = request.agent(app);
  const w = (m) => (u) => a[m](u).set('X-Requested-With', 'DriveEase').set('X-Portal', portal);
  return { get: w('get'), post: w('post'), patch: w('patch'), delete: w('delete') };
};
const fileOn = (url) => path.join(UPLOAD_DIR, url.split('/uploads/')[1]);

const owner = session('owner');
const bkAdmin = session('owner');   // admin: manage_bookings
const msgAdmin = session('owner');  // admin: manage_contacts only
const cust = session('user');
const cust2 = session('user');
let carId; let carPhotoUrl; let bookingId;

before(async () => {
  await connectDB();
  await mongoose.connection.dropDatabase();
  await Car.insertMany(seedCars);
  const fixtureOwner = await User.create({ name: 'Owner', email: 'owner@fn.com', password: 'ownerpass1', role: 'owner' });
  await Car.updateMany({}, { owner: fixtureOwner._id });
  await User.create({ name: 'Booking Admin', email: 'bk@fn.com', password: 'adminpass1', role: 'admin', permissions: ['manage_bookings'] });
  await User.create({ name: 'Message Admin', email: 'msg@fn.com', password: 'adminpass1', role: 'admin', permissions: ['manage_contacts'] });
  await cust.post(`${API}/auth/register`).send({ firstName: 'A', lastName: 'Rider', email: 'a@fn.com', password: 'secret123', phone: '9876543210' });
  await cust2.post(`${API}/auth/register`).send({ firstName: 'B', lastName: 'Rider', email: 'b@fn.com', password: 'secret123', phone: '9876543211' });
  await owner.post(`${API}/auth/login`).send({ email: 'owner@fn.com', password: 'ownerpass1' });
  await bkAdmin.post(`${API}/auth/login`).send({ email: 'bk@fn.com', password: 'adminpass1' });
  await msgAdmin.post(`${API}/auth/login`).send({ email: 'msg@fn.com', password: 'adminpass1' });
});
after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

describe('car photos', () => {
  test('owner adds a car with a real JPEG: stored, file on disk, served, and listed for customers', async () => {
    const r = await owner.post(`${API}/admin/cars`)
      .field({ brand: 'Tata', model: 'Nexon Test', year: 2025, category: 'SUV', seatingCapacity: 5, fuelType: 'Petrol', transmission: 'Manual', pricePerDay: 3200, location: 'Surat', description: 'Test car', features: '["ABS + EBD"]' })
      .attach('image', JPEG, { filename: 'car.jpg', contentType: 'image/jpeg' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    carId = r.body.data.car.id;
    carPhotoUrl = r.body.data.car.image;
    assert.match(carPhotoUrl, /\/uploads\/cars\/.+\.jpg$/);
    assert.ok(fs.existsSync(fileOn(carPhotoUrl)), 'file written to disk');
    const stored = await Car.findById(carId);
    assert.equal(stored.owner.toString(), (await User.findOne({ email: 'owner@fn.com' }))._id.toString());
    assert.ok(stored.image.publicId.startsWith('local:'));

    const img = await request(app).get(new URL(carPhotoUrl).pathname);
    assert.equal(img.status, 200);
    assert.equal(img.headers['cross-origin-resource-policy'], 'cross-origin');

    const listed = await cust.get(`${API}/cars?search=Nexon Test`);
    assert.ok(listed.body.data.cars.some((c) => c.id === carId && c.image === carPhotoUrl), 'customer listing shows the new car and photo');
    assert.equal((await cust.get(`${API}/cars/${carId}`)).body.data.car.image, carPhotoUrl);
  });

  test('a text file renamed to .jpg is rejected by content check', async () => {
    const r = await owner.post(`${API}/admin/cars`)
      .field({ brand: 'Fake', model: 'Photo', year: 2025, category: 'SUV', seatingCapacity: 5, fuelType: 'Petrol', transmission: 'Manual', pricePerDay: 1000, location: 'Surat' })
      .attach('image', Buffer.from('<script>alert(1)</script>'.padEnd(64, ' ')), { filename: 'x.jpg', contentType: 'image/jpeg' });
    assert.equal(r.status, 400);
    assert.match(r.body.message, /not a valid/);
  });

  test('replacing the photo removes the old file and keeps the car record', async () => {
    const old = fileOn(carPhotoUrl);
    const r = await owner.patch(`${API}/admin/cars/${carId}`).attach('image', PNG, { filename: 'new.png', contentType: 'image/png' });
    assert.equal(r.status, 200);
    const newUrl = r.body.data.car.image;
    assert.match(newUrl, /\.png$/);
    assert.ok(!fs.existsSync(old), 'old file removed');
    assert.ok(fs.existsSync(fileOn(newUrl)), 'new file present');
  });

  test('deleting the car removes its photo', async () => {
    const f = fileOn((await Car.findById(carId)).image.url);
    assert.equal((await owner.delete(`${API}/admin/cars/${carId}`)).status, 200);
    assert.ok(!fs.existsSync(f));
  });

  test('a path traversal in a stored publicId cannot delete files outside the uploads folder', async () => {
    const { deleteImage } = await import('../src/services/image.service.js');
    const sentinel = path.join(UPLOAD_DIR, '..', 'sentinel-do-not-delete.txt');
    fs.writeFileSync(sentinel, 'keep');
    await deleteImage('local:../sentinel-do-not-delete.txt');
    assert.ok(fs.existsSync(sentinel));
    fs.unlinkSync(sentinel);
  });
});

describe('notifications', () => {
  const listOf = async (sess) => (await sess.get(`${API}/notifications`)).body.data;

  test('a customer booking notifies booking staff, not contacts-only admins', async () => {
    const car = await Car.findOne({ legacyId: '1' });
    const r = await cust.post(`${API}/bookings`).send({
      carId: car._id.toString(), bookingType: 'daily', pickupDate: ist(90), returnDate: ist(91),
      customerInfo: { fullName: 'A Rider', email: 'a@fn.com', phone: '9876543210', idType: 'Aadhaar', idNumber: '555566667777' },
    });
    assert.equal(r.status, 201);
    bookingId = r.body.data.booking.id;

    const staff = await listOf(bkAdmin);
    assert.ok(staff.notifications.some((n) => n.type === 'booking_requested' && n.link === `/owner/manage-bookings?booking=${bookingId}`));
    assert.ok(staff.unreadCount >= 1);
    const msgs = await listOf(msgAdmin);
    assert.ok(!msgs.notifications.some((n) => n.type === 'booking_requested'), 'contacts-only admin must not see booking alerts');
    const ownerView = await listOf(owner);
    assert.ok(ownerView.notifications.some((n) => n.type === 'booking_requested'), 'owner sees every staff alert');
  });

  test('a customer sees only their own notifications', async () => {
    const mine = await listOf(cust);
    assert.ok(mine.notifications.every((n) => n.link.startsWith('/my-bookings')));
    assert.ok(!mine.notifications.some((n) => n.link.startsWith('/owner')), 'customer never sees staff links');
    const other = await listOf(cust2);
    assert.equal(other.notifications.length, 0);
  });

  test('payment notifies the customer and booking staff with the right links', async () => {
    assert.equal((await cust.post(`${API}/payments`).send({ bookingId, method: 'upi', upiId: 'a@okaxis' })).status, 201);
    const c = await listOf(cust);
    assert.ok(c.notifications.some((n) => n.type === 'payment_success' && n.link === `/my-bookings?booking=${bookingId}`));
    const s = await listOf(bkAdmin);
    assert.ok(s.notifications.some((n) => n.type === 'payment_received' && n.link === `/owner/manage-bookings?booking=${bookingId}`));
  });

  test('marking read is per person: one admin reading does not mark it read for another', async () => {
    const before = await listOf(bkAdmin);
    const target = before.notifications.find((n) => n.type === 'payment_received');
    assert.equal(target.read, false);
    await bkAdmin.post(`${API}/notifications/read`).send({ ids: [target.id] });
    const after = await listOf(bkAdmin);
    assert.equal(after.notifications.find((n) => n.id === target.id).read, true);
    assert.equal(after.unreadCount, before.unreadCount - 1);
    const ownerView = await listOf(owner);
    assert.equal(ownerView.notifications.find((n) => n.id === target.id).read, false, 'owner still sees it unread');
  });

  test('mark all read clears the count for the person who asked', async () => {
    await bkAdmin.post(`${API}/notifications/read`).send({});
    assert.equal((await listOf(bkAdmin)).unreadCount, 0);
  });

  test('a customer cannot mark someone else\'s notifications read', async () => {
    const theirs = (await listOf(cust)).notifications[0];
    await cust2.post(`${API}/notifications/read`).send({ ids: [theirs.id] });
    assert.equal((await listOf(cust)).notifications.find((n) => n.id === theirs.id).read, false);
  });

  test('cancelling a paid booking by the owner tells the customer it was refunded', async () => {
    await owner.patch(`${API}/admin/bookings/${bookingId}/cancel`).send({ reason: 'Car needs repair' });
    const c = await listOf(cust);
    const n = c.notifications.find((x) => x.type === 'booking_cancelled');
    assert.ok(n);
    assert.match(n.body, /refunded/);
    assert.equal((await Booking.findOne({ bookingId })).paymentStatus, 'refunded');
  });

  test('notifications are unauthenticated-safe', async () => {
    assert.equal((await request(app).get(`${API}/notifications`).set('X-Requested-With', 'DriveEase')).status, 401);
  });
});
