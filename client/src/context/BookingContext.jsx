import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from './AuthContext';
import { bookingService, paymentService } from '../services/bookings';
import { getErrorMessage } from '../services/api';

const BookingContext = createContext();

export const BookingProvider = ({ children }) => {
  const { user, can } = useAuth();
  const [bookings, setBookings] = useState([]);       // the signed-in customer's bookings
  const [allBookings, setAllBookings] = useState([]); // every booking (owner / admin with manage_bookings)
  const [bookingsLoading, setBookingsLoading] = useState(false);

  const isCustomer = user?.role === 'user';
  const isStaff = !!user && !isCustomer;
  const staffCanSee = isStaff && can('manage_bookings');

  const load = useCallback(async () => {
    try {
      if (isCustomer) setBookings((await bookingService.mine()).data.bookings);
      else if (staffCanSee) setAllBookings((await bookingService.all()).data.bookings);
    } catch { /* 401 after logout etc. */ }
  }, [isCustomer, staffCanSee]);

  useEffect(() => {
    setBookings([]); setAllBookings([]);
    if (!user) return;
    setBookingsLoading(true);
    load().finally(() => setBookingsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, load]);

  // Keep lists current without a reload: refresh every 30 s while the tab is visible, and when it becomes visible again.
  useEffect(() => {
    if (!user) return undefined;
    const tick = () => document.visibilityState === 'visible' && load();
    const timer = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [user, load]);

  const sortedAll = useMemo(() => [...allBookings].sort((a, b) => new Date(b.bookedAt ?? 0) - new Date(a.bookedAt ?? 0)), [allBookings]);

  const upsert = (b) => {
    const put = (list) => (list.some((x) => x.id === b.id) ? list.map((x) => (x.id === b.id ? b : x)) : [b, ...list]);
    if (isCustomer) setBookings(put); else setAllBookings(put);
  };
  const drop = (id) => { setBookings((l) => l.filter((b) => b.id !== id)); setAllBookings((l) => l.filter((b) => b.id !== id)); };

  /** Runs an action; toasts the server's message; refreshes the booking; never throws. */
  const act = async (fn, { silent = false } = {}) => {
    try {
      const res = await fn();
      if (res.data?.booking) upsert(res.data.booking);
      if (!silent && res.message) toast.success(res.message);
      return res;
    } catch (e) { toast.error(getErrorMessage(e)); return null; }
  };

  /* ═════════ customer ═════════ */
  /** Creates the booking (server prices it and holds the car). Throws so checkout can show the error. */
  const createBooking = async (payload) => {
    const res = await bookingService.create(payload);
    upsert(res.data.booking);
    return res.data.booking;
  };
  /** Demo payment. Resolves with { payment, booking } or throws (err.response.status 402 = simulated failure). */
  const payForBooking = async (payload, idempotencyKey) => {
    const res = await paymentService.pay(payload, idempotencyKey);
    if (res.data.booking) upsert(res.data.booking);
    return res.data;
  };
  const confirmPickup = (id) => act(() => bookingService.pickup(id));
  const requestReturn = (id, { condition = '', notes = '' } = {}) => act(() => bookingService.requestReturn(id, { condition, notes }));
  const cancelBooking = (id, reason = '') => act(() => bookingService.cancel(id, reason));
  const removeBooking = async (id) => { const r = await act(() => bookingService.hide(id)); if (r) drop(id); };
  const clearUserHistory = async () => { const r = await act(() => bookingService.clearMine()); if (r) setBookings((l) => l.filter((b) => !['completed', 'cancelled'].includes(b.status))); };

  /* ═════════ owner / staff ═════════ */
  const approveBooking = (id) => act(() => bookingService.approve(id));
  const rejectBooking = (id, reason = '') => act(() => bookingService.reject(id, reason));
  const markHandedOver = (id) => act(() => bookingService.handover(id));
  const completeReturn = (id, { notes = '' } = {}) => act(() => bookingService.complete(id, notes));
  const ownerCancelBooking = (id, reason = '') => act(() => bookingService.ownerCancel(id, reason));
  const updateStatus = (id, status) => act(() => bookingService.setStatus(id, status));
  const ownerRemoveBooking = async (id) => { const r = await act(() => bookingService.staffRemove(id)); if (r) drop(id); };
  const clearOwnerHistory = async () => { const r = await act(() => bookingService.staffClear()); if (r) setAllBookings((l) => l.filter((b) => !['completed', 'cancelled'].includes(b.status))); };
  const bulkUpdateStatus = async (ids, status) => {
    try {
      const res = await bookingService.bulkStatus(ids, status);
      toast.success(res.message);
      res.data.failed?.forEach((f) => toast.error(f.reason));
      await load();
    } catch (e) { toast.error(getErrorMessage(e)); }
  };

  return (
    <BookingContext.Provider value={{
      bookings, allBookings: sortedAll, bookingsLoading, refreshBookings: load,
      createBooking, payForBooking, confirmPickup, requestReturn, cancelBooking, removeBooking, clearUserHistory,
      approveBooking, rejectBooking, markHandedOver, completeReturn,
      ownerCancelBooking, updateStatus, clearOwnerHistory, ownerRemoveBooking, bulkUpdateStatus,
    }}>
      {children}
    </BookingContext.Provider>
  );
};

export const useBookings = () => {
  const ctx = useContext(BookingContext);
  if (!ctx) throw new Error('useBookings must be used within BookingProvider');
  return ctx;
};
