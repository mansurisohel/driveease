import mongoose from 'mongoose';

/**
 * DEMO payments only. We never store card numbers, CVV, UPI PINs or bank credentials —
 * only a non-sensitive display hint (card brand + last 4, bank/wallet/UPI-app name).
 */
const paymentSchema = new mongoose.Schema(
  {
    transactionRef: { type: String, required: true, unique: true },
    idempotencyKey: { type: String, index: true, sparse: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    method: { type: String, enum: ['card', 'upi', 'netbank', 'wallet'], required: true },
    methodHint: { type: String, default: '' }, // e.g. "VISA ••••4242", "HDFC Bank", "PhonePe"
    status: { type: String, enum: ['success', 'failed', 'refunded'], required: true },
    failureReason: String,
    isDemo: { type: Boolean, default: true },
    refundedAt: Date,
  },
  { timestamps: true }
);

// At most ONE successful payment per booking (guards against double-processing races)
paymentSchema.index(
  { booking: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['success', 'refunded'] } }, name: 'one_success_per_booking' }
);

paymentSchema.methods.toPublic = function toPublic() {
  const o = this.toObject();
  return {
    id: o._id.toString(),
    transactionRef: o.transactionRef,
    bookingId: this.populated('booking') ? this.booking.bookingId : o.booking.toString(),
    userId: (this.populated('user') ? this.user._id : o.user).toString(),
    customerName: this.populated('user') ? this.user.name : undefined,
    amount: o.amount,
    currency: o.currency,
    method: o.method,
    methodHint: o.methodHint,
    status: o.status,
    failureReason: o.failureReason,
    isDemo: o.isDemo,
    createdAt: o.createdAt,
  };
};

export const Payment = mongoose.model('Payment', paymentSchema);
