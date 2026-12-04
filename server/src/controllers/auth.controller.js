import { notifyStaff } from '../services/notify.service.js';
import crypto from 'node:crypto';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { clearAuthCookie, portalForRole, setAuthCookie } from '../utils/token.js';
import { getPortal } from '../middleware/auth.js';
import { sendMail, templates } from '../services/email.service.js';
import { env } from '../config/env.js';

const ok = (res, data, message, status = 200) => res.status(status).json({ success: true, message, data });

export const register = asyncHandler(async (req, res) => {
  const { firstName, lastName, email, password, phone } = req.body;
  if (await User.exists({ email })) throw new AppError('An account with this email already exists. Please sign in.', 409);
  const user = await User.create({ name: `${firstName} ${lastName}`, email, password, phone, role: 'user' });
  await notifyStaff('manage_users', { type: 'customer_registered', title: 'New customer registered', body: `${user.name} · ${user.email}`, link: '/owner' });
  setAuthCookie(res, user);
  sendMail(user.email, templates.welcome(user));
  ok(res, { user: user.toPublic() }, `Account created! Welcome, ${user.name}!`, 201);
});

export const registerOwner = asyncHandler(async (req, res) => {
  // Owners control the whole platform, so self-registration is gated behind a server-side invite code.
  if (!env.ownerRegistrationCode) throw new AppError('Owner registration is disabled. Contact the platform administrator.', 403);
  const a = Buffer.from(req.body.registrationCode || '');
  const b = Buffer.from(env.ownerRegistrationCode);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new AppError('Invalid owner registration code.', 403);

  const { firstName, lastName, email, password, phone, businessName } = req.body;
  if (await User.exists({ email })) throw new AppError('An account with this email already exists.', 409);
  const user = await User.create({ name: `${firstName} ${lastName}`, email, password, phone, businessName, role: 'owner' });
  await notifyStaff('manage_users', { type: 'owner_registered', title: 'New fleet owner account', body: user.email, link: '/owner' });
  setAuthCookie(res, user);
  ok(res, { user: user.toPublic() }, `Owner account created! Welcome, ${user.name}!`, 201);
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const portal = req.body.portal || getPortal(req);
  const user = await User.findOne({ email }).select('+password');
  const valid = user && (await user.comparePassword(password));
  const rolePortal = user ? portalForRole(user.role) : null;
  if (!valid || rolePortal !== portal) throw new AppError('Invalid email or password.', 401);
  if (user.status !== 'active') throw new AppError('This account has been suspended. Please contact support.', 403);
  setAuthCookie(res, user);
  ok(res, { user: user.toPublic() }, `Welcome back, ${user.name}!`);
});

export const logout = (req, res) => {
  clearAuthCookie(res, getPortal(req));
  ok(res, null, 'You have been logged out.');
};

export const me = (req, res) => ok(res, { user: req.user.toPublic() });

export const forgotPassword = asyncHandler(async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  if (user && user.status === 'active') {
    const raw = crypto.randomBytes(32).toString('hex');
    user.resetTokenHash = crypto.createHash('sha256').update(raw).digest('hex');
    user.resetTokenExpires = new Date(Date.now() + 30 * 60 * 1000);
    await user.save({ validateBeforeSave: false });
    const path = user.role === 'user' ? '/reset-password' : '/owner-reset-password';
    sendMail(user.email, templates.passwordReset(user.name, `${env.clientUrl}${path}?token=${raw}`));
  }
  // Same response either way so emails cannot be enumerated.
  ok(res, null, 'If that email is registered, a reset link has been sent.');
});

export const resetPassword = asyncHandler(async (req, res) => {
  const hash = crypto.createHash('sha256').update(req.body.token).digest('hex');
  const user = await User.findOne({ resetTokenHash: hash, resetTokenExpires: { $gt: new Date() } }).select('+resetTokenHash +resetTokenExpires');
  if (!user) throw new AppError('This reset link is invalid or has expired.', 400);
  if (user.status !== 'active') throw new AppError('This account has been suspended. Please contact support.', 403);
  user.password = req.body.password;
  user.resetTokenHash = undefined;
  user.resetTokenExpires = undefined;
  await user.save();
  ok(res, null, 'Password updated. Please sign in with your new password.');
});
