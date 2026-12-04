import { Notification } from '../models/Notification.js';
import { audienceFor } from '../services/notify.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ok = (res, data, message) => res.json({ success: true, message, data });

export const list = asyncHandler(async (req, res) => {
  const audience = audienceFor(req.user);
  const [items, unreadCount] = await Promise.all([
    Notification.find(audience).sort('-createdAt').limit(40),
    Notification.countDocuments({ ...audience, readBy: { $ne: req.user._id } }),
  ]);
  ok(res, { notifications: items.map((n) => n.toPublic(req.user._id)), unreadCount });
});

/** Marks the given notifications read for this person. With no ids, marks everything visible to them read. */
export const markRead = asyncHandler(async (req, res) => {
  const audience = audienceFor(req.user);
  const filter = req.body.ids?.length ? { ...audience, _id: { $in: req.body.ids } } : audience;
  const result = await Notification.updateMany(filter, { $addToSet: { readBy: req.user._id } });
  ok(res, { updated: result.modifiedCount }, 'Notifications updated.');
});
