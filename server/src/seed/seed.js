/**
 * DriveEase seed system.
 *
 *   npm run seed          Safe and idempotent. Creates only what is missing. Never deletes anything.
 *   npm run seed:reset    DESTRUCTIVE. Development databases only (see guards below).
 *   npm run seed:verify   Read-only check of the demo data and its relationships.
 *
 * Idempotency: every record has a stable key (email, car legacyId, bookingId, transactionRef, seedKey).
 * Existing records are skipped, never overwritten, so re-running never creates duplicates
 * and never changes a booking or user that someone has already edited.
 */
import dns from 'node:dns';

// Configure DNS servers for MongoDB SRV resolution
dns.setServers(['8.8.8.8', '8.8.4.4']);

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { assertEnv, env } from '../config/env.js';
import { connectDB } from '../config/db.js';
import { Car } from '../models/Car.js';
import { User } from '../models/User.js';
import { Booking } from '../models/Booking.js';
import { Payment } from '../models/Payment.js';
import { ContactMessage } from '../models/ContactMessage.js';
import { computeBaseFare, computeTotals, computeWindow } from '../utils/pricing.js';

const CARS = JSON.parse(fs.readFileSync(new URL('./cars.json', import.meta.url), 'utf8'));
const IST_MS = 5.5 * 3600000;
const DAY_MS = 86400000;

