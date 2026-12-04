import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ok = (res, data, message, status = 200) => res.status(status).json({ success: true, message, data });

export const listStaff = asyncHandler(async (req, res) => {
  const admins = await User.find({ role: 'admin' }).sort('createdAt');
  ok(res, { admins: admins.map((a) => a.toPublic()) });
});

export const createStaff = asyncHandler(async (req, res) => {
  if (await User.exists({ email: req.body.email })) throw new AppError('An account with this email already exists.', 409);
  const a = await User.create({ ...req.body, role: 'admin' });
  ok(res, { admin: a.toPublic() }, `Admin "${a.name}" added successfully.`, 201);
});

export const updateStaff = asyncHandler(async (req, res) => {
  const a = await User.findOne({ _id: req.params.id, role: 'admin' });
  if (!a) throw new AppError('Admin not found.', 404);
  Object.assign(a, req.body);
  await a.save();
  ok(res, { admin: a.toPublic() }, 'Admin updated successfully.');
});

export const resetStaffPassword = asyncHandler(async (req, res) => {
  const a = await User.findOne({ _id: req.params.id, role: 'admin' });
  if (!a) throw new AppError('Admin not found.', 404);
  a.password = req.body.newPassword;
  await a.save();
  ok(res, null, 'Password reset by owner.');
});

export const removeStaff = asyncHandler(async (req, res) => {
  const a = await User.findOneAndDelete({ _id: req.params.id, role: 'admin' });
  if (!a) throw new AppError('Admin not found.', 404);
  ok(res, null, `Admin "${a.name}" removed.`);
});
