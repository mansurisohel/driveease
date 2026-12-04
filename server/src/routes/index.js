import { Router } from 'express';
import * as auth from '../controllers/auth.controller.js';
import * as users from '../controllers/user.controller.js';
import * as cars from '../controllers/car.controller.js';
import * as bookings from '../controllers/booking.controller.js';
import * as payments from '../controllers/payment.controller.js';
import * as contacts from '../controllers/contact.controller.js';
import * as staff from '../controllers/staff.controller.js';
import * as stats from '../controllers/stats.controller.js';
import * as notifications from '../controllers/notification.controller.js';
import { protect, restrictTo, requirePermission, requireAnyPermission, staffOnly, ownerOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { uploadImage } from '../middleware/upload.js';
import { authLimiter, contactLimiter, paymentLimiter } from '../middleware/rateLimit.js';
import * as s from '../validators/schemas.js';

const r = Router();
const customer = [protect, restrictTo('user')];

/* ── auth ── */
r.post('/auth/register', authLimiter, validate({ body: s.registerSchema }), auth.register);
r.post('/auth/owner/register', authLimiter, validate({ body: s.ownerRegisterSchema }), auth.registerOwner);
r.post('/auth/login', authLimiter, validate({ body: s.loginSchema }), auth.login);
r.post('/auth/logout', auth.logout);
r.get('/auth/me', protect, auth.me);
r.post('/auth/forgot-password', authLimiter, validate({ body: s.forgotSchema }), auth.forgotPassword);
r.post('/auth/reset-password', authLimiter, validate({ body: s.resetSchema }), auth.resetPassword);

/* ── current user profile (customers, owner and admins) ── */
r.patch('/users/me', protect, validate({ body: s.updateProfileSchema }), users.updateMe);
r.post('/users/me/avatar', protect, uploadImage, users.uploadAvatar);
r.delete('/users/me/avatar', protect, users.removeAvatar);
r.post('/users/me/password', authLimiter, protect, validate({ body: s.changePasswordSchema }), users.changePassword);

/* ── cars (public read) ── */
r.get('/cars', validate({ query: s.carQuerySchema }), cars.listCars);
r.get('/cars/meta', cars.carMeta);
r.get('/cars/:id', validate({ params: s.idParam }), cars.getCar);

/* ── customer bookings ── */
r.post('/bookings/quote', ...customer, validate({ body: s.quoteSchema }), bookings.quote);
r.post('/bookings', ...customer, validate({ body: s.createBookingSchema }), bookings.createBooking);
r.get('/bookings/me', ...customer, bookings.myBookings);
r.delete('/bookings/me/history', ...customer, bookings.clearMyHistory);
r.get('/bookings/me/:id', ...customer, validate({ params: s.bookingIdParam }), bookings.getMyBooking);
r.patch('/bookings/me/:id/cancel', ...customer, validate({ params: s.bookingIdParam, body: s.reasonSchema }), bookings.userCancel);
r.patch('/bookings/me/:id/pickup', ...customer, validate({ params: s.bookingIdParam }), bookings.confirmPickup);
r.patch('/bookings/me/:id/return-request', ...customer, validate({ params: s.bookingIdParam, body: s.returnRequestSchema }), bookings.requestReturn);
r.delete('/bookings/me/:id', ...customer, validate({ params: s.bookingIdParam }), bookings.hideMyBooking);

/* ── demo payments ── */
r.post('/payments', paymentLimiter, ...customer, validate({ body: s.paymentSchema }), payments.createPayment);
r.get('/payments/me', ...customer, payments.myPayments);

/* ── notifications (both portals; each person only sees what is addressed to them) ── */
r.get('/notifications', protect, notifications.list);
r.post('/notifications/read', protect, validate({ body: s.notificationReadSchema }), notifications.markRead);

/* ── contact ── */
r.post('/contacts', contactLimiter, validate({ body: s.contactSchema }), contacts.submit);

/* ── staff area (owner + permissioned admins) ── */
const admin = Router();
admin.use(protect, staffOnly);
admin.get('/dashboard', requireAnyPermission('view_reports', 'manage_bookings', 'manage_cars', 'manage_users'), stats.dashboard);

const mb = requirePermission('manage_bookings');
admin.get('/bookings', mb, bookings.staffList);
admin.delete('/bookings/history', mb, bookings.staffClearHistory);
admin.patch('/bookings/bulk-status', mb, validate({ body: s.bulkStatusSchema }), bookings.bulkStatus);
admin.patch('/bookings/:id/approve', mb, validate({ params: s.bookingIdParam }), bookings.approve);
admin.patch('/bookings/:id/reject', mb, validate({ params: s.bookingIdParam, body: s.reasonSchema }), bookings.reject);
admin.patch('/bookings/:id/handover', mb, validate({ params: s.bookingIdParam }), bookings.handover);
admin.patch('/bookings/:id/complete', mb, validate({ params: s.bookingIdParam, body: s.completeSchema }), bookings.completeReturn);
admin.patch('/bookings/:id/cancel', mb, validate({ params: s.bookingIdParam, body: s.reasonSchema }), bookings.ownerCancel);
admin.patch('/bookings/:id/status', mb, validate({ params: s.bookingIdParam, body: s.statusSchema }), bookings.updateStatus);
admin.delete('/bookings/:id', mb, validate({ params: s.bookingIdParam }), bookings.staffRemove);

admin.get('/payments', requireAnyPermission('view_reports', 'manage_bookings'), payments.staffPayments);

const mc = requirePermission('manage_cars');
admin.post('/cars', mc, uploadImage, validate({ body: s.carBodySchema }), cars.createCar);
admin.patch('/cars/:id', mc, uploadImage, validate({ params: s.idParam, body: s.carUpdateSchema }), cars.updateCar);
admin.patch('/cars/:id/availability', mc, validate({ params: s.idParam }), cars.toggleAvailability);
admin.delete('/cars/:id', mc, validate({ params: s.idParam }), cars.deleteCar);

const mcn = requirePermission('manage_contacts');
admin.get('/contacts', mcn, contacts.list);
admin.patch('/contacts/:id', mcn, validate({ params: s.idParam, body: s.contactStatusSchema }), contacts.setStatus);
admin.delete('/contacts/:id', mcn, validate({ params: s.idParam }), contacts.remove);

const mu = requirePermission('manage_users');
admin.get('/users', mu, users.listUsers);
admin.patch('/users/:id/status', mu, validate({ params: s.idParam, body: s.userStatusSchema }), users.setUserStatus);

admin.get('/staff', ownerOnly, staff.listStaff);
admin.post('/staff', ownerOnly, validate({ body: s.staffCreateSchema }), staff.createStaff);
admin.patch('/staff/:id', ownerOnly, validate({ params: s.idParam, body: s.staffUpdateSchema }), staff.updateStaff);
admin.post('/staff/:id/reset-password', ownerOnly, validate({ params: s.idParam, body: s.staffResetSchema }), staff.resetStaffPassword);
admin.delete('/staff/:id', ownerOnly, validate({ params: s.idParam }), staff.removeStaff);

r.use('/admin', admin);
export default r;
