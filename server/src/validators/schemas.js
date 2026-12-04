import { isValidDateStr } from '../utils/pricing.js';
import { z } from 'zod';
import { PERMISSIONS } from '../models/User.js';

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(120);
const password = z.string().min(8, 'Password must be at least 8 characters').max(72)
  .regex(/[A-Za-z]/, 'Password must contain a letter').regex(/\d/, 'Password must contain a number');
const phone = z.string().trim().max(25).regex(/^[0-9+()\-\s]*$/, 'Enter a valid phone number').optional().default('');
const name = z.string().trim().min(2, 'Name is too short').max(80);
const dateStr = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((s) => isValidDateStr(s), 'Not a real calendar date');
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required').max(40),
  lastName: z.string().trim().min(1, 'Last name is required').max(40),
  email, password, phone,
});
export const ownerRegisterSchema = registerSchema.extend({
  businessName: z.string().trim().max(100).optional().default(''),
  registrationCode: z.string().max(100).optional().default(''),
});
export const loginSchema = z.object({ email, password: z.string().min(1, 'Password is required').max(72), portal: z.enum(['user', 'owner']).optional() });
export const forgotSchema = z.object({ email });
export const resetSchema = z.object({ token: z.string().min(20).max(200), password });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(72), newPassword: password });
export const updateProfileSchema = z.object({ name: name.optional(), email: email.optional(), phone: phone.optional() });

export const carQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  location: z.string().trim().max(60).optional(),
  category: z.string().trim().max(40).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sortBy: z.enum(['default', 'price-asc', 'price-desc', 'rating']).optional().default('default'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(200).optional().default(100),
});

const bool = z.preprocess((v) => (v === 'true' || v === true ? true : v === 'false' || v === false ? false : v), z.boolean());
const features = z.preprocess((v) => {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') { try { const j = JSON.parse(v); if (Array.isArray(j)) return j; } catch { /* fallthrough */ } return v.split(',').map((s) => s.trim()).filter(Boolean); }
  return v;
}, z.array(z.string().trim().max(60)).max(20));

export const carBodySchema = z.object({
  brand: z.string().trim().min(1).max(50),
  model: z.string().trim().min(1).max(60),
  year: z.coerce.number().int().min(1990).max(2100),
  category: z.string().trim().min(1).max(40),
  seatingCapacity: z.coerce.number().int().min(1).max(20),
  fuelType: z.string().trim().min(1).max(30),
  transmission: z.string().trim().min(1).max(30),
  pricePerDay: z.coerce.number().min(1).max(10000000),
  pricePerHour: z.coerce.number().min(1).max(1000000).optional(),
  location: z.string().trim().min(1).max(60),
  description: z.string().trim().max(2000).optional().default(''),
  features: features.optional().default([]),
  isPremium: bool.optional(),
  availability: bool.optional(),
});
export const carUpdateSchema = carBodySchema.partial();

const bookingBase = z.object({
  carId: objectId,
  bookingType: z.enum(['daily', 'hourly']).default('daily'),
  pickupDate: dateStr,
  returnDate: dateStr.optional(),
  pickupTime: timeStr.optional(),
  hours: z.coerce.number().int().min(1).max(72).optional(),
  pickupLocation: z.string().trim().max(80).optional(),
  dropoffLocation: z.string().trim().max(80).optional(),
  couponCode: z.string().trim().toUpperCase().max(30).optional(),
});
const refineBooking = (s) => s.superRefine((v, ctx) => {
  if (v.bookingType === 'hourly') {
    if (!v.pickupTime) ctx.addIssue({ code: 'custom', path: ['pickupTime'], message: 'Pickup time is required' });
    if (!v.hours) ctx.addIssue({ code: 'custom', path: ['hours'], message: 'Hours are required' });
  } else if (!v.returnDate) ctx.addIssue({ code: 'custom', path: ['returnDate'], message: 'Return date is required' });
});
export const quoteSchema = refineBooking(bookingBase);
export const createBookingSchema = refineBooking(bookingBase.extend({
  customerInfo: z.object({
    fullName: z.string().trim().max(100).optional(), email: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(25).optional(), idType: z.string().trim().max(40).optional(),
    idNumber: z.string().trim().max(40).optional(), notes: z.string().trim().max(500).optional(),
  }).optional(),
}));

export const bookingIdParam = z.object({ id: z.string().trim().min(5).max(40) });
export const idParam = z.object({ id: objectId });
export const reasonSchema = z.object({ reason: z.string().trim().max(300).optional().default('') });
export const returnRequestSchema = z.object({ condition: z.string().trim().max(100).optional().default(''), notes: z.string().trim().max(500).optional().default('') });
export const completeSchema = z.object({ notes: z.string().trim().max(500).optional().default('') });
export const statusSchema = z.object({ status: z.enum(['pending', 'confirmed', 'active', 'completed', 'cancelled']) });
export const bulkStatusSchema = z.object({ ids: z.array(z.string().max(40)).min(1).max(200), status: z.enum(['pending', 'confirmed', 'active', 'completed', 'cancelled']) });

export const paymentSchema = z.object({
  bookingId: z.string().trim().min(5).max(40),
  method: z.enum(['card', 'upi', 'netbank', 'wallet']),
  // Non-sensitive display hints ONLY. Card numbers / CVV / UPI PIN are never accepted or stored.
  cardBrand: z.string().trim().max(20).optional(),
  cardLast4: z.string().regex(/^\d{4}$/).optional(),
  bank: z.string().trim().max(60).optional(),
  wallet: z.string().trim().max(40).optional(),
  upiApp: z.string().trim().max(40).optional(),
  upiId: z.string().trim().max(60).regex(/^[\w.\-]+@[\w]+$/, 'Enter a valid UPI ID').optional(),
  simulate: z.enum(['success', 'failure']).optional(),
});

export const contactSchema = z.object({
  name: z.string().trim().min(2).max(100), email,
  subject: z.string().trim().min(2).max(150), message: z.string().trim().min(5, 'Message is too short').max(4000),
});
export const notificationReadSchema = z.object({ ids: z.array(objectId).max(200).optional() });
export const contactStatusSchema = z.object({ status: z.enum(['unread', 'read', 'replied']) });

const permissions = z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length);
export const staffCreateSchema = z.object({ name, email, permissions: permissions.default([]), password });
export const staffUpdateSchema = z.object({ name: name.optional(), permissions: permissions.optional(), status: z.enum(['active', 'suspended']).optional() });
export const staffResetSchema = z.object({ newPassword: password });
export const userStatusSchema = z.object({ status: z.enum(['active', 'suspended']) });
