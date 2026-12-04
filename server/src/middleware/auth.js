import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { cookieName, verifyToken, PORTALS } from '../utils/token.js';

/** Portal is chosen by the client via the X-Portal header ("user" | "owner"); defaults to "user". */
export const getPortal = (req) => {
  const p = String(req.headers['x-portal'] || 'user').toLowerCase();
  return PORTALS.includes(p) ? p : 'user';
};

async function loadUser(req) {
  const portal = getPortal(req);
  const token = req.cookies?.[cookieName(portal)];
  if (!token) return null;
  let payload;
  try { payload = verifyToken(token); } catch { return null; }
  const user = await User.findById(payload.sub);
  if (!user || user.status !== 'active') return null;
  if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime()) return null;
  // role must belong to the portal the cookie was issued for
  if ((portal === 'user') !== (user.role === 'user')) return null;
  return user;
}

export const optionalAuth = asyncHandler(async (req, res, next) => { req.user = await loadUser(req); next(); });

export const protect = asyncHandler(async (req, res, next) => {
  const user = await loadUser(req);
  if (!user) throw new AppError('Please sign in to continue.', 401);
  req.user = user;
  next();
});

export const restrictTo = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : next(new AppError('You do not have permission to do that.', 403));

/** Owner can do everything; staff admins need the named permission. */
export const requirePermission = (permission) => (req, res, next) => {
  const u = req.user;
  if (u.role === 'owner') return next();
  if (u.role === 'admin' && u.permissions.includes(permission)) return next();
  return next(new AppError('You do not have permission to do that.', 403));
};

/** Any staff member (owner or admin). */
export const staffOnly = restrictTo('owner', 'admin');
export const ownerOnly = restrictTo('owner');

/** Owner, or staff holding at least one of the listed permissions. */
export const requireAnyPermission = (...perms) => (req, res, next) => {
  const u = req.user;
  if (u.role === 'owner' || (u.role === 'admin' && perms.some((p) => u.permissions.includes(p)))) return next();
  return next(new AppError('You do not have permission to do that.', 403));
};
