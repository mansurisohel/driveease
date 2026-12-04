import { Booking } from '../models/Booking.js';
import { Car } from '../models/Car.js';
import { Payment } from '../models/Payment.js';
import { User } from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/** Growth vs last month. null when last month had no activity: there is no baseline, so "+100%" would be misleading. */
const pct = (cur, prev) => (prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);

/**
 * Figures are counted from the database every time. An owner sees only their own fleet's cars, bookings and payments.
 * Staff admins see the whole business (their access is limited by permission at the route level).
 */
export const dashboard = asyncHandler(async (req, res) => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  const isOwner = req.user.role === 'owner';
  const carFilter = isOwner ? { owner: req.user._id } : {};
  const carIds = isOwner ? await Car.find(carFilter).distinct('_id') : null;
  const bf = isOwner ? { car: { $in: carIds } } : {};                        // booking filter
  const bookingIds = isOwner ? await Booking.find(bf).distinct('_id') : null;
  const pf = isOwner ? { booking: { $in: bookingIds } } : {};               // payment filter

  const sumSince = async (from, to) => {
    const r = await Payment.aggregate([{ $match: { ...pf, status: 'success', createdAt: { $gte: from, $lt: to } } }, { $group: { _id: null, t: { $sum: '$amount' } } }]);
    return r[0]?.t || 0;
  };
  const [totalUsers, totalCars, totalBookings, completedBookings, pendingBookings, activeBookings, cancelledBookings,
    totalRevenueAgg, monthlyRevenue, prevRevenue, thisMonthBookings, prevMonthBookings, recent] = await Promise.all([
    User.countDocuments({ role: 'user' }),
    Car.countDocuments(carFilter),
    Booking.countDocuments(bf),
    Booking.countDocuments({ ...bf, status: 'completed' }),
    Booking.countDocuments({ ...bf, status: 'pending' }),
    Booking.countDocuments({ ...bf, status: 'active' }),
    Booking.countDocuments({ ...bf, status: 'cancelled' }),
    Payment.aggregate([{ $match: { ...pf, status: 'success' } }, { $group: { _id: null, t: { $sum: '$amount' } } }]),
    sumSince(monthStart, new Date(now.getFullYear(), now.getMonth() + 1, 1)),
    sumSince(prevStart, monthStart),
    Booking.countDocuments({ ...bf, createdAt: { $gte: monthStart } }),
    Booking.countDocuments({ ...bf, createdAt: { $gte: prevStart, $lt: monthStart } }),
    Booking.find({ ...bf, hiddenForStaff: false }).sort('-createdAt').limit(5).populate('user', 'name'),
  ]);

  res.json({
    success: true,
    data: {
      totalUsers, totalCars, totalBookings, completedBookings, pendingBookings, activeBookings, cancelledBookings,
      totalRevenue: totalRevenueAgg[0]?.t || 0,
      monthlyRevenue,
      revenueGrowth: pct(monthlyRevenue, prevRevenue),
      bookingGrowth: pct(thisMonthBookings, prevMonthBookings),
      recentBookings: recent.map((b) => ({
        id: b.bookingId, customer: b.customerInfo?.fullName || b.user?.name || 'Customer',
        car: `${b.carSnapshot?.brand} ${b.carSnapshot?.model}`, pickupDate: b.pickupDate, returnDate: b.returnDate,
        status: b.status, amount: b.pricing?.total,
      })),
    },
  });
});
