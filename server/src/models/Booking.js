import mongoose from 'mongoose';

export const BOOKING_STATUSES = ['pending', 'confirmed', 'active', 'completed', 'cancelled'];

/** Full ID numbers never leave the server. Only the last 4 characters are shown, for support/verification. */
export function maskCustomerInfo(info = {}) {
  const { idNumber, ...rest } = info;
  const digits = String(idNumber || '');
  return { ...rest, idNumberMasked: digits ? `••••${digits.slice(-4)}` : '' };
}

const bookingSchema = new mongoose.Schema(
  {
    bookingId: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    car: { type: mongoose.Schema.Types.ObjectId, ref: 'Car', required: true, index: true },
    carSnapshot: {
      brand: String, model: String, image: String, pricePerDay: Number,
    },
    bookingType: { type: String, enum: ['daily', 'hourly'], required: true },
    pickupDate: { type: String, required: true }, // YYYY-MM-DD
    returnDate: String, // daily only
    pickupTime: String, // hourly only, HH:mm
    hours: Number, // hourly only
    days: Number, // daily only
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    pickupLocation: String,
    dropoffLocation: String,
    pricing: {
      baseFare: Number, tax: Number, convenience: Number,
      couponCode: String, couponDiscount: Number, total: Number,
    },
    status: { type: String, enum: BOOKING_STATUSES, default: 'pending', index: true },
    paymentStatus: { type: String, enum: ['unpaid', 'paid', 'refunded'], default: 'unpaid' },
    holdExpiresAt: Date, // unpaid bookings only block the slot until this time
    customerInfo: {
      fullName: String, email: String, phone: String, idType: String, idNumber: String, notes: String,
    },
    approvedAt: Date,
    pickedUpAt: Date,
    handedOverAt: Date,
    returnRequested: { type: Boolean, default: false },
    returnRequestedAt: Date,
    returnCondition: String,
    returnNotes: String,
    completedAt: Date,
    returnCompletedNotes: String,
    cancelReason: String,
    cancelledBy: { type: String, enum: ['user', 'owner', 'system'] },
    cancelledAt: Date,
    hiddenForUser: { type: Boolean, default: false }, // "remove from my history"
    hiddenForStaff: { type: Boolean, default: false }, // staff "remove / clear history" (kept for revenue records)
    statusHistory: {
      type: [{
        from: String, to: String, by: String, actorId: mongoose.Schema.Types.ObjectId, at: Date, reason: String, _id: false,
      }],
      default: [],
    },
  },
  { timestamps: true }
);

bookingSchema.index({ car: 1, startAt: 1, endAt: 1 });

bookingSchema.methods.toPublic = function toPublic() {
  const o = this.toObject({ virtuals: false });
  const populatedUser = this.populated('user') ? this.user : null;
  return {
    id: o.bookingId,
    _id: o._id.toString(),
    userId: (populatedUser?._id ?? o.user).toString(),
    carId: (this.populated('car') ? this.car._id : o.car).toString(),
    carBrand: o.carSnapshot?.brand,
    carModel: o.carSnapshot?.model,
    carImage: o.carSnapshot?.image,
    pricePerDay: o.carSnapshot?.pricePerDay,
    bookingType: o.bookingType,
    pickupDate: o.pickupDate,
    returnDate: o.returnDate,
    pickupTime: o.pickupTime,
    hours: o.hours,
    days: o.days,
    pickupLocation: o.pickupLocation,
    dropoffLocation: o.dropoffLocation,
    totalPrice: o.pricing?.total,
    pricing: o.pricing,
    status: o.status,
    paymentStatus: o.paymentStatus,
    couponApplied: o.pricing?.couponCode || null,
    customerName: o.customerInfo?.fullName || populatedUser?.name || 'Customer',
    customerEmail: o.customerInfo?.email || populatedUser?.email || '',
    customerPhone: o.customerInfo?.phone || '',
    customerInfo: maskCustomerInfo(o.customerInfo),
    bookedAt: o.createdAt,
    approvedAt: o.approvedAt,
    pickedUpAt: o.pickedUpAt,
    handedOverAt: o.handedOverAt,
    returnRequested: o.returnRequested,
    returnRequestedAt: o.returnRequestedAt,
    returnCondition: o.returnCondition,
    returnNotes: o.returnNotes,
    completedAt: o.completedAt,
    returnCompletedNotes: o.returnCompletedNotes,
    cancelReason: o.cancelReason,
    cancelledBy: o.cancelledBy,
    cancelledAt: o.cancelledAt,
    updatedAt: o.updatedAt,
  };
};

export const Booking = mongoose.model('Booking', bookingSchema);
