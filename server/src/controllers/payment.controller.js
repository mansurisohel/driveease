import { Booking } from '../models/Booking.js';
import { Payment } from '../models/Payment.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { generateTxnRef } from '../utils/ids.js';
import { env } from '../config/env.js';
import { expireUnpaidHolds, HOLD_MINUTES } from '../services/booking.service.js';
import { sendMail, templates } from '../services/email.service.js';
import { notifyCustomer, notifyStaff, bookingLink } from '../services/notify.service.js';

const ok = (res, data, message, status = 200) => res.status(status).json({ success: true, message, data });

const maskUpi = (id) => { const [h, d] = id.split('@'); return `${h.slice(0, 2)}***@${d}`; };
function describeMethod(b) {
  switch (b.method) {
    case 'card': return `${(b.cardBrand || 'CARD').toUpperCase()}${b.cardLast4 ? ` ••••${b.cardLast4}` : ''}`;
    case 'upi': return b.upiId ? maskUpi(b.upiId) : b.upiApp || 'UPI';
    case 'netbank': return b.bank || 'Net Banking';
    default: return b.wallet || 'Wallet';
  }
}

export const createPayment = asyncHandler(async (req, res) => {
  const body = req.body;
  const idemKey = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']).slice(0, 80) : undefined;

  if (idemKey) {
    const prior = await Payment.findOne({ user: req.user._id, idempotencyKey: idemKey }).populate('booking');
    if (prior) return ok(res, { payment: prior.toPublic(), booking: prior.booking.toPublic?.() }, 'Payment already processed.');
  }

  // Close expired holds first, so an expired booking can never be charged.
  await expireUnpaidHolds();
  const booking = await Booking.findOne({ bookingId: body.bookingId, user: req.user._id });
  if (!booking) throw new AppError('Booking not found.', 404);
  if (booking.paymentStatus === 'paid' || booking.paymentStatus === 'refunded') throw new AppError('This booking has already been paid.', 409);
  if (booking.status !== 'pending') throw new AppError('This booking can no longer be paid.', 409);

  // Server decides the demo outcome. The client may only force one outside production (for testing).
  let success = Math.random() >= env.demoPaymentFailureRate;
  if (!env.isProd && body.simulate) success = body.simulate === 'success';

  const base = {
    transactionRef: generateTxnRef(), idempotencyKey: idemKey, user: req.user._id, booking: booking._id,
    amount: booking.pricing.total, method: body.method, methodHint: describeMethod(body), isDemo: true,
  };

  if (!success) {
    const payment = await Payment.create({ ...base, status: 'failed', failureReason: 'Simulated payment failure (demo)' });
    await notifyCustomer(req.user._id, { type: 'payment_failed', title: 'Payment failed (demo)', body: `${booking.bookingId} is still held. Please try again.`, link: bookingLink(booking, false) });
    return res.status(402).json({ success: false, message: 'Payment failed (demo). Your booking is still held — please try again.', data: { payment: payment.toPublic() } });
  }

  // Atomic guard: only one request can flip unpaid → paid.
  const claimed = await Booking.findOneAndUpdate(
    { _id: booking._id, paymentStatus: 'unpaid', status: 'pending' },
    { paymentStatus: 'paid', $unset: { holdExpiresAt: 1 } },
    { new: true }
  ).populate('user', 'name email phone');
  if (!claimed) throw new AppError('This booking has already been paid.', 409);

  let payment;
  try {
    payment = await Payment.create({ ...base, status: 'success' });
  } catch (e) {
    await Booking.updateOne({ _id: booking._id }, { paymentStatus: 'unpaid', holdExpiresAt: new Date(Date.now() + HOLD_MINUTES * 60000) });
    throw e;
  }
  sendMail(claimed.customerInfo?.email || claimed.user?.email, templates.bookingReceived(claimed.toPublic()));
  await notifyCustomer(req.user._id, { type: 'payment_success', title: 'Payment successful (demo)', body: `₹${payment.amount.toLocaleString('en-IN')} for ${claimed.bookingId}.`, link: bookingLink(claimed, false) });
  await notifyStaff('manage_bookings', { type: 'payment_received', title: `Payment received for ${claimed.bookingId}`, body: `₹${payment.amount.toLocaleString('en-IN')} · ${claimed.carSnapshot?.brand} ${claimed.carSnapshot?.model}`, link: bookingLink(claimed, true) });
  ok(res, { payment: payment.toPublic(), booking: claimed.toPublic() }, 'Payment successful (demo transaction).', 201);
});

export const myPayments = asyncHandler(async (req, res) => {
  const list = await Payment.find({ user: req.user._id }).sort('-createdAt').populate('booking', 'bookingId');
  ok(res, { payments: list.map((p) => p.toPublic()) });
});

export const staffPayments = asyncHandler(async (req, res) => {
  const list = await Payment.find().sort('-createdAt').limit(1000).populate('booking', 'bookingId').populate('user', 'name');
  // Revenue is summed in the database over ALL successful payments, not just the 1000 rows shown.
  const [agg] = await Payment.aggregate([{ $match: { status: 'success' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]);
  const revenue = agg?.total || 0;
  ok(res, { payments: list.map((p) => p.toPublic()), revenue });
});
