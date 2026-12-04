/**
 * Pricing rules mirrored from the original DriveEase frontend (Payment.jsx / CarDetails.jsx):
 *   daily  : days * pricePerDay, days = ceil((return - pickup) / 24h)
 *   hourly : hours * (pricePerHour || round(pricePerDay / 8)), minimum 2 hours
 *   GST 18% of base fare (rounded), flat convenience fee 49, coupon % of base fare (rounded)
 */
export const GST_RATE = 0.18;
export const CONVENIENCE_FEE = 49;
export const MIN_HOURS = 2;
export const COUPONS = {
  FIRSTDRIVE: { discount: 0.15, label: '15% off — Welcome gift!' },
  SAVE5: { discount: 0.05, label: '5% off' },
};

const DAY_MS = 86400000;
const toUtc = (d, t = '00:00') => new Date(`${d}T${t}:00.000Z`);

/** True only for real calendar dates. Round-trips the string so 2027-02-31 (which JS would roll over to March) is rejected. */
export const isValidDateStr = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = toUtc(s);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const isValidTimeStr = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function computeWindow({ bookingType, pickupDate, returnDate, pickupTime, hours }) {
  if (bookingType === 'hourly') {
    const startAt = toUtc(pickupDate, pickupTime);
    return { startAt, endAt: new Date(startAt.getTime() + hours * 3600000), days: null, hours };
  }
  const startAt = toUtc(pickupDate);
  const endAt = toUtc(returnDate);
  const days = Math.ceil((endAt - startAt) / DAY_MS);
  return { startAt, endAt, days, hours: null };
}

export function computeBaseFare(car, win, bookingType) {
  if (bookingType === 'hourly') {
    const perHour = car.pricePerHour || Math.round(car.pricePerDay / 8);
    return win.hours * perHour;
  }
  return win.days * car.pricePerDay;
}

export function computeTotals(baseFare, couponCode) {
  const coupon = couponCode ? COUPONS[couponCode] : null;
  const tax = Math.round(baseFare * GST_RATE);
  const couponDiscount = coupon ? Math.round(baseFare * coupon.discount) : 0;
  const total = baseFare + tax + CONVENIENCE_FEE - couponDiscount;
  return { baseFare, tax, convenience: CONVENIENCE_FEE, couponCode: coupon ? couponCode : null, couponDiscount, total };
}
