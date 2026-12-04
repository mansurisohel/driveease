import mongoose from 'mongoose';
import { PERMISSIONS } from './User.js';

/**
 * One notification is addressed either to a single user (`user`, e.g. a customer)
 * or to every staff member holding a permission (`permission`, e.g. manage_bookings).
 * `readBy` tracks read state per person, so one admin reading a message does not mark it read for others.
 */
const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    permission: { type: String, enum: [...PERMISSIONS, null], default: null, index: true },
    type: { type: String, required: true, maxlength: 40 },
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, default: '', maxlength: 400 },
    link: { type: String, default: '', maxlength: 200 },
    readBy: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    expireAt: { type: Date, default: () => new Date(Date.now() + 90 * 24 * 3600 * 1000) },
  },
  { timestamps: true }
);

notificationSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 }); // old notifications are removed automatically
notificationSchema.index({ createdAt: -1 });

notificationSchema.methods.toPublic = function toPublic(userId) {
  return {
    id: this._id.toString(),
    type: this.type,
    title: this.title,
    body: this.body,
    link: this.link,
    read: this.readBy.some((id) => String(id) === String(userId)),
    createdAt: this.createdAt,
  };
};

export const Notification = mongoose.model('Notification', notificationSchema);
