import mongoose from 'mongoose';
import { Booking } from '../models/Booking.js';
import { Car } from '../models/Car.js';
import { AppError } from '../utils/AppError.js';
import { computeBaseFare, computeTotals, computeWindow, COUPONS, MIN_HOURS } from '../utils/pricing.js';

export const HOLD_MINUTES = 15;
const IST_OFFSET_MS = 5.5 * 3600000;

/** Booking date/times are naive wall-clock (IST) strings stored as UTC-labelled instants; compare against "now" the same way. */
export const naiveNow = () => new Date(Date.now() + IST_OFFSET_MS);

/* ───────────── lifecycle rules (single source of truth) ───────────── */

/**
 * Allowed status moves. Anything not listed is rejected, so no endpoint can skip payment or
 * jump straight to "completed". cancelled and completed are final: a closed booking is never reopened,
 * which keeps refunds and car availability consistent.
 */
export const ALLOWED_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['active', 'cancelled'],
  active: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

/** Moves a booking to a new status after checking the rules, and records who changed it and why. */
export function setStatus(booking, to, actor = {}, reason = '') {
  const from = booking.status;
  if (from === to) return false;
  if (!ALLOWED_TRANSITIONS[from]?.includes(to)) {
    throw new AppError(`A ${from} booking cannot be changed to ${to}.`, 409);
  }
  if (['confirmed', 'active'].includes(to) && booking.paymentStatus !== 'paid') {
    throw new AppError('This booking has not been paid yet.', 409);
  }
  booking.status = to;
  booking.statusHistory.push({
    from, to, by: actor.role || 'system', actorId: actor._id, at: new Date(), reason: reason || '',
  });
  return true;
}

/**
 * Unpaid holds expire after HOLD_MINUTES. They are closed (status cancelled) instead of staying "pending" forever.
 * Paid bookings are never touched. History is kept, nothing is deleted.
 * The filter requires paymentStatus 'unpaid', so a booking that was paid is never expired.
 */
export async function expireUnpaidHolds() {
  const now = new Date();
  await Booking.updateMany(
    { status: 'pending', paymentStatus: 'unpaid', holdExpiresAt: { $lt: now } },
    {
      $set: { status: 'cancelled', cancelledBy: 'system', cancelReason: 'Payment hold expired.', cancelledAt: now },
      $push: { statusHistory: { from: 'pending', to: 'cancelled', by: 'system', at: now, reason: 'Payment hold expired.' } },
    }
  );
}

/* ───────────── availability ───────────── */

export function conflictFilter({ carId, startAt, endAt, excludeId }) {
  const f = {
    car: carId, startAt: { $lt: endAt }, endAt: { $gt: startAt },
    $or: [
      { status: { $in: ['confirmed', 'active'] } },
      { status: 'pending', paymentStatus: 'paid' },
      { status: 'pending', holdExpiresAt: { $gt: new Date() } },
    ],
  };
  if (excludeId) f._id = { $ne: excludeId };
  return f;
}

export const findConflict = (args) => Booking.findOne(conflictFilter(args));

export async function couponEligibility(user, code) {
  if (!code) return { code: null };
  const c = COUPONS[code];
  if (!c) throw new AppError('Invalid coupon code.', 400);
  if (code === 'FIRSTDRIVE') {
    const daysSinceJoin = (Date.now() - user.createdAt.getTime()) / 86400000;
    const prior = await Booking.countDocuments({ user: user._id, status: { $ne: 'cancelled' } });
    if (daysSinceJoin > 7 || prior > 0) throw new AppError('FIRSTDRIVE is only for new customers on their first booking.', 400);
  }
  return { code, label: c.label };
}

/** Validates the request, recomputes dates + price on the server, and checks availability. Never trusts client totals. */
export async function buildQuote(user, input) {
  await expireUnpaidHolds(); // expired holds must not block the car

  const car = await Car.findById(input.carId);
  if (!car) throw new AppError('Car not found.', 404);
  if (!car.availability) throw new AppError('This car is currently unavailable.', 409);

  if (input.bookingType === 'hourly') {
    if (input.hours < MIN_HOURS) throw new AppError(`Minimum booking is ${MIN_HOURS} hours.`, 400);
  } else if (!input.returnDate) {
    throw new AppError('Return date is required.', 400);
  }

  const win = computeWindow(input);
  if (input.bookingType === 'daily' && win.days < 1) throw new AppError('Return date must be after the pickup date.', 400);
  if (input.bookingType === 'daily' && win.days > 90) throw new AppError('Maximum rental length is 90 days.', 400);
  const nowIst = naiveNow();
  const floor = input.bookingType === 'hourly' ? nowIst : new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()));
  if (win.startAt < floor) throw new AppError('Pickup cannot be in the past.', 400);

  const conflict = await findConflict({ carId: car._id, startAt: win.startAt, endAt: win.endAt });
  if (conflict) {
    // The customer's own unpaid hold: point them at that booking instead of a generic "already booked" message.
    const own = String(conflict.user) === String(user._id) && conflict.status === 'pending' && conflict.paymentStatus === 'unpaid';
    throw new AppError(own
      ? `You already have a booking on hold for these dates (${conflict.bookingId}). Complete its payment in My Bookings.`
      : CONFLICT_MSG, 409);
  }

  const coupon = await couponEligibility(user, input.couponCode);
  const pricing = computeTotals(computeBaseFare(car, win, input.bookingType), coupon.code);
  return { car, win, pricing, couponLabel: coupon.label };
}

export const CONFLICT_MSG = 'This car is already booked for the selected dates. Please choose different dates.';

let txSupport = null;
/** True when the connected server is a replica set or sharded cluster (MongoDB Atlas always is). */
export async function supportsTransactions() {
  if (txSupport === null) {
    try {
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      txSupport = Boolean(hello.setName || hello.msg === 'isdbgrid');
    } catch {
      txSupport = false;
    }
  }
  return txSupport;
}

/**
 * Creates a booking only if the car is still free for those dates.
 * With transactions: the car document is written in the same transaction as the check and the insert.
 * Two competing requests both write that document, so MongoDB makes one wait or retry, and the second sees the first booking.
 * Without transactions (standalone database): insert, then the earliest booking wins and later clashes remove themselves.
 */
export async function reserveAndCreate(fields, slot) {
  if (!(await supportsTransactions())) return reserveWithoutTransaction(fields, slot);

  const session = await mongoose.startSession();
  try {
    let created;
    await session.withTransaction(async () => {
      await Car.updateOne({ _id: slot.carId }, { $inc: { reservationSeq: 1 } }, { session });
      const clash = await Booking.exists(conflictFilter(slot)).session(session);
      if (clash) throw new AppError(CONFLICT_MSG, 409);
      [created] = await Booking.create([fields], { session });
    });
    return created;
  } finally {
    await session.endSession();
  }
}

async function reserveWithoutTransaction(fields, slot) {
  const booking = await Booking.create(fields);
  const rival = await Booking.findOne({
    ...conflictFilter({ ...slot, excludeId: booking._id }), createdAt: { $lte: booking.createdAt },
  }).sort('createdAt _id');
  if (rival && (rival.createdAt < booking.createdAt || rival._id.toString() < booking._id.toString())) {
    await booking.deleteOne();
    throw new AppError(CONFLICT_MSG, 409);
  }
  return booking;
}
