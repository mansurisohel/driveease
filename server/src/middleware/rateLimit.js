import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const base = { standardHeaders: true, legacyHeaders: false, skip: () => env.nodeEnv === 'test' && !process.env.TEST_RATE_LIMIT };
const json = (message) => ({ success: false, message });

export const apiLimiter = rateLimit({ ...base, windowMs: 15 * 60 * 1000, limit: 600, message: json('Too many requests, please slow down.') });
export const authLimiter = rateLimit({ ...base, windowMs: 15 * 60 * 1000, limit: 30, message: json('Too many attempts. Try again in a few minutes.') });
export const contactLimiter = rateLimit({ ...base, windowMs: 60 * 60 * 1000, limit: 10, message: json('Too many messages sent. Please try again later.') });
export const paymentLimiter = rateLimit({ ...base, windowMs: 15 * 60 * 1000, limit: 30, message: json('Too many payment attempts. Please wait a bit.') });
