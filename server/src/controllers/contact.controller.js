import { ContactMessage } from '../models/ContactMessage.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { notifyStaff } from '../services/notify.service.js';

const ok = (res, data, message, status = 200) => res.status(status).json({ success: true, message, data });

export const submit = asyncHandler(async (req, res) => {
  const msg = await ContactMessage.create(req.body);
  await notifyStaff('manage_contacts', { type: 'contact_message', title: `New message: ${msg.subject}`, body: `From ${msg.name}`, link: '/owner' });
  ok(res, null, 'Message sent! We will get back to you soon.', 201);
});

export const list = asyncHandler(async (req, res) => {
  // unreadCount is counted in the database, so it stays correct even when the list is capped.
  const [msgs, unreadCount] = await Promise.all([
    ContactMessage.find().sort('-createdAt').limit(500),
    ContactMessage.countDocuments({ status: 'unread' }),
  ]);
  ok(res, { messages: msgs.map((m) => m.toPublic()), unreadCount });
});

export const setStatus = asyncHandler(async (req, res) => {
  const m = await ContactMessage.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
  if (!m) throw new AppError('Message not found.', 404);
  ok(res, { message: m.toPublic() });
});

export const remove = asyncHandler(async (req, res) => {
  const m = await ContactMessage.findByIdAndDelete(req.params.id);
  if (!m) throw new AppError('Message not found.', 404);
  ok(res, null, 'Message deleted.');
});
