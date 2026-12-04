import { Booking } from '../models/Booking.js';
import { Payment } from '../models/Payment.js';
import { Car } from '../models/Car.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { generateBookingId } from '../utils/ids.js';
import { buildQuote, HOLD_MINUTES, expireUnpaidHolds, setStatus, reserveAndCreate } from '../services/booking.service.js';
import { sendMail, templates } from '../services/email.service.js';
import { notifyCustomer, notifyStaff, bookingLink } from '../services/notify.service.js';

const ok = (res, data, message, status = 200) => res.status(status).json({ success: true, message, data });
const populateUser = { path: 'user', select: 'name email phone' };

async function loadBooking(publicId, { user, staff = false } = {}) {
  const filter = { bookingId: publicId };
  if (!staff) filter.user = user._id;
  const b = await Booking.findOne(filter).populate(populateUser);
  if (!b) throw new AppError('Booking not found.', 404);
  // Owners only reach bookings for cars they own. Not-found (not forbidden) so other owners' bookings are not revealed.
  if (staff && user.role === 'owner' && !(await Car.exists({ _id: b.car, owner: user._id }))) {
    throw new AppError('Booking not found.', 404);
  }
  return b;
}

/** Who is acting, in the form the status history stores. */
const actorOf = (req) => (req.user ? { _id: req.user._id, role: req.user.role === 'user' ? 'user' : req.user.role } : { role: 'system' });
const SYSTEM = { role: 'system' };

/** Marks a paid booking's demo payment as refunded when it is cancelled. Demo only: no bank refund happens. */
async function refundIfPaid(booking) {
  if (booking.paymentStatus !== 'paid') return;
  booking.paymentStatus = 'refunded';
  await Payment.findOneAndUpdate({ booking: booking._id, status: 'success' }, { status: 'refunded', refundedAt: new Date() });
}

/** Cancels a booking through the lifecycle rules (refunds the demo payment when one was taken). */
async function cancel(booking, actor, reason, customerType = 'booking_cancelled') {
  const cancelledBy = actor.role === 'user' ? 'user' : actor.role === 'system' ? 'system' : 'owner';
  const why = reason || (cancelledBy === 'owner' ? 'Cancelled by owner.' : '');
  setStatus(booking, 'cancelled', actor, why);
  booking.cancelledBy = cancelledBy;
  booking.cancelReason = why;
  booking.cancelledAt = new Date();
  booking.returnRequested = false;
  await refundIfPaid(booking);
  await booking.save();
  sendMail(booking.customerInfo?.email || booking.user?.email, templates.bookingCancelled(booking.toPublic()));
  const refunded = booking.paymentStatus === 'refunded';
  if (cancelledBy === 'user') {
    await notifyStaff('manage_bookings', { type: 'booking_cancelled', title: `Booking ${booking.bookingId} cancelled by customer`, body: why, link: bookingLink(booking, true) });
  } else {
    await notifyCustomer(booking.user?._id || booking.user, {
      type: customerType, title: customerType === 'booking_rejected' ? `Booking ${booking.bookingId} was not accepted` : `Booking ${booking.bookingId} cancelled`,
      body: refunded ? `${why} Your demo payment has been marked as refunded.`.trim() : why,
      link: bookingLink(booking, false),
    });
  }
}

/* ───────────── customer ───────────── */

export const quote = asyncHandler(async (req, res) => {
  const { pricing, couponLabel, win } = await buildQuote(req.user, req.body);
  ok(res, { pricing, couponLabel, days: win.days, hours: win.hours });
});

