/**
 * Read-only check of the demo data and its relationships. Changes nothing.
 *   npm run seed:verify
 */
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import { assertEnv } from '../config/env.js';
import { connectDB } from '../config/db.js';
import { User } from '../models/User.js';
import { Car } from '../models/Car.js';
import { Booking } from '../models/Booking.js';
import { Payment } from '../models/Payment.js';
import { ContactMessage } from '../models/ContactMessage.js';

const ACTIVE_BLOCKING = ['confirmed', 'active'];

/** Returns { counts, issues }. issues is an empty array when the data is consistent. */
export async function verifyDatabase() {
  const issues = [];
  const [users, cars, bookings, payments, contacts] = await Promise.all([
    User.find().lean(), Car.find().lean(), Booking.find().lean(), Payment.find().lean(), ContactMessage.find().lean(),
  ]);
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const carIds = new Set(cars.map((c) => String(c._id)));
  const bookingById = new Map(bookings.map((b) => [String(b._id), b]));

  for (const b of bookings) {
    const u = userById.get(String(b.user));
    if (!u) issues.push(`Booking ${b.bookingId} references a missing user.`);
    else if (u.role !== 'user') issues.push(`Booking ${b.bookingId} belongs to a non-customer account.`);
    if (!carIds.has(String(b.car))) issues.push(`Booking ${b.bookingId} references a missing car.`);
    if (b.startAt >= b.endAt) issues.push(`Booking ${b.bookingId} has an end time before its start time.`);
    if (ACTIVE_BLOCKING.includes(b.status) && b.paymentStatus !== 'paid') issues.push(`Booking ${b.bookingId} is ${b.status} but not paid.`);
    if (b.status === 'cancelled' && b.paymentStatus === 'paid') issues.push(`Booking ${b.bookingId} is cancelled but still marked paid (should be refunded).`);
    if (b.status === 'completed' && b.paymentStatus === 'unpaid') issues.push(`Booking ${b.bookingId} is completed but unpaid.`);
    if (b.pricing && b.pricing.total !== b.pricing.baseFare + b.pricing.tax + b.pricing.convenience - (b.pricing.couponDiscount || 0)) {
      issues.push(`Booking ${b.bookingId} pricing does not add up.`);
    }
  }

  const byBooking = new Map();
  for (const p of payments) {
    const b = bookingById.get(String(p.booking));
    if (!b) { issues.push(`Payment ${p.transactionRef} references a missing booking.`); continue; }
    if (String(b.user) !== String(p.user)) issues.push(`Payment ${p.transactionRef} has a different customer than its booking.`);
    if (p.amount !== b.pricing?.total) issues.push(`Payment ${p.transactionRef} amount (${p.amount}) does not match booking total (${b.pricing?.total}).`);
    const list = byBooking.get(String(p.booking)) || [];
    list.push(p);
    byBooking.set(String(p.booking), list);
  }
  for (const b of bookings) {
    const list = byBooking.get(String(b._id)) || [];
    const success = list.filter((p) => p.status === 'success').length;
    const refunded = list.filter((p) => p.status === 'refunded').length;
    if (success + refunded > 1) issues.push(`Booking ${b.bookingId} has more than one successful payment.`);
    if (b.paymentStatus === 'paid' && success !== 1) issues.push(`Booking ${b.bookingId} is marked paid without exactly one successful payment.`);
    if (b.paymentStatus === 'refunded' && refunded !== 1) issues.push(`Booking ${b.bookingId} is marked refunded without a refunded payment.`);
    if (b.paymentStatus === 'unpaid' && (success || refunded)) issues.push(`Booking ${b.bookingId} is unpaid but has a successful payment.`);
  }

  // Car double-booking among bookings that hold a car
  const holding = bookings.filter((b) => ACTIVE_BLOCKING.includes(b.status) || (b.status === 'pending' && b.paymentStatus === 'paid'));
  for (let i = 0; i < holding.length; i += 1) {
    for (let j = i + 1; j < holding.length; j += 1) {
      const a = holding[i]; const c = holding[j];
      if (String(a.car) === String(c.car) && a.startAt < c.endAt && c.startAt < a.endAt) {
        issues.push(`Overlapping bookings on the same car: ${a.bookingId} and ${c.bookingId}.`);
      }
    }
  }

  // Cars must belong to an existing owner account
  const ownerIds = new Set(users.filter((u) => u.role === 'owner').map((u) => String(u._id)));
  for (const c of cars) {
    if (!c.owner) issues.push(`Car ${c.brand} ${c.model} has no owner.`);
    else if (!ownerIds.has(String(c.owner))) issues.push(`Car ${c.brand} ${c.model} points to a missing or non-owner account.`);
  }

  // Duplicate identifiers (the unique indexes should prevent these; this catches drift and manual edits)
  const dupes = (list, key) => {
    const seen = new Map();
    for (const x of list) seen.set(x[key], (seen.get(x[key]) || 0) + 1);
    return [...seen].filter(([, n]) => n > 1).map(([v]) => v);
  };
  for (const v of dupes(bookings, 'bookingId')) issues.push(`Duplicate booking ID ${v}.`);
  for (const v of dupes(payments, 'transactionRef')) issues.push(`Duplicate transaction reference ${v}.`);

  // Values must be ones the application knows about
  const BOOKING_STATUSES = ['pending', 'confirmed', 'active', 'completed', 'cancelled'];
  const PAYMENT_STATUSES = ['unpaid', 'paid', 'refunded'];
  const PAY_RECORD_STATUSES = ['success', 'failed', 'refunded'];
  for (const b of bookings) {
    if (!BOOKING_STATUSES.includes(b.status)) issues.push(`Booking ${b.bookingId} has unknown status "${b.status}".`);
    if (!PAYMENT_STATUSES.includes(b.paymentStatus)) issues.push(`Booking ${b.bookingId} has unknown payment status "${b.paymentStatus}".`);
  }
  for (const p of payments) {
    if (!PAY_RECORD_STATUSES.includes(p.status)) issues.push(`Payment ${p.transactionRef} has unknown status "${p.status}".`);
  }

  const counts = { users: users.length, cars: cars.length, bookings: bookings.length, payments: payments.length, contacts: contacts.length };
  return { counts, issues };
}

async function main() {
  assertEnv();
  await connectDB();
  try {
    console.log(`• Connected database: ${mongoose.connection.name}`);
    const { counts, issues } = await verifyDatabase();
    console.log('• Collection counts:', JSON.stringify(counts));
    if (issues.length) {
      console.log(`✖ ${issues.length} issue(s):`);
      issues.forEach((i) => console.log(`  - ${i}`));
      process.exitCode = 1;
    } else {
      console.log('✔ All relationships and status/payment rules are consistent.');
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error('✖ Verify failed:', e.message); process.exit(1); });
}
