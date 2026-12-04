import { Notification } from '../models/Notification.js';
import { PERMISSIONS } from '../models/User.js';

/**
 * Creates a notification. Never throws: a failed notification must not fail the booking or payment
 * that triggered it. Errors are logged.
 */
export async function notify({ user = null, permission = null, type, title, body = '', link = '' }) {
  try {
    await Notification.create({ user, permission, type, title, body, link });
  } catch (e) {
    console.error('[notify]', e.message);
  }
}

export const notifyCustomer = (userId, payload) => notify({ ...payload, user: userId });
export const notifyStaff = (permission, payload) => notify({ ...payload, permission });

/** Which notifications a person can see: their own, plus those for permissions they hold. Owners hold every permission. */
export function audienceFor(u) {
  const perms = u.role === 'owner' ? [...PERMISSIONS] : u.role === 'admin' ? (u.permissions || []) : [];
  const or = [{ user: u._id }];
  if (perms.length) or.push({ permission: { $in: perms } });
  return { $or: or };
}

export const bookingLink = (b, staff) => (staff ? `/owner/manage-bookings?booking=${b.bookingId}` : `/my-bookings?booking=${b.bookingId}`);