export const createBooking = asyncHandler(async (req, res) => {
  // Duplicate-submit guard first: the same customer re-sending the same car and dates within a minute is the same request.
  const duplicate = await Booking.exists({
    user: req.user._id, car: req.body.carId, pickupDate: req.body.pickupDate, returnDate: req.body.returnDate || null,
    status: 'pending', createdAt: { $gt: new Date(Date.now() - 60 * 1000) },
  });
  if (duplicate) throw new AppError('You already sent a request for these dates. Check My Bookings before trying again.', 409);

  const { car, win, pricing } = await buildQuote(req.user, req.body);

  const info = req.body.customerInfo || {};
  const fields = {
    bookingId: generateBookingId(),
    user: req.user._id,
    car: car._id,
    carSnapshot: { brand: car.brand, model: car.model, image: car.image?.url, pricePerDay: car.pricePerDay },
    bookingType: req.body.bookingType,
    pickupDate: req.body.pickupDate, returnDate: req.body.returnDate, pickupTime: req.body.pickupTime,
    hours: win.hours, days: win.days, startAt: win.startAt, endAt: win.endAt,
    pickupLocation: req.body.pickupLocation || car.location,
    dropoffLocation: req.body.dropoffLocation || car.location,
    pricing,
    status: 'pending', paymentStatus: 'unpaid',
    holdExpiresAt: new Date(Date.now() + HOLD_MINUTES * 60000),
    customerInfo: { ...info, fullName: info.fullName || req.user.name, email: info.email || req.user.email, phone: info.phone || req.user.phone },
    statusHistory: [{ from: null, to: 'pending', by: 'user', actorId: req.user._id, at: new Date(), reason: 'Booking created' }],
  };

  // Atomic: the availability check and the insert happen together (see reserveAndCreate).
  const booking = await reserveAndCreate(fields, { carId: car._id, startAt: win.startAt, endAt: win.endAt });

  await booking.populate(populateUser);
  await notifyCustomer(req.user._id, { type: 'booking_requested', title: 'Booking request received', body: `${car.brand} ${car.model} · ${req.body.pickupDate} → ${req.body.returnDate || ''}. Pay within ${HOLD_MINUTES} minutes to confirm.`, link: bookingLink(booking, false) });
  await notifyStaff('manage_bookings', {
    type: 'booking_requested', title: 'New booking request',
    body: `${car.brand} ${car.model} · ${req.body.pickupDate} → ${req.body.returnDate || ''} · awaiting payment`,
    link: bookingLink(booking, true),
  });
  ok(res, { booking: booking.toPublic(), holdMinutes: HOLD_MINUTES }, 'Booking created. Complete the payment to confirm it.', 201);
});

export const myBookings = asyncHandler(async (req, res) => {
  await expireUnpaidHolds();
  const list = await Booking.find({ user: req.user._id, hiddenForUser: false }).sort('-createdAt').populate(populateUser);
  ok(res, { bookings: list.map((b) => b.toPublic()) });
});

export const getMyBooking = asyncHandler(async (req, res) => {
  ok(res, { booking: (await loadBooking(req.params.id, { user: req.user })).toPublic() });
});

export const userCancel = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user });
  if (!['pending', 'confirmed'].includes(b.status)) throw new AppError('Only pending or confirmed bookings can be cancelled.', 409);
  await cancel(b, actorOf(req), req.body.reason);
  ok(res, { booking: b.toPublic() }, 'Booking cancelled.');
});

export const confirmPickup = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user });
  if (b.status !== 'confirmed') throw new AppError('Only confirmed bookings can be picked up.', 409);
  setStatus(b, 'active', actorOf(req), 'Customer confirmed pickup');
  b.pickedUpAt = new Date();
  await b.save();
  await notifyStaff('manage_bookings', { type: 'booking_active', title: `${b.bookingId} picked up`, body: 'The customer has started the rental.', link: bookingLink(b, true) });
  ok(res, { booking: b.toPublic() }, 'Pickup confirmed — enjoy your ride!');
});

export const requestReturn = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user });
  if (b.status !== 'active') throw new AppError('Only active bookings can be returned.', 409);
  Object.assign(b, { returnRequested: true, returnRequestedAt: new Date(), returnCondition: req.body.condition, returnNotes: req.body.notes });
  await b.save();
  await notifyStaff('manage_bookings', { type: 'return_requested', title: `Return requested for ${b.bookingId}`, body: `Condition: ${req.body.condition}`, link: bookingLink(b, true) });
  ok(res, { booking: b.toPublic() }, 'Return request submitted. Awaiting owner confirmation.');
});

export const hideMyBooking = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user });
  if (!['completed', 'cancelled'].includes(b.status)) throw new AppError('Only past bookings can be removed from history.', 409);
  b.hiddenForUser = true; await b.save();
  ok(res, null, 'Booking removed from history.');
});

export const clearMyHistory = asyncHandler(async (req, res) => {
  await Booking.updateMany({ user: req.user._id, status: { $in: ['completed', 'cancelled'] } }, { hiddenForUser: true });
  ok(res, null, 'Past bookings cleared from your history.');
});

/* ───────────── staff (permission: manage_bookings) ───────────── */

