import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const PORTALS = ['user', 'owner'];
export const cookieName = (portal) => `de_${portal}_token`;
export const portalForRole = (role) => (role === 'user' ? 'user' : 'owner');

export const signToken = (user) =>
  jwt.sign({ sub: user._id.toString(), role: user.role }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });

export const verifyToken = (token) => jwt.verify(token, env.jwtSecret);

export const cookieOptions = () => ({
  httpOnly: true,
  secure: env.cookieSecure,
  sameSite: env.cookieSameSite,
  maxAge: 7 * 24 * 60 * 60 * 1000,
  path: '/',
});

export function setAuthCookie(res, user) {
  res.cookie(cookieName(portalForRole(user.role)), signToken(user), cookieOptions());
}

export function clearAuthCookie(res, portal) {
  const { maxAge, ...opts } = cookieOptions(); // eslint-disable-line no-unused-vars
  res.clearCookie(cookieName(portal), opts);
}
