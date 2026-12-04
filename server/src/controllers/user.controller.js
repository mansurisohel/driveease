import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { deleteImage, uploadBuffer } from '../services/image.service.js';
import { setAuthCookie } from '../utils/token.js';

const ok = (res, data, message) => res.json({ success: true, message, data });

export const updateMe = asyncHandler(async (req, res) => {
  const u = req.user;
  const { name, email, phone } = req.body;
  if (email && email !== u.email) {
    if (await User.exists({ email, _id: { $ne: u._id } })) throw new AppError('That email is already in use.', 409);
    u.email = email;
  }
  if (name !== undefined) u.name = name;
  if (phone !== undefined) u.phone = phone;
  await u.save();
  ok(res, { user: u.toPublic() }, 'Profile updated successfully!');
});

export const uploadAvatar = asyncHandler(async (req, res) => {
  if (!req.file) throw new AppError('Please choose an image to upload.', 400);
  const img = await uploadBuffer(req.file.buffer, 'driveease/avatars');
  await deleteImage(req.user.avatar?.publicId);
  req.user.avatar = img;
  await req.user.save();
  ok(res, { user: req.user.toPublic() }, 'Profile photo updated!');
});

export const removeAvatar = asyncHandler(async (req, res) => {
  await deleteImage(req.user.avatar?.publicId);
  req.user.avatar = { url: '', publicId: '' };
  await req.user.save();
  ok(res, { user: req.user.toPublic() }, 'Profile photo removed.');
});

export const changePassword = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(req.body.currentPassword))) throw new AppError('Current password is incorrect.', 400);
  user.password = req.body.newPassword;
  await user.save();
  setAuthCookie(res, user); // keep this session alive; older tokens are invalidated via passwordChangedAt
  ok(res, null, 'Password changed successfully.');
});

/* ── staff: customers ── */
export const listUsers = asyncHandler(async (req, res) => {
  const users = await User.find({ role: 'user' }).sort('-createdAt').limit(500);
  ok(res, { users: users.map((u) => u.toPublic()) });
});

export const setUserStatus = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, role: 'user' });
  if (!user) throw new AppError('User not found.', 404);
  user.status = req.body.status;
  await user.save();
  ok(res, { user: user.toPublic() }, `User ${user.status === 'active' ? 'reactivated' : 'suspended'}.`);
});