export const staffList = asyncHandler(async (req, res) => {
  await expireUnpaidHolds();
  const scope = req.user.role === 'owner' ? { car: { $in: await Car.find({ owner: req.user._id }).distinct('_id') } } : {};
  const list = await Booking.find({ hiddenForStaff: false, ...scope }).sort('-createdAt').limit(2000).populate(populateUser);
  ok(res, { bookings: list.map((b) => b.toPublic()) });
});

export const approve = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user, staff: true });
  if (b.status !== 'pending') throw new AppError('Only pending bookings can be approved.', 409);
  setStatus(b, 'confirmed', actorOf(req), 'Approved by staff');
  b.approvedAt = new Date();
  await b.save();
  sendMail(b.customerInfo?.email || b.user?.email, templates.bookingConfirmed(b.toPublic()));
  await notifyCustomer(b.user?._id || b.user, { type: 'booking_confirmed', title: 'Booking confirmed', body: `${b.bookingId} is approved.`, link: bookingLink(b, false) });
  ok(res, { booking: b.toPublic() }, 'Booking approved!');
});

export const reject = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user, staff: true });
  if (!['pending', 'confirmed'].includes(b.status)) throw new AppError('This booking can no longer be rejected.', 409);
  await cancel(b, actorOf(req), req.body.reason || 'Rejected by owner.', 'booking_rejected');
  ok(res, { booking: b.toPublic() }, 'Booking rejected.');
});

export const ownerCancel = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user, staff: true });
  if (['completed', 'cancelled'].includes(b.status)) throw new AppError('This booking is already closed.', 409);
  await cancel(b, actorOf(req), req.body.reason);
  ok(res, { booking: b.toPublic() }, 'Booking cancelled and customer notified.');
});

export const handover = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user, staff: true });
  if (b.status !== 'confirmed') throw new AppError('Only confirmed bookings can be handed over.', 409);
  setStatus(b, 'active', actorOf(req), 'Car handed over');
  b.handedOverAt = new Date();
  await b.save();
  await notifyCustomer(b.user?._id || b.user, { type: 'booking_active', title: 'Your car is ready', body: `${b.bookingId} is now active.`, link: bookingLink(b, false) });
  ok(res, { booking: b.toPublic() }, 'Car marked as handed over. Booking is now active.');
});

export const completeReturn = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user, staff: true });
  if (b.status !== 'active') throw new AppError('Only active bookings can be completed.', 409);
  setStatus(b, 'completed', actorOf(req), 'Return confirmed');
  Object.assign(b, { completedAt: new Date(), returnCompletedNotes: req.body.notes, returnRequested: false });
  await b.save();
  await notifyCustomer(b.user?._id || b.user, { type: 'booking_completed', title: 'Trip completed', body: `Thanks for riding with DriveEase. ${b.bookingId} is closed.`, link: bookingLink(b, false) });
  ok(res, { booking: b.toPublic() }, 'Return confirmed — booking completed!');
});

/** Generic status change from the staff UI. Goes through the same rules as the dedicated endpoints. */
async function applyStatus(b, status, actor) {
  if (b.status === status) return;
  if (status === 'cancelled') return cancel(b, actor, '');
  setStatus(b, status, actor, 'Status changed by staff');
  if (status === 'completed') b.completedAt = new Date();
  await b.save();
}

export const updateStatus = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user, staff: true });
  await applyStatus(b, req.body.status, actorOf(req));
  ok(res, { booking: b.toPublic() }, `Status updated to "${req.body.status}".`);
});

export const bulkStatus = asyncHandler(async (req, res) => {
  const list = await Booking.find({ bookingId: { $in: req.body.ids } }).populate(populateUser);
  const results = { updated: 0, failed: [] };
  const actor = actorOf(req);
  for (const b of list) {
    try { await applyStatus(b, req.body.status, actor); results.updated += 1; } catch (e) { results.failed.push({ id: b.bookingId, reason: e.message }); }
  }
  ok(res, results, `${results.updated} booking(s) updated to "${req.body.status}".`);
});

export const staffRemove = asyncHandler(async (req, res) => {
  const b = await loadBooking(req.params.id, { user: req.user, staff: true });
  if (!['completed', 'cancelled'].includes(b.status)) throw new AppError('Only closed bookings can be removed.', 409);
  b.hiddenForStaff = true; await b.save();
  ok(res, null, 'Booking removed.');
});

export const staffClearHistory = asyncHandler(async (req, res) => {
  await Booking.updateMany({ status: { $in: ['completed', 'cancelled'] } }, { hiddenForStaff: true });
  ok(res, null, 'All past bookings cleared from the system.');
});