const todayIst = () => new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
const addDays = (dateStr, n) => new Date(Date.parse(`${dateStr}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const pad = (n, w = 2) => String(n).padStart(w, '0');

/* ───────────── guards ───────────── */

/** Destructive reset is allowed only on a non-production server, with an explicit opt-in, on a database whose name says it is for development. */
export function assertResetAllowed(dbName) {
  if (env.isProd) throw new Error('--reset is blocked: NODE_ENV is production.');
  if (process.env.SEED_ALLOW_RESET !== 'true') {
    throw new Error('--reset needs SEED_ALLOW_RESET=true in the environment. It is for development databases only.');
  }
  if (!/(dev|test|demo|local)/i.test(dbName || '')) {
    throw new Error(`--reset refused: database "${dbName}" does not look like a development database (name must contain dev, test, demo or local).`);
  }
}

/* ───────────── passwords ───────────── */

function pick(name, devFallback) {
  const v = process.env[name];
  if (v && !v.startsWith('change-me')) return v;
  if (env.isProd) throw new Error(`${name} must be set to seed in production.`);
  return devFallback; // development only
}

/* ───────────── demo dataset ───────────── */

const CUSTOMERS = [
  ['Rohan Mehta', '9820011001'], ['Priya Iyer', '9820011002'], ['Arjun Desai', '9820011003'],
  ['Sneha Patel', '9820011004'], ['Karan Singh', '9820011005'], ['Ananya Rao', '9820011006'],
  ['Vikram Shah', '9820011007'], ['Neha Gupta', '9820011008'], ['Rahul Joshi', '9820011009'],
  ['Kavya Nair', '9820011010'],
];

/**
 * 20 bookings covering every status. `start`/`len` are days from today (IST).
 *   pay:      'paid' | 'refunded' | 'unpaid'
 *   hold:     'active' (unpaid, hold still running) | 'expired' (unpaid, hold passed)
 *   failed:   one failed demo payment before the successful one
 */
const BOOKING_PLAN = [
  { status: 'completed', pay: 'paid', start: -20, len: 3, cust: 0 },
  { status: 'completed', pay: 'paid', start: -15, len: 2, cust: 1, coupon: 'SAVE5' },
  { status: 'completed', pay: 'paid', start: -10, len: 4, cust: 2 },
  { status: 'completed', pay: 'paid', start: -6, len: 2, cust: 3 },
  { status: 'completed', pay: 'paid', start: -30, len: 5, cust: 4 },
  { status: 'cancelled', pay: 'refunded', start: -9, len: 2, cust: 5, cancelledBy: 'user', reason: 'Plans changed' },
  { status: 'cancelled', pay: 'unpaid', start: -3, len: 1, cust: 6, cancelledBy: 'user', reason: 'Found another car' },
  { status: 'active', pay: 'paid', start: -1, len: 3, cust: 7 },
  { status: 'active', pay: 'paid', start: 0, len: 2, cust: 8 },
  { status: 'confirmed', pay: 'paid', start: 2, len: 2, cust: 9 },
  { status: 'confirmed', pay: 'paid', start: 5, len: 3, cust: 0, coupon: 'SAVE5' },
  { status: 'confirmed', pay: 'paid', start: 8, len: 2, cust: 1 },
  { status: 'confirmed', pay: 'paid', start: 10, len: 4, cust: 2 },
  { status: 'pending', pay: 'paid', start: 3, len: 2, cust: 3, failed: true },
  { status: 'pending', pay: 'paid', start: 15, len: 2, cust: 4 },
  { status: 'pending', pay: 'unpaid', hold: 'active', start: 6, len: 2, cust: 5 },
  { status: 'pending', pay: 'unpaid', hold: 'expired', start: 12, len: 2, cust: 6 },
  { status: 'cancelled', pay: 'unpaid', start: 20, len: 2, cust: 7, cancelledBy: 'user', reason: 'Trip postponed' },
  { status: 'pending', pay: 'paid', start: 25, len: 2, cust: 8 },
  { status: 'confirmed', pay: 'paid', start: 30, len: 3, cust: 9 },
];

const METHODS = [
  { method: 'card', hint: 'VISA ••••4242' },
  { method: 'upi', hint: 'GPay (demo)' },
  { method: 'netbank', hint: 'HDFC Bank (demo)' },
  { method: 'wallet', hint: 'Paytm Wallet (demo)' },
];

const CONTACTS = [
  ['Meera Kulkarni', 'meera.k@example.com', 'Airport pickup', 'Do you offer airport pickup at Mumbai T2?', 'unread'],
  ['Imran Shaikh', 'imran.s@example.com', 'Long-term rental', 'Can I rent a car for three months at a monthly rate?', 'unread'],
  ['Tanvi Joshi', 'tanvi.j@example.com', 'Refund timing', 'How many days does a refund take to reach my account?', 'unread'],
  ['Dev Malhotra', 'dev.m@example.com', 'Child seat', 'Are child seats available in the SUV category?', 'read'],
  ['Ritu Agarwal', 'ritu.a@example.com', 'Invoice request', 'I need a GST invoice for my last booking. Who should I contact?', 'read'],
  ['Sameer Khan', 'sameer.k@example.com', 'Damage report', 'I noticed a scratch on the car at pickup. How do I report it?', 'read'],
  ['Pooja Verma', 'pooja.v@example.com', 'Hourly rental', 'What is the minimum duration for an hourly booking?', 'replied'],
  ['Ankit Bansal', 'ankit.b@example.com', 'Fuel policy', 'Is the car handed over with a full tank?', 'replied'],
];

/* ───────────── seeding ───────────── */

async function counts() {
  const [users, cars, bookings, payments, contacts] = await Promise.all([
    User.countDocuments(), Car.countDocuments(), Booking.countDocuments(), Payment.countDocuments(), ContactMessage.countDocuments(),
  ]);
  return { users, cars, bookings, payments, contacts };
}

/**
 * Seeds the database. Returns a report. Never deletes unless reset is true (guarded).
 * Assumes a connection is already open.
 */
export async function seedDatabase({ reset = false, log = () => {} } = {}) {
  const dbName = mongoose.connection.name;
  const wantDemo = process.env.SEED_DEMO_DATA ? process.env.SEED_DEMO_DATA === 'true' : !env.isProd;
  const report = { database: dbName, before: await counts(), created: {}, skipped: {}, demoData: wantDemo };

  if (reset) {
    assertResetAllowed(dbName);
    await Promise.all([Car.deleteMany({}), Booking.deleteMany({}), Payment.deleteMany({}), ContactMessage.deleteMany({}), User.deleteMany({})]);
    log('• Development reset: all collections cleared.');
  }

  const tally = (group, created) => {
    report.created[group] = (report.created[group] || 0) + (created ? 1 : 0);
    report.skipped[group] = (report.skipped[group] || 0) + (created ? 0 : 1);
  };

  // Staff accounts (owner and two admins with different permissions)
  const ownerEmail = (process.env.SEED_OWNER_EMAIL || 'owner@driveease.com').toLowerCase();
  const staff = [
    { name: 'Sohel Mansuri', email: ownerEmail, role: 'owner', phone: '+91 99887 65432', businessName: 'DriveEase', pw: () => pick('SEED_OWNER_PASSWORD', 'password123') },
    { name: 'Aarav Patel', email: 'aarav@driveease.com', role: 'admin', permissions: ['manage_bookings', 'manage_cars'], pw: () => pick('SEED_ADMIN_PASSWORD', 'admin123') },
    { name: 'Meera Sharma', email: 'meera@driveease.com', role: 'admin', permissions: ['view_reports', 'manage_users', 'manage_contacts'], pw: () => pick('SEED_ADMIN_PASSWORD', 'admin123') },
  ];
  for (const { pw, ...s } of staff) {
    const exists = await User.exists({ email: s.email });
    if (!exists) await User.create({ ...s, password: pw() });
    tally('staff', !exists);
  }

  // Every car belongs to an owner account. Cars created before ownership existed get the owner account; existing owners are never changed.
  const fleetOwner = await User.findOne({ role: 'owner' }).sort('createdAt');
  if (fleetOwner) {
    const res = await Car.updateMany({ owner: { $exists: false } }, { $set: { owner: fleetOwner._id } });
    report.ownerAssigned = res.modifiedCount;
  }

  // Cars: keyed by legacyId. Existing cars (and any admin edits to them) are left alone.
  for (const c of CARS) {
    const exists = await Car.exists({ legacyId: c.legacyId });
    if (!exists) await Car.create({ ...c, owner: (await User.findOne({ role: 'owner' }).sort('createdAt'))?._id });
    tally('cars', !exists);
  }

  if (!wantDemo) {
    log('• Demo customers, bookings, payments and messages skipped (production or SEED_DEMO_DATA=false).');
    report.after = await counts();
    return report;
  }

  // Demo customers
  const customerPw = pick('SEED_CUSTOMER_PASSWORD', 'customer123');
  const customers = [];
  for (let i = 0; i < CUSTOMERS.length; i += 1) {
    const [name, phone] = CUSTOMERS[i];
    const email = `customer${pad(i + 1)}@driveease.test`; // .test TLD: never a real mailbox
    let u = await User.findOne({ email });
    const created = !u;
    if (!u) u = await User.create({ name, email, phone: `+91 ${phone}`, role: 'user', password: customerPw });
    tally('customers', created);
    customers.push(u);
  }

  // Demo bookings + their payments, with the same pricing rules the app uses
  const today = todayIst();
  const carDocs = await Car.find().sort('sortOrder legacyId');
  for (let i = 0; i < BOOKING_PLAN.length; i += 1) {
    const p = BOOKING_PLAN[i];
    const bookingId = `DE-DEMO-${pad(i + 1, 3)}`;
    if (await Booking.exists({ bookingId })) { tally('bookings', false); continue; }

    const car = carDocs[i % carDocs.length]; // one car per booking: no overlaps among demo bookings
    const user = customers[p.cust];
    const pickupDate = addDays(today, p.start);
    const returnDate = addDays(today, p.start + p.len);
    const win = computeWindow({ bookingType: 'daily', pickupDate, returnDate });
    const pricing = computeTotals(computeBaseFare(car, win, 'daily'), p.coupon || null);
    const paidOk = p.pay === 'paid' || p.pay === 'refunded';

    const doc = {
      bookingId, user: user._id, car: car._id,
      carSnapshot: { brand: car.brand, model: car.model, image: car.image?.url, pricePerDay: car.pricePerDay },
      bookingType: 'daily', pickupDate, returnDate, days: win.days, startAt: win.startAt, endAt: win.endAt,
      pickupLocation: car.location, dropoffLocation: car.location, pricing,
      status: p.status,
      paymentStatus: p.pay === 'refunded' ? 'refunded' : paidOk ? 'paid' : 'unpaid',
      customerInfo: {
        fullName: user.name, email: user.email, phone: user.phone, idType: 'Aadhaar',
        idNumber: `99990000${pad(i + 1, 4)}`, notes: '',
      },
    };
    if (p.hold === 'active') doc.holdExpiresAt = new Date(Date.now() + 10 * 60000);
    if (p.hold === 'expired') doc.holdExpiresAt = new Date(Date.now() - 60 * 60000);
    if (p.status === 'cancelled') {
      Object.assign(doc, { cancelledBy: p.cancelledBy, cancelReason: p.reason, cancelledAt: new Date() });
    }
    if (p.status === 'completed') doc.completedAt = new Date();
    if (['confirmed', 'active', 'completed'].includes(p.status)) doc.approvedAt = new Date();
    if (['active', 'completed'].includes(p.status)) doc.pickedUpAt = new Date();
    doc.statusHistory = [{ from: null, to: 'pending', by: 'user', at: new Date(), reason: 'Demo seed' }];

    const created = await Booking.create(doc);
    tally('bookings', true);

    const base = { user: user._id, booking: created._id, amount: pricing.total, currency: 'INR', isDemo: true };
    const m = METHODS[i % METHODS.length];
    if (p.failed) {
      await Payment.create({ ...base, transactionRef: `DEMO-SEED-${pad(i + 1, 3)}-F1`, method: m.method, methodHint: m.hint, status: 'failed', failureReason: 'Simulated payment failure (demo)' });
      tally('payments', true);
    }
    if (paidOk) {
      await Payment.create({
        ...base, transactionRef: `DEMO-SEED-${pad(i + 1, 3)}`, method: m.method, methodHint: m.hint,
        status: p.pay === 'refunded' ? 'refunded' : 'success',
        ...(p.pay === 'refunded' ? { refundedAt: new Date() } : {}),
      });
      tally('payments', true);
    }
  }

  // Demo contact messages
  for (let i = 0; i < CONTACTS.length; i += 1) {
    const [name, email, subject, message, status] = CONTACTS[i];
    const seedKey = `demo-contact-${pad(i + 1)}`;
    const exists = await ContactMessage.exists({ seedKey });
    if (!exists) await ContactMessage.create({ name, email, subject, message, status, seedKey });
    tally('contacts', !exists);
  }

  report.after = await counts();
  return report;
}

/* ───────────── CLI ───────────── */

async function main() {
  const reset = process.argv.includes('--reset');
  assertEnv();
  await connectDB();
  const log = (line) => console.log(line);
  try {
    const r = await seedDatabase({ reset, log });
    console.log(`• Connected database: ${r.database}`);
    console.log('• Counts before:', JSON.stringify(r.before));
    console.log('• Created:', JSON.stringify(r.created));
    console.log('• Skipped (already present):', JSON.stringify(r.skipped));
    console.log(`• Cars assigned to the owner account (were missing an owner): ${r.ownerAssigned ?? 0}`);
    console.log('• Counts after: ', JSON.stringify(r.after));
    console.log('✔ Seed complete');
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error('✖ Seed failed:', e.message); process.exit(1); });
}
